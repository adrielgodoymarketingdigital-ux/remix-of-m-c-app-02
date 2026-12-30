// Fluxo de fiscal-nfse-consultar: polling do status de uma NFS-e no emissor
// (webhook fica para depois). O ambiente é o GRAVADO NA NOTA (notas_fiscais.ambiente):
// nota de homologação consulta o sandbox; nota de produção consulta a produção
// (admin: trava FISCAL_PRODUCAO_USER_IDS; dono: empresa real ativa da loja). Nunca
// mistura: para o admin, se a configuração da loja estiver em outro ambiente que a
// nota, não consulta. O dono tem uma chave por ambiente (D3), então consulta as duas.
// Fiscal desligado, loja não liberada e freio NÃO impedem consultar nota real já
// emitida (autenticarOuNotaReal).
//   - Nota sem spedy_id (envio incerto): procura pelo integrationId QUE ESSA tentativa
//     usou (integrationIdDaNota: id da OS na 1ª; outro depois de cancelada).
//     Não achou depois de PRAZO_SEM_RASTRO_MS: o envio não chegou -> "erro", e
//     "Tentar de novo" reenvia com o MESMO integrationId (a Spedy não duplica).
//   - Autorizada: grava número/protocolo e guarda XML e PDF no bucket privado. autorizada_em só
//     com a hora do emissor e fuso explícito (emitida_em segue sendo a hora da consulta).
//   - Rejeitada: motivo em português na nota; o texto bruto só em notas_fiscais_eventos.
//   - Cancelada ("canceled"): status 'cancelada' + cancelada_em; motivo_cancelamento,
//     travas e arquivos ficam como estão. Cancelamento pedido (fiscal-nfse-cancelar)
//     e nota ainda autorizada no emissor: nada muda, a tela mostra "aguardando o emissor".
//     Se o município recusou: motivo em português na nota e retorno.cancelamento_recusado_em;
//     a tela sai do "aguardando", e a loja pode consultar de novo ou pedir outra vez.
//   - Autorizada ou cancelada: guarda também a cópia privada (copiaNotas.ts). Vale para nota
//     antiga, já completa, quando alguém a consulta. Falhar aqui não muda nada na nota.
import { autenticarDonoLiberado, comTratamento, hojeBrasilia, json, type Linha } from "../_shared/fiscal/acesso.ts";
import { campoAutorizadaEm } from "../_shared/fiscal/autorizacao.ts";
import { guardarCopias, type TipoCopia } from "../_shared/fiscal/copiaNotas.ts";
import { AMBIENTE_EMISSOR_ESPERADO, arquivoReal, integrationIdDaNota, type NotaServicoEmissor, statusDaNota } from "../_shared/fiscal/nfse.ts";
import {
  ambienteDaNota,
  autenticarOuNotaReal,
  autorizarProducao,
  chaveDaEmpresaNoAmbiente,
  type DependenciasNfse,
  depsDoAmbiente,
  lerMatrizNfse,
  MSG_NFSE_FLUXO as MSG,
  notaPublica,
  registrarEvento,
  uuidDoCorpo,
} from "../_shared/fiscal/nfseAcesso.ts";
import { MOTIVO_GENERICO, traduzirMotivo } from "../_shared/fiscal/nfseRegras.ts";
import { semDadosPessoais } from "../_shared/fiscal/produtos.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { recusaDeCancelamentoNfse } from "../_shared/fiscal/spedyNfse.ts";

export type Dependencias = DependenciasNfse;

export const PRAZO_SEM_RASTRO_MS = 2 * 60 * 1000;
export const MSG_SEM_RASTRO = "O envio não chegou ao emissor. Clique em Tentar de novo.";
const FINAIS = ["rejeitada", "cancelada", "erro"];

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date().toISOString());

  return comTratamento("fiscal-nfse-consultar", deps, async (req) => {
    const acesso = await autenticarOuNotaReal(req, deps, () => autenticarDonoLiberado(req, deps));
    const userId = acesso.userId;
    const notaId = await uuidDoCorpo(req, "nota_id");
    if (!notaId) return json({ error: MSG.corpoNota }, 400);
    const { config, ambiente: ambienteConfig } = await lerMatrizNfse(deps, userId);
    const configId = String(config.id);

    // Isolamento: só nota do próprio usuário.
    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("id", notaId).eq("user_id", userId).eq("tipo", "nfse").maybeSingle();
    if (r.error) throw new Error(r.error.message);
    const nota = r.data as Linha | null;
    if (!nota) return json({ error: MSG.notaNaoEncontrada }, 404);
    const ambiente = ambienteDaNota(nota);
    if (!ambiente) return json({ error: MSG.ambienteDesconhecido }, 409);
    // Trava também na consulta de nota real (antes de qualquer resposta).
    const loja = ambiente === "producao"
      ? await autorizarProducao(deps, acesso, "ler", { configId, hoje: deps.hoje ?? hojeBrasilia, contexto: { nota_id: notaId } })
      : null;
    // Admin/titular: a chave sai da configuração da loja e só serve se ela estiver no mesmo ambiente da nota.
    const outroAmbiente = ambiente !== ambienteConfig && acesso.papel === "admin";
    const abrirEmissor = async () => {
      const amb = await depsDoAmbiente(deps, ambiente, { nota_id: notaId });
      return { amb, chave: await chaveDaEmpresaNoAmbiente(amb, config, ambiente, loja) };
    };
    const baixados: Partial<Record<TipoCopia, Uint8Array>> = {};
    /** Resposta com a nota; autorizada ou cancelada, guarda antes a cópia que faltar. */
    const responder = async (extra: Linha = {}) => {
      const copiar = deps.copias && nota.spedy_id && ["autorizada", "cancelada"].includes(String(nota.status));
      if (!copiar) return json({ nota: notaPublica(nota), ...extra });
      const copia = await guardarCopias({
        copias: deps.copias!,
        nota,
        userId,
        baixados,
        log,
        evento: (tipo, payload) => registrarEvento(deps, notaId, `nfse.${tipo}`, payload),
        fontes: async () => {
          if (outroAmbiente) throw new Error("nota de outro ambiente");
          const { amb, chave } = await abrirEmissor();
          const id = String(nota.spedy_id);
          return {
            xml: () => amb.nfse.baixarXml(chave, id),
            pdf: () => amb.nfse.baixarPdf(chave, id),
            xml_cancelamento: amb.nfse.baixarXmlCancelamento && (() => amb.nfse.baixarXmlCancelamento!(chave, id)),
          };
        },
      });
      return json({ nota: notaPublica(nota), ...extra, copia });
    };
    if (FINAIS.includes(String(nota.status))) return await responder();
    // Com cancelamento pedido, a nota autorizada continua sendo conferida até o emissor confirmar.
    if (nota.status === "autorizada" && nota.xml_url && nota.pdf_url && !nota.motivo_cancelamento) return await responder();

    const salvar = async (campos: Linha) => {
      const up = await deps.db.from("notas_fiscais").update(campos).eq("id", notaId);
      if (up.error) throw new Error(up.error.message);
      Object.assign(nota, campos);
    };

    if (outroAmbiente) return json({ error: MSG.consultaOutroAmbiente, nota: notaPublica(nota) }, 409);
    const { amb, chave } = await abrirEmissor();
    const ambienteEsperado = AMBIENTE_EMISSOR_ESPERADO[ambiente];
    let remota: NotaServicoEmissor | null;
    try {
      remota = nota.spedy_id
        ? await amb.nfse.consultar(chave, String(nota.spedy_id))
        : await amb.nfse.buscarPorIntegracao(chave, await integrationIdDaNota(nota));
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("consulta no emissor falhou", { configId, notaId, motivo: err.motivo, status: err.status });
      return json({ error: err.message, nota: notaPublica(nota) }, 502);
    }

    if (!remota) {
      const idade = Date.parse(agora()) - Date.parse(String(nota.created_at ?? agora()));
      if (idade >= PRAZO_SEM_RASTRO_MS) {
        await salvar({ status: "erro", incerto: false, motivo_erro: MSG_SEM_RASTRO });
        await registrarEvento(deps, notaId, "nfse.sem_rastro", {});
      }
      return json({ nota: notaPublica(nota) });
    }

    const base: Linha = { spedy_id: remota.id, spedy_status: remota.status, ambiente_emissor: remota.ambiente, incerto: false };
    if (remota.ambiente !== ambienteEsperado) {
      await salvar({ ...base, status: "erro", motivo_erro: ambiente === "producao" ? MSG.ambienteInesperadoProducao : MSG.ambienteInesperado });
      await registrarEvento(deps, notaId, "nfse.ambiente_inesperado", { ambiente: remota.ambiente, spedy_status: remota.status });
      return json({ nota: notaPublica(nota) });
    }

    const st = statusDaNota(remota.status);
    if (st === "processando") {
      await salvar({ ...base, motivo_erro: null });
      return json({ nota: notaPublica(nota) });
    }
    if (st === "cancelada") {
      // Mantém motivo_cancelamento (se pedido pelo MecApp) e os arquivos já guardados.
      await salvar({ ...base, status: "cancelada", cancelada_em: nota.cancelada_em ?? agora(), motivo_erro: null });
      await registrarEvento(deps, notaId, "nfse.cancelada", { spedy_status: remota.status });
      return await responder();
    }
    // Cancelamento pedido e o emissor ainda mostra autorizada: aguardando (sem mudar status nem repetir eventos).
    const recusa = st === "autorizada" && nota.motivo_cancelamento ? recusaDeCancelamentoNfse(remota) : null;
    if (st === "autorizada" && nota.motivo_cancelamento && (recusa || (nota.xml_url && nota.pdf_url))) {
      const retorno = (nota.retorno as Linha | null) ?? {};
      const jaRecusado = !!retorno.cancelamento_recusado_em;
      await salvar({
        ...base,
        ...campoAutorizadaEm(nota, remota),
        ...(recusa && { motivo_erro: recusa, retorno: { ...retorno, cancelamento_recusado_em: retorno.cancelamento_recusado_em ?? agora() } }),
      });
      if (recusa && !jaRecusado) {
        await registrarEvento(deps, notaId, "nfse.cancelamento_recusado", {
          spedy_status: remota.status,
          codigo: remota.codigoProcessamento,
          motivo_bruto: semDadosPessoais(remota.mensagemProcessamento, [String(nota.motivo_cancelamento)]),
        });
      }
      return await responder({ cancelamento: recusa || jaRecusado ? "recusado" : "aguardando" });
    }
    if (st !== "autorizada") {
      const semTomador = !((nota.payload_enviado as Linha | null)?.receiver);
      const motivo = st === "rejeitada"
        ? traduzirMotivo({ codigo: remota.codigoProcessamento, mensagem: remota.mensagemProcessamento, semTomador })
        : MOTIVO_GENERICO;
      await salvar({ ...base, status: st, motivo_erro: motivo });
      await registrarEvento(deps, notaId, `nfse.${st}`, {
        spedy_status: remota.status,
        codigo: remota.codigoProcessamento,
        motivo_bruto: remota.mensagemProcessamento,
      });
      return json({ nota: notaPublica(nota) });
    }

    // Autorizada: guarda XML e PDF (a Spedy apaga tudo se a conta for cancelada).
    await salvar({
      ...base,
      status: "autorizada",
      numero: remota.numero,
      protocolo: remota.protocolo,
      emitida_em: nota.emitida_em ?? agora(),
      ...campoAutorizadaEm(nota, remota),
      motivo_erro: null,
    });
    const pendentes: string[] = [];
    for (const tipo of ["xml", "pdf"] as const) {
      const coluna = tipo === "xml" ? "xml_url" : "pdf_url";
      if (nota[coluna]) continue;
      const caminho = `${userId}/${notaId}.${tipo}`;
      try {
        const baixado = tipo === "xml" ? await amb.nfse.baixarXml(chave, remota.id) : await amb.nfse.baixarPdf(chave, remota.id);
        const real = arquivoReal(baixado.bytes, tipo);
        if (!real) throw new Error(`arquivo ${tipo} irreconhecível`);
        baixados[tipo] = real;
        await deps.armazenamento.gravar(caminho, real, tipo === "xml" ? "application/xml" : "application/pdf");
        await salvar({ [coluna]: caminho });
      } catch (err) {
        pendentes.push(tipo);
        log("arquivo não guardado", {
          configId,
          notaId,
          tipo,
          motivo: err instanceof ErroProvedor ? err.motivo : err instanceof Error ? err.message.slice(0, 120) : "?",
        });
      }
    }
    if (pendentes.length > 0) {
      await salvar({ motivo_erro: MSG.arquivosPendentes });
      await registrarEvento(deps, notaId, "nfse.arquivos_pendentes", { tipos: pendentes });
    } else {
      await registrarEvento(deps, notaId, "nfse.autorizada", { numero: remota.numero });
    }
    return await responder();
  });
}
