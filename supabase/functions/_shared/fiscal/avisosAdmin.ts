// Avisos ao admin do MecApp (push + sino): capacidade da Spedy e pedido de nota real.
// Regra: aviso NUNCA muda a resposta nem atrasa quem está usando. Tudo roda depois da
// resposta pronta e qualquer falha só vai para o log. Textos sem dado de loja ou cliente.

/** Linha de fiscal_alertas_novos() (migration 20270110140000). */
export interface AlertaCapacidade {
  assunto: string;
  percentual: number;
  usadas: number;
  total: number;
}

export interface AvisoAdmin {
  title: string;
  body: string;
  url: string;
  event_key: string;
}

export interface DependenciasAviso {
  /** RPC fiscal_alertas_novos: já marca como enviados. */
  alertasNovos: () => Promise<AlertaCapacidade[]>;
  enviar: (aviso: AvisoAdmin) => Promise<void>;
  /** EdgeRuntime.waitUntil. */
  depois: (tarefa: Promise<void>) => void;
  log?: (passo: string, detalhes?: Record<string, unknown>) => void;
}

const URL_PAINEL = "/admin/fiscal-liberacao";

const ASSUNTOS: Record<string, { nome: string; cheio: string }> = {
  notas: { nome: "Notas reais do mês", cheio: "Acima disso a Spedy cobra à parte. Nenhuma loja foi bloqueada." },
  vagas_teste: { nome: "Vagas de teste na Spedy", cheio: "Novas lojas não conseguem conectar. Peça mais vagas à Spedy." },
  vagas_reais: { nome: "Vagas de nota real na Spedy", cheio: "Novas lojas não conseguem ativar. Peça mais vagas à Spedy." },
};

export function textoAlerta(a: AlertaCapacidade): AvisoAdmin {
  const s = ASSUNTOS[a.assunto] ?? { nome: a.assunto, cheio: "" };
  const conta = `${a.usadas} de ${a.total} em uso.`;
  return {
    title: a.percentual >= 100 ? `${s.nome}: limite atingido` : `${s.nome}: ${a.percentual}%`,
    body: a.percentual >= 100 && s.cheio ? `${conta} ${s.cheio}` : conta,
    url: URL_PAINEL,
    event_key: "fiscal_capacidade",
  };
}

export const AVISO_PEDIDO: AvisoAdmin = {
  title: "Novo pedido de nota fiscal real",
  body: "Uma loja pediu para emitir nota real. Abra o painel Fiscal para decidir.",
  url: URL_PAINEL,
  event_key: "fiscal_pedido_producao",
};

export function mandarDepois(deps: DependenciasAviso, trabalho: () => Promise<void>): void {
  const seguro = async () => {
    try {
      await trabalho();
    } catch {
      deps.log?.("aviso ao admin não enviado");
    }
  };
  try {
    deps.depois(seguro());
  } catch {
    deps.log?.("aviso ao admin não agendado");
  }
}

/** Depois de cada resposta 200, confere os limites. A resposta sai igual, na mesma hora. */
export function comAvisoCapacidade(handler: (req: Request) => Promise<Response>, deps: DependenciasAviso) {
  return async (req: Request): Promise<Response> => {
    const resposta = await handler(req);
    if (req.method === "POST" && resposta.status === 200) {
      mandarDepois(deps, async () => {
        for (const a of await deps.alertasNovos()) await deps.enviar(textoAlerta(a));
      });
    }
    return resposta;
  };
}
