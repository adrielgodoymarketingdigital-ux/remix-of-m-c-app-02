// Fluxo de fiscal-produtos-consultar: "Consultar situação" da nota de produtos (NFC-e/NF-e)
// da OS, no ambiente GRAVADO NA NOTA. Só lê no emissor: nunca emite nem cancela. Mesmas
// regras de fiscal-nfse-consultar:
//   - nota real: admin liberado, ou dono com a empresa real ativa; freio, bloqueio e
//     fiscal desligado não impedem consultar o que já foi emitido;
//   - envio incerto (sem spedy_id): procura pelo integrationId; sem rastro depois de
//     PRAZO_SEM_RASTRO_MS vira "erro" e "Tentar de novo" reenvia com a mesma chave;
//   - autorizada: número, série, chave, protocolo, e XML/PDF no bucket privado; autorizada_em
//     é a hora do emissor, Brasília se vier sem fuso (emitida_em segue sendo a hora da consulta);
//   - rejeitada: motivo em português na nota; texto do emissor, sem CPF/CNPJ, só no evento.
//   - autorizada ou cancelada: guarda também a cópia privada (copiaNotas.ts), sem mudar a nota.
//   - cancelada só quando o emissor confirma. Cancelamento pedido e recusado depois: a
//     nota segue autorizada, com o motivo da recusa.
import { autenticarDonoLiberado, comTratamento, hojeBrasilia, json, type Linha } from "../_shared/fiscal/acesso.ts";
import { campoAutorizadaEm } from "../_shared/fiscal/autorizacao.ts";
import type { TipoCopia } from "../_shared/fiscal/copiaNotas.ts";
import { AMBIENTE_EMISSOR_ESPERADO, arquivoReal, statusDaNota } from "../_shared/fiscal/nfse.ts";
import {
  ambienteDaNota,
  autenticarOuNotaReal,
  autorizarProducao,
  chaveDaEmpresaNoAmbiente,
  lerMatrizNfse,
  MSG_NFSE_FLUXO,
  notaPublica,
  registrarEvento,
  uuidDoCorpo,
} from "../_shared/fiscal/nfseAcesso.ts";
import type { ModeloNotaProdutos } from "../_shared/fiscal/notaProdutosOS.ts";
import {
  integrationIdDaNotaProdutos,
  type NotaProdutosEmissor,
  recusaDeCancelamento,
  semDadosPessoais,
  traduzirMotivoProdutos,
} from "../_shared/fiscal/produtos.ts";
import { type DependenciasProdutos, MSG_PRODUTOS as MSG, TIPOS_PRODUTOS } from "../_shared/fiscal/produtosAcesso.ts";
import { depsProdutosDoAmbiente } from "../_shared/fiscal/produtosProducao.ts";
import { copiarNotaProdutos, marcarCancelada } from "../_shared/fiscal/produtosSituacao.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";

export type Dependencias = DependenciasProdutos;

export const PRAZO_SEM_RASTRO_MS = 2 * 60 * 1000;
export const MSG_SEM_RASTRO = "O envio não chegou ao emissor. Clique em Tentar de novo.";
const FINAIS = ["rejeitada", "cancelada", "erro"];

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date().toISOString());

  return comTratamento("fiscal-produtos-consultar", deps, async (req) => {
    const acesso = await autenticarOuNotaReal(req, deps, () => autenticarDonoLiberado(req, deps), TIPOS_PRODUTOS);
    const userId = acesso.userId;
    const notaId = await uuidDoCorpo(req, "nota_id");
    if (!notaId) return json({ error: MSG_NFSE_FLUXO.corpoNota }, 400);
    const { config, ambiente: ambienteConfig } = await lerMatrizNfse(deps, userId);
    const configId = String(config.id);

    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("id", notaId).eq("user_id", userId).in("tipo", TIPOS_PRODUTOS).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    const nota = r.data as Linha | null;
    if (!nota) return json({ error: MSG_NFSE_FLUXO.notaNaoEncontrada }, 404);
    const ambiente = ambienteDaNota(nota);
    if (!ambiente) return json({ error: MSG_NFSE_FLUXO.ambienteDesconhecido }, 409);
    const real = ambiente === "producao";
    // Trava também na consulta de nota real (antes de qualquer resposta).
    const loja = real
      ? await autorizarProducao(deps, acesso, "ler", { configId, hoje: deps.hoje ?? hojeBrasilia, contexto: { nota_id: notaId, nota: "produtos" } })
      : null;
    // Admin/titular: a chave sai da configuração da loja e só serve no ambiente dela. O dono tem uma por ambiente.
    const outroAmbiente = ambiente !== ambienteConfig && acesso.papel === "admin";
    const modelo: ModeloNotaProdutos = nota.tipo === "nfe" ? "nfe" : "nfce";
    const abrirEmissor = async () => {
      const amb = await depsProdutosDoAmbiente(deps, ambiente, { nota_id: notaId });
      return { emissor: amb.produtos, chave: await chaveDaEmpresaNoAmbiente(amb, config, ambiente, loja) };
    };
    const baixados: Partial<Record<TipoCopia, Uint8Array>> = {};
    /** Resposta com a nota; autorizada ou cancelada, guarda antes a cópia que faltar. */
    const responder = async (extra: Linha = {}) => {
      const copia = await copiarNotaProdutos(deps, {
        nota,
        userId,
        baixados,
        abrir: () => {
          if (outroAmbiente) throw new Error("nota de outro ambiente");
          return abrirEmissor();
        },
      });
      return json({ nota: notaPublica(nota), ...extra, ...(copia && { copia }) });
    };
    if (FINAIS.includes(String(nota.status))) return await responder();
    // Nota de teste completa não muda mais. A real é conferida sempre: pode ter sido cancelada por fora.
    const completa = nota.status === "autorizada" && !!nota.xml_url && !!nota.pdf_url;
    if (completa && !real && !nota.motivo_cancelamento) return await responder();
    if (outroAmbiente) return json({ error: MSG_NFSE_FLUXO.consultaOutroAmbiente, nota: notaPublica(nota) }, 409);

    const salvar = async (campos: Linha) => {
      const up = await deps.db.from("notas_fiscais").update(campos).eq("id", notaId);
      if (up.error) throw new Error(up.error.message);
      Object.assign(nota, campos);
    };
    const { emissor, chave } = await abrirEmissor();
    let remota: NotaProdutosEmissor | null;
    try {
      remota = nota.spedy_id
        ? await emissor.consultar(modelo, chave, String(nota.spedy_id))
        : await emissor.buscarPorIntegracao(modelo, chave, await integrationIdDaNotaProdutos(nota));
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("consulta no emissor falhou", { configId, notaId, motivo: err.motivo, status: err.status });
      return json({ error: err.message, nota: notaPublica(nota) }, 502);
    }

    if (!remota) {
      const idade = Date.parse(agora()) - Date.parse(String(nota.created_at ?? agora()));
      if (idade >= PRAZO_SEM_RASTRO_MS) {
        await salvar({ status: "erro", incerto: false, motivo_erro: MSG_SEM_RASTRO });
        await registrarEvento(deps, notaId, "produtos.sem_rastro", {});
      }
      return await responder();
    }

    const base: Linha = { spedy_id: remota.id, spedy_status: remota.status, ambiente_emissor: remota.ambiente, incerto: false };
    if (remota.ambiente !== AMBIENTE_EMISSOR_ESPERADO[ambiente]) {
      await salvar({ ...base, status: "erro", motivo_erro: real ? MSG_NFSE_FLUXO.ambienteInesperadoProducao : MSG.ambienteInesperado });
      await registrarEvento(deps, notaId, "produtos.ambiente_inesperado", { ambiente: remota.ambiente, spedy_status: remota.status });
      return await responder();
    }

    const st = statusDaNota(remota.status);
    if (st === "processando") {
      await salvar({ ...base, motivo_erro: null });
      return await responder();
    }
    if (st === "cancelada") {
      await marcarCancelada(deps, nota, { spedyStatus: remota.status, protocolo: remota.protocoloCancelamento, origem: "consulta", extra: base });
      return await responder();
    }
    if (st !== "autorizada") {
      await salvar({ ...base, status: st, motivo_erro: traduzirMotivoProdutos({ codigo: remota.codigoProcessamento, mensagem: remota.mensagemProcessamento, producao: real }) });
      await registrarEvento(deps, notaId, `produtos.${st}`, {
        spedy_status: remota.status,
        codigo: remota.codigoProcessamento,
        motivo_bruto: semDadosPessoais(remota.mensagemProcessamento),
      });
      return await responder();
    }

    // Cancelamento pedido: aguardando, ou recusado (o emissor mantém a nota autorizada e diz por quê).
    if (nota.motivo_cancelamento && completa) {
      const recusa = recusaDeCancelamento(remota);
      await salvar({ ...base, ...campoAutorizadaEm(nota, remota, agora()), motivo_erro: recusa });
      return await responder({ cancelamento: recusa ? "recusado" : "aguardando" });
    }

    await salvar({
      ...base,
      status: "autorizada",
      numero: remota.numero ?? nota.numero ?? null,
      serie: remota.serie ?? nota.serie ?? null,
      chave: remota.chave ?? nota.chave ?? null,
      protocolo: remota.protocolo ?? nota.protocolo ?? null,
      emitida_em: nota.emitida_em ?? agora(),
      ...campoAutorizadaEm(nota, remota, agora()),
      motivo_erro: null,
    });
    if (completa) return await responder();
    const pendentes: string[] = [];
    for (const tipo of ["xml", "pdf"] as const) {
      const coluna = `${tipo}_url`;
      if (nota[coluna]) continue;
      const caminho = `${userId}/${notaId}.${tipo}`;
      try {
        const baixado = tipo === "xml" ? await emissor.baixarXml(modelo, chave, remota.id) : await emissor.baixarPdf(modelo, chave, remota.id);
        const real = arquivoReal(baixado.bytes, tipo);
        if (!real) throw new Error(`arquivo ${tipo} irreconhecível`);
        baixados[tipo] = real;
        await deps.armazenamento.gravar(caminho, real, tipo === "xml" ? "application/xml" : "application/pdf");
        await salvar({ [coluna]: caminho });
      } catch (err) {
        pendentes.push(tipo);
        log("arquivo não guardado", { configId, notaId, tipo, motivo: err instanceof ErroProvedor ? err.motivo : "gravacao" });
      }
    }
    if (pendentes.length > 0) {
      await salvar({ motivo_erro: MSG.arquivosPendentes });
      await registrarEvento(deps, notaId, "produtos.arquivos_pendentes", { tipos: pendentes });
    } else {
      await registrarEvento(deps, notaId, "produtos.autorizada", { numero: remota.numero });
    }
    return await responder();
  });
}
