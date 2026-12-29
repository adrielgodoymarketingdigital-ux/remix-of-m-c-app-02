// Fluxo de fiscal-produtos-cancelar (Fiscal 8), nos moldes de fiscal-nfse-cancelar.
// Corpo: { nota_id, motivo (15 a 255), confirmarCancelamento: true }.
//   - só o dono (ou admin) e só nota de produtos dele; nota real segue as mesmas regras de
//     consultar: freio, bloqueio e fiscal desligado não impedem cancelar o que já existe;
//   - só nota 'autorizada'. O prazo é da Sefaz e muda por estado: não é barrado aqui, a
//     recusa volta traduzida;
//   - a Spedy cancela de forma ASSÍNCRONA: a nota segue 'autorizada', com o motivo gravado,
//     até o emissor devolver "canceled". Resposta incerta não grava nada;
//   - pedido já feito: só consulta. Pede de novo se o emissor recusou, ou se passaram
//     PRAZO_REPETIR_MS e a nota continua autorizada lá.
// O texto do motivo vai para a nota e para o emissor, NUNCA para log nem evento.
import { autenticarDonoLiberado, comTratamento, hojeBrasilia, json, type Linha } from "../_shared/fiscal/acesso.ts";
import { AMBIENTE_EMISSOR_ESPERADO, statusDaNota, validarMotivoCancelamento } from "../_shared/fiscal/nfse.ts";
import {
  ambienteDaNota,
  autenticarOuNotaReal,
  autorizarProducao,
  chaveDaEmpresaNoAmbiente,
  lerMatrizNfse,
  MSG_NFSE_FLUXO,
  notaPublica,
  registrarEvento,
  UUID,
} from "../_shared/fiscal/nfseAcesso.ts";
import type { ModeloNotaProdutos } from "../_shared/fiscal/notaProdutosOS.ts";
import { type NotaProdutosEmissor, recusaDeCancelamento, semDadosPessoais } from "../_shared/fiscal/produtos.ts";
import { type DependenciasProdutos, TIPOS_PRODUTOS } from "../_shared/fiscal/produtosAcesso.ts";
import { depsProdutosDoAmbiente } from "../_shared/fiscal/produtosProducao.ts";
import { copiarNotaProdutos, marcarCancelada } from "../_shared/fiscal/produtosSituacao.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { cancelamentoEmProcessamento, ErroNfse } from "../_shared/fiscal/spedyNfse.ts";

export type Dependencias = DependenciasProdutos;

export const PRAZO_REPETIR_MS = 10 * 60 * 1000;

export const MSG_CANCELAR_PRODUTOS = {
  confirmacao: "Confirme que entende que o cancelamento é uma ação fiscal e não pode ser desfeito.",
  motivo: {
    vazio: "Informe o motivo do cancelamento.",
    curto: "O motivo do cancelamento precisa ter pelo menos 15 caracteres.",
    longo: "O motivo do cancelamento pode ter no máximo 255 caracteres.",
    quebra_linha: "O motivo do cancelamento deve ficar em uma linha só.",
  },
  processando: "A nota ainda está sendo processada. Clique em Consultar situação e espere a autorização para cancelar.",
  jaCancelada: "Esta nota já está cancelada.",
  nadaACancelar: "Esta nota não foi autorizada, então não há o que cancelar.",
  semIdEmissor: "Esta nota não foi encontrada no emissor. Clique em Consultar situação e tente de novo.",
  outroAmbiente: "Esta nota foi emitida em outro ambiente (teste ou real) e não pode ser cancelada com a configuração atual da loja.",
  incerto: "O emissor não respondeu a tempo, então não sabemos se o pedido chegou. Clique em Consultar situação em alguns minutos; se a nota continuar autorizada, peça o cancelamento de novo.",
} as const;

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date().toISOString());

  return comTratamento("fiscal-produtos-cancelar", deps, async (req) => {
    const acesso = await autenticarOuNotaReal(req, deps, () => autenticarDonoLiberado(req, deps), TIPOS_PRODUTOS);
    const userId = acesso.userId;
    const c = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (c?.confirmarCancelamento !== true) return json({ error: MSG_CANCELAR_PRODUTOS.confirmacao, motivo: "confirmacao_cancelamento" }, 400);
    if (typeof c.nota_id !== "string" || !UUID.test(c.nota_id)) return json({ error: MSG_NFSE_FLUXO.corpoNota }, 400);
    const v = validarMotivoCancelamento(c.motivo);
    if (!v.ok) return json({ error: MSG_CANCELAR_PRODUTOS.motivo[v.erro], motivo: `motivo_${v.erro}` }, 400);
    const notaId = c.nota_id.toLowerCase();

    const { config, ambiente: ambienteConfig } = await lerMatrizNfse(deps, userId);
    const configId = String(config.id);
    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("id", notaId).eq("user_id", userId).in("tipo", TIPOS_PRODUTOS).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    const nota = r.data as Linha | null;
    if (!nota) return json({ error: MSG_NFSE_FLUXO.notaNaoEncontrada }, 404);
    const ambiente = ambienteDaNota(nota);
    if (!ambiente) return json({ error: MSG_NFSE_FLUXO.ambienteDesconhecido }, 409);
    // Antes de qualquer resposta sobre a nota real.
    const loja = ambiente === "producao"
      ? await autorizarProducao(deps, acesso, "ler", { configId, hoje: deps.hoje ?? hojeBrasilia, contexto: { nota_id: notaId, funcao: "cancelar", nota: "produtos" } })
      : null;

    const recusar = (error: string, motivo: string, status = 409) => json({ error, motivo, nota: notaPublica(nota) }, status);
    if (nota.status === "cancelada") return recusar(MSG_CANCELAR_PRODUTOS.jaCancelada, "ja_cancelada");
    if (nota.status === "processando") return recusar(MSG_CANCELAR_PRODUTOS.processando, "processando");
    if (nota.status !== "autorizada") return recusar(MSG_CANCELAR_PRODUTOS.nadaACancelar, "nao_autorizada");
    if (!nota.spedy_id) return recusar(MSG_CANCELAR_PRODUTOS.semIdEmissor, "sem_id_emissor");
    if (ambiente !== ambienteConfig && acesso.papel === "admin") return recusar(MSG_CANCELAR_PRODUTOS.outroAmbiente, "outro_ambiente");

    const modelo: ModeloNotaProdutos = nota.tipo === "nfe" ? "nfe" : "nfce";
    const amb = await depsProdutosDoAmbiente(deps, ambiente, { nota_id: notaId, funcao: "cancelar" });
    const chave = await chaveDaEmpresaNoAmbiente(amb, config, ambiente, loja);
    const spedyId = String(nota.spedy_id);

    const salvar = async (campos: Linha) => {
      const up = await deps.db.from("notas_fiscais").update(campos).eq("id", notaId);
      if (up.error) throw new Error(up.error.message);
      Object.assign(nota, campos);
    };
    const retorno = () => (nota.retorno as Linha | null) ?? {};
    const pedido = (): Linha => ({
      motivo_cancelamento: v.motivo,
      motivo_erro: null,
      retorno: { ...retorno(), cancelamento_solicitado_em: agora() },
    });
    const responder = (estado: "aguardando" | "cancelada") => json({ nota: notaPublica(nota), cancelamento: estado });
    /** Só com "canceled" da MESMA nota, no ambiente dela. */
    const confirmada = (n: NotaProdutosEmissor): boolean =>
      n.id === spedyId && n.ambiente === AMBIENTE_EMISSOR_ESPERADO[ambiente] && statusDaNota(n.status) === "cancelada";
    const cancelar = async (n: NotaProdutosEmissor, extra: Linha = {}) => {
      await marcarCancelada(deps, nota, { spedyStatus: n.status, protocolo: n.protocoloCancelamento, origem: "cancelamento", extra });
      // Cópia privada, com o XML do cancelamento se o emissor tiver. Falhar não muda o cancelamento.
      await copiarNotaProdutos(deps, { nota, userId, abrir: () => Promise.resolve({ emissor: amb.produtos, chave }) });
      return responder("cancelada");
    };
    const conferir = async (): Promise<NotaProdutosEmissor | null> => {
      try {
        return await amb.produtos.consultar(modelo, chave, spedyId);
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência do cancelamento falhou", { configId, notaId, motivo: err.motivo, status: err.status });
        return null;
      }
    };

    // Já pedido: primeiro vê como está.
    if (nota.motivo_cancelamento) {
      const atual = await conferir();
      if (atual && confirmada(atual)) return await cancelar(atual);
      const desde = Date.parse(String(retorno().cancelamento_solicitado_em ?? ""));
      const venceu = !(Date.parse(agora()) - desde < PRAZO_REPETIR_MS); // sem data: pode repetir
      const podeRepetir = !!atual && statusDaNota(atual.status) === "autorizada" && (venceu || recusaDeCancelamento(atual) !== null);
      if (!podeRepetir) return responder("aguardando");
    }

    let remota: NotaProdutosEmissor;
    try {
      remota = await amb.produtos.cancelar(modelo, chave, spedyId, v.motivo);
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      if (cancelamentoEmProcessamento(err)) {
        await salvar(pedido());
        await registrarEvento(deps, notaId, "produtos.cancelamento_solicitado", { codigo: "SPD002" });
        return responder("aguardando");
      }
      if (err.resultadoIncerto) {
        // Não sabemos se chegou: nada muda na nota, e pedir de novo continua possível.
        await registrarEvento(deps, notaId, "produtos.cancelamento_incerto", { motivo: err.motivo, status_http: err.status ?? null });
        log("cancelamento sem resposta", { configId, notaId, motivo: err.motivo, status: err.status });
        return recusar(MSG_CANCELAR_PRODUTOS.incerto, "incerto", 502);
      }
      if (err.motivo === "validacao") {
        // Pode ser "já cancelada". Confere antes de dizer não.
        const atual = await conferir();
        if (atual && confirmada(atual)) return await cancelar(atual, pedido());
        await registrarEvento(deps, notaId, "produtos.cancelamento_recusado", {
          status_http: err.status ?? null,
          motivo_bruto: semDadosPessoais(err instanceof ErroNfse ? err.detalhe : null, [v.motivo]),
        });
        log("emissor recusou o cancelamento", { configId, notaId, status: err.status });
        return recusar(err.message, "cancelamento_recusado", 422);
      }
      log("cancelamento falhou", { configId, notaId, motivo: err.motivo, status: err.status });
      return recusar(err.message, "emissor", 502);
    }

    if (confirmada(remota)) return await cancelar(remota, pedido());
    await salvar({ ...pedido(), spedy_status: remota.status });
    await registrarEvento(deps, notaId, "produtos.cancelamento_solicitado", { spedy_status: remota.status });
    log("cancelamento solicitado", { configId, notaId, spedy_status: remota.status });
    return responder("aguardando");
  });
}
