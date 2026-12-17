// Fluxo de fiscal-nfse-consultar (fase 4, SÓ homologação): polling do status de
// uma NFS-e no emissor (webhook fica para depois).
//   - Nota sem spedy_id (envio incerto): procura pelo integrationId (id da OS).
//     Não achou depois de PRAZO_SEM_RASTRO_MS: o envio não chegou -> "erro", e
//     "Tentar de novo" reenvia com o MESMO integrationId (a Spedy não duplica).
//   - Autorizada: grava número/protocolo e guarda XML e PDF no bucket privado.
//   - Rejeitada: motivo em português na nota; o texto bruto só em notas_fiscais_eventos.
import {
  autenticarAdmin,
  chaveDaEmpresa,
  comTratamento,
  json,
  type Linha,
  lerMatrizHomologacao,
} from "../_shared/fiscal/acesso.ts";
import { AMBIENTE_HOMOLOGACAO, arquivoReal, type NotaServicoEmissor, statusDaNota } from "../_shared/fiscal/nfse.ts";
import {
  type DependenciasNfse,
  MSG_NFSE_FLUXO as MSG,
  notaPublica,
  registrarEvento,
  uuidDoCorpo,
} from "../_shared/fiscal/nfseAcesso.ts";
import { MOTIVO_GENERICO, traduzirMotivo } from "../_shared/fiscal/nfseRegras.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";

export type Dependencias = DependenciasNfse;

export const PRAZO_SEM_RASTRO_MS = 2 * 60 * 1000;
export const MSG_SEM_RASTRO = "O envio não chegou ao emissor. Clique em Tentar de novo.";
const FINAIS = ["rejeitada", "cancelada", "erro"];

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date().toISOString());

  return comTratamento("fiscal-nfse-consultar", deps, async (req) => {
    const userId = await autenticarAdmin(req, deps);
    const notaId = await uuidDoCorpo(req, "nota_id");
    if (!notaId) return json({ error: MSG.corpoNota }, 400);
    const config = await lerMatrizHomologacao(deps, userId);
    const configId = String(config.id);

    // Isolamento: só nota do próprio usuário.
    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("id", notaId).eq("user_id", userId).eq("tipo", "nfse").maybeSingle();
    if (r.error) throw new Error(r.error.message);
    const nota = r.data as Linha | null;
    if (!nota) return json({ error: MSG.notaNaoEncontrada }, 404);
    if (FINAIS.includes(String(nota.status))) return json({ nota: notaPublica(nota) });
    if (nota.status === "autorizada" && nota.xml_url && nota.pdf_url) return json({ nota: notaPublica(nota) });

    const salvar = async (campos: Linha) => {
      const up = await deps.db.from("notas_fiscais").update(campos).eq("id", notaId);
      if (up.error) throw new Error(up.error.message);
      Object.assign(nota, campos);
    };

    const chave = await chaveDaEmpresa(deps, config);
    let remota: NotaServicoEmissor | null;
    try {
      remota = nota.spedy_id
        ? await deps.nfse.consultar(chave, String(nota.spedy_id))
        : await deps.nfse.buscarPorIntegracao(chave, String(nota.origem_id));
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
    if (remota.ambiente !== AMBIENTE_HOMOLOGACAO) {
      await salvar({ ...base, status: "erro", motivo_erro: MSG.ambienteInesperado });
      await registrarEvento(deps, notaId, "nfse.ambiente_inesperado", { ambiente: remota.ambiente, spedy_status: remota.status });
      return json({ nota: notaPublica(nota) });
    }

    const st = statusDaNota(remota.status);
    if (st === "processando") {
      await salvar({ ...base, motivo_erro: null });
      return json({ nota: notaPublica(nota) });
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
      motivo_erro: null,
    });
    const pendentes: string[] = [];
    for (const tipo of ["xml", "pdf"] as const) {
      const coluna = tipo === "xml" ? "xml_url" : "pdf_url";
      if (nota[coluna]) continue;
      const caminho = `${userId}/${notaId}.${tipo}`;
      try {
        const baixado = tipo === "xml" ? await deps.nfse.baixarXml(chave, remota.id) : await deps.nfse.baixarPdf(chave, remota.id);
        const real = arquivoReal(baixado.bytes, tipo);
        if (!real) throw new Error(`arquivo ${tipo} irreconhecível`);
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
    return json({ nota: notaPublica(nota) });
  });
}
