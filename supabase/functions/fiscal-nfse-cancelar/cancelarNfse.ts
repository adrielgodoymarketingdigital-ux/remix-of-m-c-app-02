// Fluxo de fiscal-nfse-cancelar (Parte C do módulo fiscal). Ordem das guardas:
//   1. token + admin; corpo { nota_id, motivo, confirmarCancelamento: true }
//      (sem confirmarCancelamento === true, nota_id inválido ou motivo fora dos
//      limites -> 400, sem ler nada do emissor)
//   2. fiscal_config da matriz; nota do PRÓPRIO usuário e tipo 'nfse' (senão 404)
//   3. nota de produção: admin com liberação por usuário (FISCAL_PRODUCAO_USER_IDS;
//      senão 409); dono com a empresa real ativa da loja. Fiscal desligado, loja não
//      liberada e freio NÃO impedem cancelar nota real já emitida (autenticarOuNotaReal)
//   4. só status 'autorizada' (processando: aguarde; cancelada: já cancelada;
//      rejeitada/erro: não há o que cancelar) -> 409
//   5. config da loja no mesmo ambiente da nota (admin; o dono tem uma chave por ambiente); dependências e chave do ambiente
//      (depsDoAmbiente / chaveDaEmpresaNoAmbiente, como a emissão)
//   6. cancelamento já pedido (motivo_cancelamento gravado): NÃO pede de novo;
//      consulta o emissor e devolve o estado. Só pede outra vez se o município
//      RECUSOU o pedido anterior e a nota continua autorizada
//   7. DELETE no emissor. A Spedy cancela de forma ASSÍNCRONA: a nota segue
//      'autorizada' (com motivo_cancelamento) até o emissor devolver "canceled";
//      sem status novo e sem migration.
// Hora do pedido: notas_fiscais.retorno.cancelamento_solicitado_em (coluna jsonb sem
// outro uso; sem migration). A tela lê só essa chave para avisar quando o emissor
// passa de 24 horas sem confirmar. Nada sensível vai em retorno.
// O texto do motivo é da loja: vai para notas_fiscais.motivo_cancelamento e para o
// emissor, NUNCA para log nem para notas_fiscais_eventos (pode ter dado pessoal).
import { autenticarDonoLiberado, comTratamento, hojeBrasilia, json, type Linha } from "../_shared/fiscal/acesso.ts";
import { guardarCopias } from "../_shared/fiscal/copiaNotas.ts";
import { type NotaServicoEmissor, statusDaNota, validarMotivoCancelamento } from "../_shared/fiscal/nfse.ts";
import {
  ambienteDaNota,
  autenticarOuNotaReal,
  autorizarProducao,
  chaveDaEmpresaNoAmbiente,
  type DependenciasNfse,
  depsDoAmbiente,
  lerMatrizNfse,
  MSG_NFSE_FLUXO,
  notaPublica,
  registrarEvento,
  UUID,
} from "../_shared/fiscal/nfseAcesso.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { cancelamentoEmProcessamento, ErroNfse, recusaDeCancelamentoNfse } from "../_shared/fiscal/spedyNfse.ts";

export type Dependencias = DependenciasNfse;

export const MSG_CANCELAR = {
  confirmacao: "Confirme que entende que o cancelamento é uma ação fiscal e não pode ser desfeito.",
  corpoNota: MSG_NFSE_FLUXO.corpoNota,
  notaNaoEncontrada: MSG_NFSE_FLUXO.notaNaoEncontrada,
  motivo: {
    vazio: "Informe o motivo do cancelamento.",
    curto: "O motivo do cancelamento precisa ter pelo menos 15 caracteres.",
    longo: "O motivo do cancelamento pode ter no máximo 255 caracteres.",
    quebra_linha: "O motivo do cancelamento deve ficar em uma linha só.",
  },
  processando: "A nota ainda está sendo processada pelo emissor. Aguarde a autorização para cancelar.",
  jaCancelada: "Esta NFS-e já está cancelada.",
  nadaACancelar: "Esta NFS-e não foi autorizada, então não há o que cancelar.",
  semIdEmissor: "Esta nota não foi encontrada no emissor. Clique em Atualizar status e tente de novo.",
  outroAmbiente:
    "Esta nota foi emitida em outro ambiente (teste ou real) e não pode ser cancelada com a configuração atual da loja.",
  incerto:
    "O emissor não respondeu a tempo. Clique em Atualizar status em alguns minutos; se a nota continuar autorizada, peça o cancelamento de novo.",
} as const;

/** Estado do cancelamento devolvido à tela (além da nota). */
export type EstadoCancelamento = "aguardando" | "cancelada";

function lerCorpo(c: unknown): { notaId: string | null; motivo: unknown; confirmado: boolean } {
  const o = c && typeof c === "object" ? (c as Record<string, unknown>) : {};
  const id = typeof o.nota_id === "string" && UUID.test(o.nota_id) ? o.nota_id.toLowerCase() : null;
  return { notaId: id, motivo: o.motivo, confirmado: o.confirmarCancelamento === true };
}

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date().toISOString());

  return comTratamento("fiscal-nfse-cancelar", deps, async (req) => {
    // 1
    const acesso = await autenticarOuNotaReal(req, deps, () => autenticarDonoLiberado(req, deps));
    const userId = acesso.userId;
    const corpo = lerCorpo(await req.json().catch(() => null));
    if (!corpo.confirmado) return json({ error: MSG_CANCELAR.confirmacao, motivo: "confirmacao_cancelamento" }, 400);
    if (!corpo.notaId) return json({ error: MSG_CANCELAR.corpoNota }, 400);
    const v = validarMotivoCancelamento(corpo.motivo);
    if (!v.ok) return json({ error: MSG_CANCELAR.motivo[v.erro], motivo: `motivo_${v.erro}` }, 400);
    const notaId = corpo.notaId;

    // 2
    const { config, ambiente: ambienteConfig } = await lerMatrizNfse(deps, userId);
    const configId = String(config.id);
    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("id", notaId).eq("user_id", userId).eq("tipo", "nfse").maybeSingle();
    if (r.error) throw new Error(r.error.message);
    const nota = r.data as Linha | null;
    if (!nota) return json({ error: MSG_CANCELAR.notaNaoEncontrada }, 404);
    const ambiente = ambienteDaNota(nota);
    if (!ambiente) return json({ error: MSG_NFSE_FLUXO.ambienteDesconhecido }, 409);

    // 3 (antes de qualquer resposta sobre a nota real)
    const loja = ambiente === "producao"
      ? await autorizarProducao(deps, acesso, "ler", {
        configId,
        hoje: deps.hoje ?? hojeBrasilia,
        contexto: { nota_id: notaId, funcao: "cancelar" },
      })
      : null;

    // 4
    const status = String(nota.status);
    if (status === "cancelada") return json({ error: MSG_CANCELAR.jaCancelada, motivo: "ja_cancelada", nota: notaPublica(nota) }, 409);
    if (status === "processando") return json({ error: MSG_CANCELAR.processando, motivo: "processando", nota: notaPublica(nota) }, 409);
    if (status !== "autorizada") { // rejeitada, erro (ou valor inesperado)
      return json({ error: MSG_CANCELAR.nadaACancelar, motivo: "nao_autorizada", nota: notaPublica(nota) }, 409);
    }
    if (!nota.spedy_id) return json({ error: MSG_CANCELAR.semIdEmissor, nota: notaPublica(nota) }, 409);

    // 5
    if (ambiente !== ambienteConfig && acesso.papel === "admin") return json({ error: MSG_CANCELAR.outroAmbiente, nota: notaPublica(nota) }, 409);
    const amb = await depsDoAmbiente(deps, ambiente, { nota_id: notaId, funcao: "cancelar" });
    const chave = await chaveDaEmpresaNoAmbiente(amb, config, ambiente, loja);
    const spedyId = String(nota.spedy_id);

    const salvar = async (campos: Linha) => {
      const up = await deps.db.from("notas_fiscais").update(campos).eq("id", notaId);
      if (up.error) throw new Error(up.error.message);
      Object.assign(nota, campos);
    };
    /** Campos do pedido aceito: motivo + hora do pedido (não sobrescreve outras chaves de retorno). */
    const pedido = (): Linha => {
      // Pedido novo depois de uma recusa: a recusa antiga sai da nota.
      const { cancelamento_recusado_em: recusadoEm, ...retorno } = (nota.retorno as Linha | null) ?? {};
      return {
        motivo_cancelamento: v.motivo,
        retorno: { ...retorno, cancelamento_solicitado_em: agora() },
        ...(recusadoEm ? { motivo_erro: null } : {}),
      };
    };
    const responder = (estado: EstadoCancelamento) => json({ nota: notaPublica(nota), cancelamento: estado });

    /** O emissor confirmou: 'cancelada' + cancelada_em; o motivo gravado fica. */
    const marcarCancelada = async (remota: NotaServicoEmissor) => {
      await salvar({ status: "cancelada", spedy_status: remota.status, cancelada_em: nota.cancelada_em ?? agora(), motivo_erro: null });
      await registrarEvento(deps, notaId, "nfse.cancelada", { spedy_status: remota.status });
      // Cópia privada, com o XML do cancelamento se o emissor tiver. Falhar não muda o cancelamento.
      if (deps.copias) {
        await guardarCopias({
          copias: deps.copias,
          nota,
          userId,
          log,
          evento: (tipo, payload) => registrarEvento(deps, notaId, `nfse.${tipo}`, payload),
          fontes: () => Promise.resolve({
            xml: () => amb.nfse.baixarXml(chave, spedyId),
            pdf: () => amb.nfse.baixarPdf(chave, spedyId),
            xml_cancelamento: amb.nfse.baixarXmlCancelamento && (() => amb.nfse.baixarXmlCancelamento!(chave, spedyId)),
          }),
        });
      }
      return responder("cancelada");
    };

    /** Estado atual no emissor, sem pedir nada (idempotência / conferência depois de recusa). */
    const conferir = async (): Promise<NotaServicoEmissor | null> => {
      try {
        return await amb.nfse.consultar(chave, spedyId);
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência do cancelamento falhou", { configId, notaId, motivo: err.motivo, status: err.status });
        return null;
      }
    };

    // 6: já pedido -> só consulta (a não ser que o município tenha recusado)
    if (nota.motivo_cancelamento) {
      const remota = await conferir();
      if (remota && statusDaNota(remota.status) === "cancelada") return await marcarCancelada(remota);
      const recusado = !!(nota.retorno as Linha | null)?.cancelamento_recusado_em || (!!remota && recusaDeCancelamentoNfse(remota) !== null);
      if (!recusado || !remota || statusDaNota(remota.status) !== "autorizada") return responder("aguardando");
    }

    // 7
    let remota: NotaServicoEmissor;
    try {
      remota = await amb.nfse.cancelar(chave, spedyId, v.motivo);
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      const detalhe = err instanceof ErroNfse ? err.detalhe ?? null : null;
      if (cancelamentoEmProcessamento(err)) {
        // SPD002: um pedido anterior já está no emissor. Não repetir; aguardar.
        await salvar(pedido());
        await registrarEvento(deps, notaId, "nfse.cancelamento_solicitado", { codigo: "SPD002" });
        return responder("aguardando");
      }
      if (err.resultadoIncerto) {
        // Não sabemos se chegou: nada gravado, para o "pedir de novo" continuar possível
        // (se já estiver em processamento, a Spedy responde SPD002 e cai no caso acima).
        await registrarEvento(deps, notaId, "nfse.cancelamento_incerto", { motivo: err.motivo, status_http: err.status ?? null });
        log("cancelamento sem resposta", { configId, notaId, motivo: err.motivo, status: err.status });
        return json({ error: MSG_CANCELAR.incerto, nota: notaPublica(nota) }, 502);
      }
      if (err.motivo === "validacao") {
        // Recusa sem código documentado: pode ser "já cancelada". Confere antes de dizer não.
        const atual = await conferir();
        if (atual && statusDaNota(atual.status) === "cancelada") {
          await salvar(pedido());
          return await marcarCancelada(atual);
        }
        await registrarEvento(deps, notaId, "nfse.cancelamento_recusado", { status_http: err.status ?? null, motivo_bruto: detalhe });
        log("emissor recusou o cancelamento", { configId, notaId, motivo: err.motivo, status: err.status });
        return json({ error: err.message, motivo: "cancelamento_recusado", nota: notaPublica(nota) }, 422);
      }
      log("cancelamento falhou", { configId, notaId, motivo: err.motivo, status: err.status });
      return json({ error: err.message, nota: notaPublica(nota) }, 502);
    }

    await salvar({ ...pedido(), spedy_status: remota.status });
    if (statusDaNota(remota.status) === "cancelada") return await marcarCancelada(remota);
    await registrarEvento(deps, notaId, "nfse.cancelamento_solicitado", { spedy_status: remota.status });
    log("cancelamento solicitado", { configId, notaId, spedy_status: remota.status });
    return responder("aguardando");
  });
}
