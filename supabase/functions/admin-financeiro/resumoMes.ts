// Resumo de um mês escolhido no Financeiro do admin: quem entrou e quem saiu.
//
// Funções puras, sem imports (rodam no deno test):
//   deno test supabase/functions/admin-financeiro/resumoMes.test.ts
//
// "Saiu no mês" = o período pago acabou dentro do mês e o cliente não pagou o
// seguinte. Duas fontes, porque `assinaturas` guarda só 1 linha por usuário e
// sobrescreve data_fim a cada pagamento:
//   1. Estado atual: plano pago, status != active, data_fim no mês. Pega quem
//      continua fora até hoje (PIX, cartão, Ticto, Stripe).
//   2. Lacunas no PIX (`pagamentos_pix`): o período de um pagamento acabou no
//      mês e o pagamento seguinte veio mais de FOLGA_RETORNO_MS depois. Pega
//      quem saiu e voltou mais tarde (a linha atual já não mostra a saída).
// Cartão não tem livro-razão de renovações, então quem saiu do cartão e
// voltou depois só aparece pela fonte 1 enquanto estiver fora.

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Pagou mais de 10 dias depois do fim do período = saiu e voltou. Mesmo corte
 * da "reativação" do KPI de novos assinantes (40 dias entre pagamentos de um
 * plano de 30 dias).
 */
export const FOLGA_RETORNO_MS = 10 * DIA_MS;

export const PLANOS_PAGOS = [
  "basico_mensal", "basico_anual",
  "intermediario_mensal", "intermediario_anual",
  "profissional_mensal", "profissional_anual",
  "profissional_ultra_mensal", "profissional_ultra_anual",
];

export type MotivoSaida =
  | "pediu_cancelamento" // cancelou antes do fim do período pago
  | "cartao_recusado" // cobrança do cartão falhou (past_due/unpaid)
  | "venceu_sem_pagar" // venceu e não pagou (cron cancelou depois da carência)
  | "voltou_depois"; // ficou sem pagar e pagou de novo mais tarde

export interface AssinaturaResumo {
  user_id: string;
  plano_tipo: string | null;
  status: string | null;
  data_fim: string | null;
  cancelado_em: string | null;
}

export interface PagamentoPixResumo {
  user_id: string;
  paid_at: string | null;
  plano_tipo: string | null;
}

export interface Saida {
  user_id: string;
  plano_tipo: string;
  motivo: MotivoSaida;
  /** Fim do período pago (instante ISO). */
  venceu_em: string;
  /** Só em "voltou_depois": quando pagou de novo. */
  voltou_em: string | null;
}

/** "AAAA-MM" válido (mês 01-12, ano 2020-2100). */
export function mesValido(mes: unknown): mes is string {
  if (typeof mes !== "string" || !/^\d{4}-\d{2}$/.test(mes)) return false;
  const [ano, m] = mes.split("-").map(Number);
  return ano >= 2020 && ano <= 2100 && m >= 1 && m <= 12;
}

/**
 * Início e fim (exclusivo) do mês no horário de Brasília, como instantes reais.
 * Brasília é −03:00 o ano todo desde 2019: meia-noite lá = 03:00 UTC.
 */
export function limitesMesBrasilia(mes: string): { inicio: Date; fimExcl: Date } {
  const [ano, m] = mes.split("-").map(Number);
  return {
    inicio: new Date(Date.UTC(ano, m - 1, 1, 3)),
    fimExcl: new Date(Date.UTC(ano, m, 1, 3)),
  };
}

function ms(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const v = new Date(iso).getTime();
  return Number.isNaN(v) ? null : v;
}

/** Fim do período de um pagamento (mesma regra do pagarme-webhook). */
export function fimDoPeriodoMs(pagoEmMs: number, planoTipo: string): number {
  return pagoEmMs + (planoTipo.includes("anual") ? 365 : 30) * DIA_MS;
}

export function calcSaidasMes(params: {
  assinaturas: AssinaturaResumo[];
  pagosPix: PagamentoPixResumo[];
  /** data_inicio das assinaturas de cartão: um cartão no meio da lacuna do PIX não é saída. */
  inicioCartaoPorUser: Map<string, number>;
  inicio: Date;
  fimExcl: Date;
  agora: Date;
  bloqueados: Set<string>;
}): Saida[] {
  const { assinaturas, pagosPix, inicioCartaoPorUser, bloqueados } = params;
  const ini = params.inicio.getTime();
  const fim = params.fimExcl.getTime();
  const agora = params.agora.getTime();
  const noMes = (t: number) => t >= ini && t < fim && t < agora;

  const saidas = new Map<string, Saida>();

  // 1. Estado atual
  for (const a of assinaturas) {
    if (bloqueados.has(a.user_id)) continue;
    if (!PLANOS_PAGOS.includes(a.plano_tipo ?? "")) continue;
    if (a.status === "active") continue;
    const venceu = ms(a.data_fim);
    if (venceu === null || !noMes(venceu)) continue;
    const cancelou = ms(a.cancelado_em);
    const motivo: MotivoSaida =
      cancelou !== null && cancelou < venceu
        ? "pediu_cancelamento"
        : a.status === "past_due" || a.status === "unpaid"
          ? "cartao_recusado"
          : "venceu_sem_pagar";
    saidas.set(a.user_id, {
      user_id: a.user_id,
      plano_tipo: a.plano_tipo as string,
      motivo,
      venceu_em: new Date(venceu).toISOString(),
      voltou_em: null,
    });
  }

  // 2. Lacunas no PIX
  const porUser = new Map<string, Array<{ t: number; plano: string }>>();
  for (const p of pagosPix) {
    const t = ms(p.paid_at);
    if (t === null || !p.plano_tipo) continue;
    const arr = porUser.get(p.user_id);
    if (arr) arr.push({ t, plano: p.plano_tipo });
    else porUser.set(p.user_id, [{ t, plano: p.plano_tipo }]);
  }
  for (const [userId, arr] of porUser) {
    if (bloqueados.has(userId) || saidas.has(userId)) continue;
    arr.sort((x, y) => x.t - y.t);
    // Fim do período coberto até aqui (pagamentos antecipados somam cobertura).
    let cobertoAte = -Infinity;
    for (let i = 0; i < arr.length - 1; i++) {
      cobertoAte = Math.max(cobertoAte, fimDoPeriodoMs(arr[i].t, arr[i].plano));
      const proximo = arr[i + 1].t;
      if (proximo - cobertoAte <= FOLGA_RETORNO_MS) continue;
      if (!noMes(cobertoAte)) continue;
      const cartao = inicioCartaoPorUser.get(userId);
      if (cartao !== undefined && cartao > arr[i].t && cartao < proximo) continue;
      saidas.set(userId, {
        user_id: userId,
        plano_tipo: arr[i].plano,
        motivo: "voltou_depois",
        venceu_em: new Date(cobertoAte).toISOString(),
        voltou_em: new Date(proximo).toISOString(),
      });
      break;
    }
  }

  return Array.from(saidas.values()).sort(
    (a, b) => new Date(a.venceu_em).getTime() - new Date(b.venceu_em).getTime(),
  );
}

/**
 * Só no mês em andamento: planos pagos ainda "active" que venceram no mês e
 * estão na carência (podem pagar ainda), e os que vencem até o fim do mês.
 */
export function calcPendentesMes(params: {
  assinaturas: AssinaturaResumo[];
  inicio: Date;
  fimExcl: Date;
  agora: Date;
  bloqueados: Set<string>;
}): { em_carencia: number; vencem_ate_fim_do_mes: number } {
  const ini = params.inicio.getTime();
  const fim = params.fimExcl.getTime();
  const agora = params.agora.getTime();
  let em_carencia = 0;
  let vencem_ate_fim_do_mes = 0;
  for (const a of params.assinaturas) {
    if (params.bloqueados.has(a.user_id)) continue;
    if (!PLANOS_PAGOS.includes(a.plano_tipo ?? "")) continue;
    if (a.status !== "active") continue;
    const venceu = ms(a.data_fim);
    if (venceu === null || venceu < ini || venceu >= fim) continue;
    if (venceu < agora) em_carencia++;
    else vencem_ate_fim_do_mes++;
  }
  return { em_carencia, vencem_ate_fim_do_mes };
}
