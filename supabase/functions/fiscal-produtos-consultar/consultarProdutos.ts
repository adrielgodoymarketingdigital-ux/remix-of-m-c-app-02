// Fluxo de fiscal-produtos-consultar (fase 5C, SÓ homologação): "Atualizar status" da
// nota de produtos (NFC-e/NF-e) da OS. Mesmas regras de fiscal-nfse-consultar:
//   - envio incerto (sem spedy_id): procura pelo integrationId; sem rastro depois de
//     PRAZO_SEM_RASTRO_MS vira "erro" e "Tentar de novo" reenvia com a mesma chave;
//   - autorizada: número, série, chave, protocolo, e XML/PDF no bucket privado;
//   - rejeitada: motivo em português na nota; texto do emissor, sem CPF/CNPJ, só no evento.
//   - autorizada ou cancelada: guarda também a cópia privada (copiaNotas.ts), sem mudar a nota.
// Nota de produção (não existe nesta fase): recusa sem chamar o emissor.
import { autenticarDonoLiberado, chaveDaEmpresa, comTratamento, json, type Linha } from "../_shared/fiscal/acesso.ts";
import { guardarCopias, type TipoCopia } from "../_shared/fiscal/copiaNotas.ts";
import { AMBIENTE_HOMOLOGACAO, arquivoReal, statusDaNota } from "../_shared/fiscal/nfse.ts";
import { ambienteDaNota, lerMatrizNfse, MSG_NFSE_FLUXO, notaPublica, registrarEvento, uuidDoCorpo } from "../_shared/fiscal/nfseAcesso.ts";
import type { ModeloNotaProdutos } from "../_shared/fiscal/notaProdutosOS.ts";
import { integrationIdDaNotaProdutos, type NotaProdutosEmissor, semDadosPessoais, traduzirMotivoProdutos } from "../_shared/fiscal/produtos.ts";
import { type DependenciasProdutos, MSG_PRODUTOS as MSG, TIPOS_PRODUTOS } from "../_shared/fiscal/produtosAcesso.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";

export type Dependencias = DependenciasProdutos;

export const PRAZO_SEM_RASTRO_MS = 2 * 60 * 1000;
export const MSG_SEM_RASTRO = "O envio não chegou ao emissor. Clique em Tentar de novo.";
const FINAIS = ["rejeitada", "cancelada", "erro"];

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date().toISOString());

  return comTratamento("fiscal-produtos-consultar", deps, async (req) => {
    const { userId } = await autenticarDonoLiberado(req, deps);
    const notaId = await uuidDoCorpo(req, "nota_id");
    if (!notaId) return json({ error: MSG_NFSE_FLUXO.corpoNota }, 400);
    const { config, ambiente } = await lerMatrizNfse(deps, userId);
    const configId = String(config.id);

    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("id", notaId).eq("user_id", userId).in("tipo", TIPOS_PRODUTOS).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    const nota = r.data as Linha | null;
    if (!nota) return json({ error: MSG_NFSE_FLUXO.notaNaoEncontrada }, 404);
    if (ambienteDaNota(nota) !== "homologacao") return json({ error: MSG.producao, motivo: "producao_nao_liberada" }, 409);
    const modelo: ModeloNotaProdutos = nota.tipo === "nfe" ? "nfe" : "nfce";
    const baixados: Partial<Record<TipoCopia, Uint8Array>> = {};
    /** Resposta com a nota; autorizada ou cancelada, guarda antes a cópia que faltar. */
    const responder = async () => {
      const copiar = deps.copias && nota.spedy_id && ["autorizada", "cancelada"].includes(String(nota.status));
      if (!copiar) return json({ nota: notaPublica(nota) });
      const copia = await guardarCopias({
        copias: deps.copias!,
        nota,
        userId,
        baixados,
        log,
        evento: (tipo, payload) => registrarEvento(deps, notaId, `produtos.${tipo}`, payload),
        fontes: async () => {
          if (ambiente !== "homologacao") throw new Error("nota de outro ambiente");
          const chave = await chaveDaEmpresa(deps, config);
          const id = String(nota.spedy_id);
          const emissor = deps.produtos;
          return {
            xml: () => emissor.baixarXml(modelo, chave, id),
            pdf: () => emissor.baixarPdf(modelo, chave, id),
            xml_cancelamento: emissor.baixarXmlCancelamento && (() => emissor.baixarXmlCancelamento!(modelo, chave, id)),
          };
        },
      });
      return json({ nota: notaPublica(nota), copia });
    };
    if (FINAIS.includes(String(nota.status)) || (nota.status === "autorizada" && nota.xml_url && nota.pdf_url)) return await responder();
    // Loja já em produção: a chave da config pode não ser mais a do sandbox. Não consulta.
    if (ambiente !== "homologacao") return json({ error: MSG_NFSE_FLUXO.consultaOutroAmbiente, nota: notaPublica(nota) }, 409);

    const salvar = async (campos: Linha) => {
      const up = await deps.db.from("notas_fiscais").update(campos).eq("id", notaId);
      if (up.error) throw new Error(up.error.message);
      Object.assign(nota, campos);
    };
    const chave = await chaveDaEmpresa(deps, config);
    let remota: NotaProdutosEmissor | null;
    try {
      remota = nota.spedy_id
        ? await deps.produtos.consultar(modelo, chave, String(nota.spedy_id))
        : await deps.produtos.buscarPorIntegracao(modelo, chave, await integrationIdDaNotaProdutos(nota));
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
    if (remota.ambiente !== AMBIENTE_HOMOLOGACAO) {
      await salvar({ ...base, status: "erro", motivo_erro: MSG.ambienteInesperado });
      await registrarEvento(deps, notaId, "produtos.ambiente_inesperado", { ambiente: remota.ambiente, spedy_status: remota.status });
      return await responder();
    }

    const st = statusDaNota(remota.status);
    if (st === "processando") {
      await salvar({ ...base, motivo_erro: null });
      return await responder();
    }
    if (st === "cancelada") {
      await salvar({ ...base, status: "cancelada", cancelada_em: nota.cancelada_em ?? agora(), motivo_erro: null });
      await registrarEvento(deps, notaId, "produtos.cancelada", { spedy_status: remota.status });
      return await responder();
    }
    if (st !== "autorizada") {
      await salvar({ ...base, status: st, motivo_erro: traduzirMotivoProdutos({ codigo: remota.codigoProcessamento, mensagem: remota.mensagemProcessamento }) });
      await registrarEvento(deps, notaId, `produtos.${st}`, {
        spedy_status: remota.status,
        codigo: remota.codigoProcessamento,
        motivo_bruto: semDadosPessoais(remota.mensagemProcessamento),
      });
      return await responder();
    }

    await salvar({
      ...base,
      status: "autorizada",
      numero: remota.numero,
      serie: remota.serie,
      chave: remota.chave,
      protocolo: remota.protocolo,
      emitida_em: nota.emitida_em ?? agora(),
      motivo_erro: null,
    });
    const pendentes: string[] = [];
    for (const tipo of ["xml", "pdf"] as const) {
      const coluna = `${tipo}_url`;
      if (nota[coluna]) continue;
      const caminho = `${userId}/${notaId}.${tipo}`;
      try {
        const baixado = tipo === "xml" ? await deps.produtos.baixarXml(modelo, chave, remota.id) : await deps.produtos.baixarPdf(modelo, chave, remota.id);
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
      await salvar({ motivo_erro: MSG_NFSE_FLUXO.arquivosPendentes });
      await registrarEvento(deps, notaId, "produtos.arquivos_pendentes", { tipos: pendentes });
    } else {
      await registrarEvento(deps, notaId, "produtos.autorizada", { numero: remota.numero });
    }
    return await responder();
  });
}
