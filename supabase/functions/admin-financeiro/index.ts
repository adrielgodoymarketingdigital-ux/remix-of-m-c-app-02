import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { nowBrasilia } from "../_shared/tz.ts";
import {
  calcPendentesMes,
  calcSaidasMes,
  limitesMesBrasilia,
  mesValido,
  type AssinaturaResumo,
  type PagamentoPixResumo,
} from "./resumoMes.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const log = (step: string, details?: unknown) => {
  const d = details ? ` - ${JSON.stringify(details)}` : "";
  console.log(`[ADMIN-FINANCEIRO] ${step}${d}`);
};

const MES_NOMES_PT = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

// Meses excluídos do cálculo de crescimento/projeção por serem dados de migração/lançamento.
// 2026-03: onda de lançamento no Stripe (~88 "novos" — só visível depois que o
//   event-stream passou a ler admin_notifications; admin_notifications só existe
//   desde ~fev/2026, então fev é parcial e jan é zero — série pré-março não é confiável).
// 2026-04, 2026-05: carga de migração Stripe → Pagar.me.
const MESES_MIGRAÇÃO = ["2026-03", "2026-04", "2026-05"];

function buildSnapshots(
  todasAss: Array<{ user_id: string; data_inicio: string | null; data_fim: string | null; cancelado_em: string | null }>,
  todosProf: Array<{ user_id: string; created_at: string | null }>,
  agora: Date,
  historicoMeses: number,
  // Data em que cada usuário virou assinante pagante pela 1ª vez (ms epoch).
  // Fonte única e validada: MIN(paid_at) em pagamentos_pix + data_inicio de assinaturas de cartão.
  // NÃO usar assinaturas.data_inicio de PIX aqui — ele é sobrescrito a cada renovação
  // e reconta renovação como assinante novo.
  primeiroPagamentoPorUser: Map<string, number>
) {
  const snapshots = [];
  for (let i = historicoMeses - 1; i >= 0; i--) {
    const refDate = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
    const inicioMes = new Date(refDate.getFullYear(), refDate.getMonth(), 1);
    const fimMes = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0, 23, 59, 59, 999);
    const mesStr = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, "0")}`;
    const mesLabel = `${MES_NOMES_PT[refDate.getMonth()]}/${String(refDate.getFullYear()).slice(2)}`;

    const cadastros_acumulados = todosProf.filter((p) => p.created_at && new Date(p.created_at) <= fimMes).length;
    const novos_cadastros = todosProf.filter((p) => {
      if (!p.created_at) return false;
      const d = new Date(p.created_at);
      return d >= inicioMes && d <= fimMes;
    }).length;

    const pagantes_ativos = todasAss.filter((a) => {
      if (!a.data_inicio) return false;
      if (new Date(a.data_inicio) > fimMes) return false;
      if (a.cancelado_em && new Date(a.cancelado_em) <= inicioMes) return false;
      if (a.data_fim && new Date(a.data_fim) < inicioMes) return false;
      return true;
    }).length;

    const novos_pagantes = Array.from(primeiroPagamentoPorUser.values()).filter(
      (ts) => ts >= inicioMes.getTime() && ts <= fimMes.getTime()
    ).length;
    const isMigracao = MESES_MIGRAÇÃO.includes(mesStr);

    snapshots.push({
      mes: mesLabel, data: mesStr,
      cadastros_acumulados, novos_cadastros,
      pagantes_ativos, novos_pagantes,
      crescimento_cadastros_pct: null as number | null,
      crescimento_pagantes_pct: null as number | null,
      migracao: isMigracao,
    });
  }

  for (let i = 1; i < snapshots.length; i++) {
    // Não calcular crescimento partindo de um mês de migração (o anterior)
    if (snapshots[i - 1].migracao || snapshots[i].migracao) {
      snapshots[i].crescimento_cadastros_pct = null;
      snapshots[i].crescimento_pagantes_pct = null;
      continue;
    }
    const ac = snapshots[i - 1].cadastros_acumulados;
    snapshots[i].crescimento_cadastros_pct = ac > 0
      ? ((snapshots[i].cadastros_acumulados - ac) / ac) * 100
      : snapshots[i].cadastros_acumulados > 0 ? 100 : 0;

    const ap = snapshots[i - 1].pagantes_ativos;
    snapshots[i].crescimento_pagantes_pct = ap > 0
      ? ((snapshots[i].pagantes_ativos - ap) / ap) * 100
      : snapshots[i].pagantes_ativos > 0 ? 100 : 0;
  }

  return snapshots;
}

// Retorna a média de novos por mês (absoluto), excluindo meses de migração e o mês atual incompleto
function calcMediaNovos(snapshots: ReturnType<typeof buildSnapshots>, campo: "novos_cadastros" | "novos_pagantes", mesAtualStr: string) {
  const vals = snapshots.filter((s) => !s.migracao && s.data !== mesAtualStr && s[campo] > 0);
  if (vals.length === 0) return 0;
  return Math.round(vals.reduce((acc, s) => acc + s[campo], 0) / vals.length);
}

// Projeção somando média de novos por mês ao total atual (crescimento linear/absoluto)
function calcProj(totalAtual: number, mediaNovosPosMes: number) {
  return [1, 3, 6, 12].map((meses) => ({
    meses,
    label: meses === 1 ? "1 mês" : `${meses} meses`,
    projetado: totalAtual + mediaNovosPosMes * meses,
    novos_esperados: mediaNovosPosMes * meses,
  }));
}

function calcCrescimentoAbsoluto(
  snapshots: ReturnType<typeof buildSnapshots>,
  agora: Date
) {
  const mesAtualStr = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
  const mesPassadoDate = new Date(agora.getFullYear(), agora.getMonth() - 1, 1);
  const mesPassadoStr = `${mesPassadoDate.getFullYear()}-${String(mesPassadoDate.getMonth() + 1).padStart(2, "0")}`;

  const snapAtual = snapshots.find((s) => s.data === mesAtualStr);
  const snapPassado = snapshots.find((s) => s.data === mesPassadoStr);

  // Últimos 3 meses excluindo migração
  const ultimos3 = snapshots
    .filter((s) => !s.migracao)
    .slice(-3);

  const novos_cadastros_3m = ultimos3.reduce((acc, s) => acc + s.novos_cadastros, 0);
  const novos_pagantes_3m = ultimos3.reduce((acc, s) => acc + s.novos_pagantes, 0);
  const media_cadastros_3m = ultimos3.length > 0 ? Math.round(novos_cadastros_3m / ultimos3.length) : 0;
  const media_pagantes_3m = ultimos3.length > 0 ? Math.round(novos_pagantes_3m / ultimos3.length) : 0;

  return {
    mes_atual: {
      label: snapAtual?.mes ?? "",
      novos_cadastros: snapAtual?.novos_cadastros ?? 0,
      novos_pagantes: snapAtual?.novos_pagantes ?? 0,
    },
    mes_passado: {
      label: snapPassado?.mes ?? "",
      novos_cadastros: snapPassado && !snapPassado.migracao ? snapPassado.novos_cadastros : null,
      novos_pagantes: snapPassado && !snapPassado.migracao ? snapPassado.novos_pagantes : null,
    },
    ultimos_3_meses: {
      novos_cadastros: novos_cadastros_3m,
      novos_pagantes: novos_pagantes_3m,
      media_mensal_cadastros: media_cadastros_3m,
      media_mensal_pagantes: media_pagantes_3m,
    },
    previsao_proximo_mes: {
      cadastros: media_cadastros_3m,
      pagantes: media_pagantes_3m,
    },
  };
}

// Preços mensalizados em reais (para cálculo de MRR)
const PRECOS_MES: Record<string, number> = {
  basico_mensal: 19.90,
  intermediario_mensal: 39.90,
  profissional_mensal: 79.90,
  profissional_ultra_mensal: 129.90,
  basico_anual: 15.90,
  intermediario_anual: 31.90,
  profissional_anual: 74.90,
  profissional_ultra_anual: 109.90,
};

const PLANO_NOMES: Record<string, string> = {
  basico_mensal: "Básico Mensal",
  intermediario_mensal: "Intermediário Mensal",
  profissional_mensal: "Profissional Mensal",
  profissional_ultra_mensal: "Profissional Ultra Mensal",
  basico_anual: "Básico Anual",
  intermediario_anual: "Intermediário Anual",
  profissional_anual: "Profissional Anual",
  profissional_ultra_anual: "Profissional Ultra Anual",
};

// Taxas Pagar.me padrão (configuráveis aqui)
const TAXA_CARTAO_PERCENTUAL = 0.0379; // 3,79%
const TAXA_CARTAO_FIXA = 0.39;          // R$ 0,39 por transação
const TAXA_PIX_PERCENTUAL = 0.0099;     // 0,99%
const TAXA_PIX_FIXA = 0;

function liquidoCartao(bruto: number): number {
  return Math.max(0, bruto * (1 - TAXA_CARTAO_PERCENTUAL) - TAXA_CARTAO_FIXA);
}
function liquidoPix(bruto: number): number {
  return Math.max(0, bruto * (1 - TAXA_PIX_PERCENTUAL) - TAXA_PIX_FIXA);
}

async function pagarmeFetch(path: string, secretKey: string) {
  const auth = btoa(`${secretKey}:`);
  const url = `https://api.pagar.me/core/v5${path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Pagar.me ${path} ${res.status}: ${txt.slice(0, 300)}`);
  }
  return await res.json();
}

// Busca as operações de saldo (balance operations) da Pagar.me dentro do mês.
// Essa é a mesma fonte usada na tela "Financeiro > Extrato" do dashboard.
// Tipo "payable" = entrada de pagamento (já líquida de taxa) — é o que bate
// com o extrato. "transfer" (saque) e "external_settlement" (ajustes) não
// são "recebido" e ficam de fora. A API não filtra de forma confiável por
// created_since/until nesse endpoint, então paginamos e filtramos localmente,
// parando quando a página trouxer apenas operações anteriores ao mês.
async function pagarmeOperacoesRecebidasNoPeriodo(
  secretKey: string,
  mesInicio: Date,
  mesFim: Date,
) {
  const operacoes: any[] = [];
  let page = 1;
  const size = 100;
  while (true) {
    const data = await pagarmeFetch(
      `/balance/operations?page=${page}&size=${size}`,
      secretKey,
    );
    const batch = data?.data || [];
    if (batch.length === 0) break;
    operacoes.push(...batch);
    const ultimaData = batch[batch.length - 1]?.created_at ? new Date(batch[batch.length - 1].created_at) : null;
    if (ultimaData && ultimaData < mesInicio) break; // já passou do início do mês, resultados ficam mais antigos
    if (batch.length < size) break;
    page += 1;
    if (page > 50) break; // salvaguarda contra loop infinito
  }

  // "payable" = venda processada direto na Pagar.me. "external_settlement" =
  // liquidação de valores vindos de arranjos externos (ex: outro canal de
  // cobrança), mas que entram no saldo disponível da conta — também é
  // dinheiro recebido e aparece no extrato.
  return operacoes.filter((o: any) => {
    if (o.type !== "payable" && o.type !== "external_settlement") return false;
    const createdAt = o.created_at ? new Date(o.created_at) : null;
    if (!createdAt) return false;
    return createdAt >= mesInicio && createdAt <= mesFim;
  });
}


// ─────────────────────────────────────────────────────────────────────
// "Novos Assinantes do Mês" — lógica única e já validada manualmente:
//   • PIX  → cada evento = paid_at de pagamentos_pix (status = 'paid')
//   • Cartão → 1 evento = data_inicio da assinatura (payment_provider
//     'pagarme', plano pago). data_inicio de cartão NÃO é sobrescrito nas
//     renovações; o de PIX é — por isso PIX vem do livro-razão pagamentos_pix.
//   • Gateway → 1 evento = created_at de admin_notifications de assinatura
//     QUE TENHAM evidência de cobrança real (stripe_subscription_id, ou
//     pagarme_order_id, ou valor_centavos nos dados). Cobre pagamentos
//     Stripe/Ticto pré-migração: sem isso, quem pagava por outro gateway e
//     migrou pra PIX/cartão aparecia como "novo" no mês da migração.
//   • Novo assinante  = 1º evento de todos (MIN) cai dentro do mês.
//   • Reativação      = pagou no mês, 1º evento antes do mês, e houve lacuna
//                       (> 40 dias sem pagar, ou nenhum pagamento anterior).
//   • Renovação       = pagou no mês em continuidade (lacuna <= 40 dias).
// Sem o filtro "migrado" (comparava assinaturas.created_at x 1º pagamento) —
// era frágil e excluía quem teve trial longo.
const GAP_NOVO_ASSINANTE_MS = 40 * 24 * 60 * 60 * 1000;

type OrigemEvento = "pix" | "cartao" | "gateway";
type EventoPagamento = { ts: number; origem: OrigemEvento };

// Uma notificação de assinatura só entra no event-stream se comprovar cobrança.
// `nova_assinatura` "companheira" (stripe null, sem order id, sem valor) é ruído.
function notifTemEvidenciaCobranca(dados: Record<string, unknown> | null): boolean {
  if (!dados) return false;
  const stripe = dados["stripe_subscription_id"];
  const stripeOk =
    typeof stripe === "string" && stripe !== "" && !stripe.startsWith("sub_pending_");
  return (
    stripeOk ||
    dados["pagarme_order_id"] != null ||
    dados["valor_centavos"] != null
  );
}

function buildEventosPagamentoPorUser(
  pagosPix: Array<{ user_id: string; paid_at: string | null }>,
  assinaturasCartao: Array<{
    user_id: string;
    data_inicio: string | null;
    plano_tipo: string;
    payment_provider: string | null;
  }>,
  notifAssinatura: Array<{ created_at: string | null; tipo: string; dados: Record<string, unknown> | null }>,
  planosPagos: string[],
): Map<string, EventoPagamento[]> {
  const eventos = new Map<string, EventoPagamento[]>();
  const push = (userId: string, ev: EventoPagamento) => {
    const arr = eventos.get(userId);
    if (arr) arr.push(ev);
    else eventos.set(userId, [ev]);
  };

  for (const p of pagosPix) {
    if (!p.paid_at) continue;
    const ts = new Date(p.paid_at).getTime();
    if (Number.isNaN(ts)) continue;
    push(p.user_id, { ts, origem: "pix" });
  }

  for (const a of assinaturasCartao) {
    if (!a.data_inicio) continue;
    if ((a.payment_provider || "").toLowerCase() !== "pagarme") continue;
    if (!planosPagos.includes(a.plano_tipo)) continue;
    const ts = new Date(a.data_inicio).getTime();
    if (Number.isNaN(ts)) continue;
    push(a.user_id, { ts, origem: "cartao" });
  }

  for (const n of notifAssinatura) {
    if (!n.created_at) continue;
    if (n.tipo !== "nova_assinatura" && n.tipo !== "nova_assinatura_cartao") continue;
    const dados = n.dados ?? null;
    const userId = dados && typeof dados["user_id"] === "string" ? (dados["user_id"] as string) : null;
    if (!userId) continue;
    if (!notifTemEvidenciaCobranca(dados)) continue;
    const ts = new Date(n.created_at).getTime();
    if (Number.isNaN(ts)) continue;
    push(userId, { ts, origem: "gateway" });
  }

  for (const arr of eventos.values()) arr.sort((x, y) => x.ts - y.ts);
  return eventos;
}

function calcNovosAssinantesMes(
  eventos: Map<string, EventoPagamento[]>,
  mesInicio: Date,
  mesFimExclusivo: Date,
) {
  const ini = mesInicio.getTime();
  const fim = mesFimExclusivo.getTime();

  let novos = 0;
  let reativacoes = 0;
  let renovacoes = 0;
  let totalPagaram = 0;
  const novosIds: Array<{ user_id: string; via: "pix" | "cartao"; virou_assinante_em: string }> = [];

  for (const [userId, arr] of eventos) {
    const primeiro = arr[0].ts;
    const evNoMes = arr.find((e) => e.ts >= ini && e.ts < fim); // MIN dentro do mês (arr ordenado)
    if (!evNoMes) continue;
    totalPagaram++;

    if (primeiro >= ini && primeiro < fim) {
      novos++;
      // "via" = como pagou de fato (pix/cartao); evento "gateway" é só rastro de
      // cobrança, nunca a forma de pagamento exibida.
      const via: "pix" | "cartao" =
        (arr.find((e) => e.origem !== "gateway")?.origem as "pix" | "cartao") ?? "pix";
      novosIds.push({ user_id: userId, via, virou_assinante_em: new Date(primeiro).toISOString() });
      continue;
    }

    // MAX evento antes do início do mês (arr ordenado asc)
    let antes: number | null = null;
    for (const e of arr) {
      if (e.ts < ini) antes = e.ts;
      else break;
    }

    if (antes === null || evNoMes.ts - antes > GAP_NOVO_ASSINANTE_MS) reativacoes++;
    else renovacoes++;
  }

  return { novos, reativacoes, renovacoes, totalPagaram, novosIds };
}

// ─── Resumo de um mês escolhido (entrou x saiu) ──────────────────────
// Chamado com body { resumo_mes: "AAAA-MM" }. Não consulta a Pagar.me: só o
// banco. Mesma fonte de "novos assinantes" do KPI do mês atual.
// deno-lint-ignore no-explicit-any
async function resumoDoMes(supabaseAdmin: any, mes: string) {
  const agoraInstante = new Date();
  const { inicio, fimExcl } = limitesMesBrasilia(mes);
  const PLANOS = Object.keys(PRECOS_MES);

  const [bloqRes, assRes, pixRes, cartaoRes, notifRes] = await Promise.all([
    supabaseAdmin.from("assinaturas").select("user_id").eq("bloqueado_admin", true),
    supabaseAdmin
      .from("assinaturas")
      .select("user_id, plano_tipo, status, data_fim, cancelado_em")
      .in("plano_tipo", PLANOS),
    supabaseAdmin
      .from("pagamentos_pix")
      .select("user_id, paid_at, plano_tipo")
      .eq("status", "paid")
      .not("paid_at", "is", null),
    supabaseAdmin
      .from("assinaturas")
      .select("user_id, data_inicio, plano_tipo, payment_provider")
      .eq("payment_method", "credit_card")
      .in("plano_tipo", PLANOS),
    supabaseAdmin
      .from("admin_notifications")
      .select("created_at, tipo, dados")
      .in("tipo", ["nova_assinatura", "nova_assinatura_cartao"]),
  ]);
  for (const r of [bloqRes, assRes, pixRes, cartaoRes, notifRes]) {
    if (r.error) throw new Error(`DB resumo do mês: ${r.error.message}`);
  }

  const bloqueados = new Set<string>((bloqRes.data ?? []).map((a: { user_id: string }) => a.user_id));
  const assinaturas = (assRes.data ?? []) as AssinaturaResumo[];
  const pagosPix = (pixRes.data ?? []) as PagamentoPixResumo[];
  const assinaturasCartao = (cartaoRes.data ?? []) as Array<{
    user_id: string; data_inicio: string | null; plano_tipo: string; payment_provider: string | null;
  }>;

  // Entraram: mesma regra do KPI "Novos Assinantes do Mês"
  const eventos = buildEventosPagamentoPorUser(pagosPix, assinaturasCartao, notifRes.data ?? [], PLANOS);
  for (const userId of bloqueados) eventos.delete(userId);
  const novosCalc = calcNovosAssinantesMes(eventos, inicio, fimExcl);

  // Saíram
  const inicioCartaoPorUser = new Map<string, number>();
  for (const a of assinaturasCartao) {
    const t = a.data_inicio ? new Date(a.data_inicio).getTime() : NaN;
    if (!Number.isNaN(t)) inicioCartaoPorUser.set(a.user_id, t);
  }
  const saidas = calcSaidasMes({
    assinaturas, pagosPix, inicioCartaoPorUser, inicio, fimExcl, agora: agoraInstante, bloqueados,
  });
  const mesEmAndamento = agoraInstante < fimExcl;
  const pendentes = mesEmAndamento
    ? calcPendentesMes({ assinaturas, inicio, fimExcl, agora: agoraInstante, bloqueados })
    : null;

  // Novos cadastros (contas criadas no mês), paginando o Auth
  let novosCadastros = 0;
  const POR_PAGINA = 1000;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: POR_PAGINA });
    if (error) throw new Error(`Auth listUsers: ${error.message}`);
    const users = (data?.users ?? []) as Array<{ created_at?: string }>;
    for (const u of users) {
      const t = u.created_at ? new Date(u.created_at).getTime() : NaN;
      if (t >= inicio.getTime() && t < fimExcl.getTime()) novosCadastros++;
    }
    if (users.length < POR_PAGINA) break;
  }

  // Nomes para as listas
  const ids = Array.from(new Set([...novosCalc.novosIds.map((n) => n.user_id), ...saidas.map((s) => s.user_id)]));
  const perfis = new Map<string, { nome: string | null; email: string | null; celular: string | null }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabaseAdmin
      .from("profiles")
      .select("user_id, nome, email, celular")
      .in("user_id", ids.slice(i, i + 200));
    for (const p of (data ?? []) as Array<{ user_id: string; nome: string | null; email: string | null; celular: string | null }>) {
      perfis.set(p.user_id, { nome: p.nome, email: p.email, celular: p.celular });
    }
  }
  const perfil = (id: string) => perfis.get(id) ?? { nome: null, email: null, celular: null };

  const porMotivo = { pediu_cancelamento: 0, cartao_recusado: 0, venceu_sem_pagar: 0, voltou_depois: 0 };
  for (const s of saidas) porMotivo[s.motivo]++;

  return {
    mes,
    mes_em_andamento: mesEmAndamento,
    novos_cadastros: novosCadastros,
    novos_assinantes: novosCalc.novos,
    reativacoes: novosCalc.reativacoes,
    renovacoes: novosCalc.renovacoes,
    novos_assinantes_detalhes: novosCalc.novosIds
      .map((n) => ({ user_id: n.user_id, ...perfil(n.user_id), via: n.via, em: n.virou_assinante_em }))
      .sort((a, b) => new Date(a.em).getTime() - new Date(b.em).getTime()),
    sairam: saidas.length,
    sairam_por_motivo: porMotivo,
    sairam_detalhes: saidas.map((s) => ({
      ...s,
      ...perfil(s.user_id),
      plano_nome: PLANO_NOMES[s.plano_tipo] || s.plano_tipo,
    })),
    em_carencia: pendentes?.em_carencia ?? null,
    vencem_ate_fim_do_mes: pendentes?.vencem_ate_fim_do_mes ?? null,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Não autorizado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Token inválido" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: roleData } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .eq("role", "admin")
      .maybeSingle();

    if (!roleData) {
      return new Response(JSON.stringify({ error: "Acesso negado" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    log("Admin autenticado", { userId: userData.user.id });

    // ─── Diagnóstico de usuário por email ──────────────────────────────
    const url = new URL(req.url);
    const emailDiag = url.searchParams.get("email");
    if (emailDiag) {
      const { data: profDiag } = await supabaseAdmin
        .from("profiles")
        .select("user_id, nome, email, celular")
        .eq("email", emailDiag)
        .maybeSingle();

      const userId = profDiag?.user_id;
      const { data: assDiag } = userId
        ? await supabaseAdmin
            .from("assinaturas")
            .select("id, plano_tipo, status, payment_provider, payment_method, data_inicio, data_fim, data_proxima_cobranca, stripe_subscription_id, pagarme_subscription_id, ticto_order_id, bloqueado_admin, bloqueado_admin_motivo, trial_with_card, trial_canceled, trial_converted")
            .eq("user_id", userId)
            .order("data_inicio", { ascending: false })
        : { data: [] };

      return new Response(JSON.stringify({ profile: profDiag, assinaturas: assDiag }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── Resumo de um mês escolhido ────────────────────────────────────
    const corpo = req.method === "POST"
      ? await req.json().catch(() => null) as { resumo_mes?: unknown } | null
      : null;
    if (corpo && corpo.resumo_mes !== undefined) {
      if (!mesValido(corpo.resumo_mes)) {
        return new Response(JSON.stringify({ error: "Mês inválido (use AAAA-MM)" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const resumo = await resumoDoMes(supabaseAdmin, corpo.resumo_mes);
      return new Response(JSON.stringify(resumo), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // `agora` = relógio de parede de Brasília — usado para derivar mês/dia/ano
    // (result.mes, janelas de "mês atual", snapshots). O runtime das Edge
    // Functions é UTC, então `new Date().getMonth()` viraria de mês às 21h BRT.
    const agora = nowBrasilia();
    // `agoraInstante` = instante real (UTC) — para comparações "está no prazo
    // agora?" (data_fim > agora). Timezone-independente; NÃO trocar por nowBrasilia().
    const agoraInstante = new Date();

    // Pagar.me neste projeto é usado APENAS para cobranças PIX avulsas
    // (não há subscriptions na Pagar.me). Por isso o MRR/contagem do
    // provedor Pagar.me é derivado da tabela local `assinaturas` filtrando
    // por payment_provider = 'pagarme'.
    const PAGARME_KEY = Deno.env.get("PAGARME_SECRET_KEY") || "";

    // ─── 0. Contas bloqueadas pelo admin (fraude/abuso) ─────────────────
    // Excluídas de TODAS as métricas de assinantes abaixo (Assinantes Ativos
    // e Novos Assinantes do Mês) — bloqueado_admin=true não é desfeito quando
    // o admin só bloqueia (admin-block-user não mexe em `status`), então sem
    // esse filtro uma conta de fraude bloqueada mas com status='active'
    // continuaria contando como assinante de verdade. Ver incidente de
    // carding 2026-09-09.
    const { data: contasBloqueadasRaw } = await supabaseAdmin
      .from("assinaturas")
      .select("user_id")
      .eq("bloqueado_admin", true) as { data: Array<{ user_id: string }> | null };
    const usuariosBloqueados = new Set((contasBloqueadasRaw ?? []).map((a) => a.user_id));

    // ─── 1. Dados do banco (assinaturas pagas ativas) ───────────────────
    const { data: assinaturasAtivasRaw, error: assErr } = await supabaseAdmin
      .from("assinaturas")
      .select("user_id, plano_tipo, status, data_fim, data_proxima_cobranca, payment_method, payment_provider, pagarme_subscription_id, stripe_subscription_id")
      .eq("status", "active")
      .in("plano_tipo", Object.keys(PRECOS_MES));

    if (assErr) throw new Error(`DB assinaturas: ${assErr.message}`);
    const assinaturasAtivas = (assinaturasAtivasRaw ?? []).filter((a) => !usuariosBloqueados.has(a.user_id));

    // ─── 1b. Histórico de crescimento (cadastros + pagantes) ────────────
    // Restrito a Pagar.me: é o único provedor com pagamento recorrente/renovação
    // verificável hoje — Stripe/Ticto são residuais sem cobrança real.
    const { data: todasAssinaturasRaw } = await supabaseAdmin
      .from("assinaturas")
      .select("user_id, data_inicio, data_fim, cancelado_em, status, payment_provider")
      .in("plano_tipo", Object.keys(PRECOS_MES))
      .in("status", ["active", "past_due"]) as { data: Array<{ user_id: string; data_inicio: string | null; data_fim: string | null; cancelado_em: string | null; status: string; payment_provider: string | null }> };
    const todasAssinaturas = (todasAssinaturasRaw ?? []).filter(
      (a) => (a.payment_provider || "").toLowerCase() === "pagarme"
    );

    // Usar auth.users para contar cadastros reais (profiles pode não ser criado por falha de trigger)
    const { data: todosProfiles } = await supabaseAdmin.auth.admin.listUsers({ perPage: 10000 });
    const todosUsers = (todosProfiles?.users ?? []).map((u) => ({ user_id: u.id, created_at: u.created_at }));

    // ─── Fonte única de "virou assinante pagante" ──────────────────────
    // PIX: livro-razão real (1ª compra + renovações). Cartão: data_inicio da
    // assinatura (não é sobrescrito nas renovações de cartão).
    const PLANOS_PAGOS_KEYS = Object.keys(PRECOS_MES);

    const { data: pagosPixRaw } = await supabaseAdmin
      .from("pagamentos_pix")
      .select("user_id, paid_at")
      .eq("status", "paid")
      .not("paid_at", "is", null) as { data: Array<{ user_id: string; paid_at: string | null }> | null };

    const { data: assinaturasCartaoRaw } = await supabaseAdmin
      .from("assinaturas")
      .select("user_id, data_inicio, plano_tipo, payment_provider")
      .eq("payment_method", "credit_card")
      .in("plano_tipo", PLANOS_PAGOS_KEYS) as {
        data: Array<{ user_id: string; data_inicio: string | null; plano_tipo: string; payment_provider: string | null }> | null;
      };

    // 3ª fonte de evento: notificações de assinatura COM evidência de cobrança
    // real (Stripe/Ticto pré-migração, ou PIX antigo sem linha em pagamentos_pix).
    const { data: notifAssinaturaRaw } = await supabaseAdmin
      .from("admin_notifications")
      .select("created_at, tipo, dados")
      .in("tipo", ["nova_assinatura", "nova_assinatura_cartao"]) as {
        data: Array<{ created_at: string | null; tipo: string; dados: Record<string, unknown> | null }> | null;
      };

    // Rastro de gateway externo na linha atual — usado só para o badge cosmético
    // "trocou de gateway" no drill-down. NÃO afeta contagem.
    const { data: gatewayIdsRaw } = await supabaseAdmin
      .from("assinaturas")
      .select("user_id, stripe_subscription_id, ticto_order_id") as {
        data: Array<{ user_id: string; stripe_subscription_id: string | null; ticto_order_id: string | null }> | null;
      };
    const usersComGatewayId = new Set(
      (gatewayIdsRaw ?? [])
        .filter((a) => a.stripe_subscription_id != null || a.ticto_order_id != null)
        .map((a) => a.user_id),
    );

    const eventosPagamentoPorUserBruto = buildEventosPagamentoPorUser(
      pagosPixRaw ?? [],
      assinaturasCartaoRaw ?? [],
      notifAssinaturaRaw ?? [],
      PLANOS_PAGOS_KEYS,
    );
    // Mesmo filtro de contas bloqueadas do bloco 0 — sem isso, o pagamento de
    // uma conta de fraude (bloqueada depois, mas com evento de cobrança no
    // mês) continuaria contando em "Novos Assinantes do Mês".
    for (const userId of usuariosBloqueados) eventosPagamentoPorUserBruto.delete(userId);
    const eventosPagamentoPorUser = eventosPagamentoPorUserBruto;
    const primeiroPagamentoPorUser = new Map<string, number>();
    for (const [userId, arr] of eventosPagamentoPorUser) {
      primeiroPagamentoPorUser.set(userId, arr[0].ts);
    }

    // Total atual real: pagarme, status active E dentro do prazo (data_fim no futuro ou nula)
    const totalPagantesAgora = (assinaturasAtivas ?? []).filter((a) =>
      (a.payment_provider || "").toLowerCase() === "pagarme" &&
      (!a.data_fim || new Date(a.data_fim) > agoraInstante)
    ).length;

    const mesAtualStr = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
    const snapshots = buildSnapshots(todasAssinaturas ?? [], todosUsers, agora, 12, primeiroPagamentoPorUser);

    // ─── KPI "Novos Assinantes do Mês" (mês corrente) ──────────────────
    const mesInicioNovos = new Date(agora.getFullYear(), agora.getMonth(), 1);
    const mesFimNovosExcl = new Date(agora.getFullYear(), agora.getMonth() + 1, 1);
    const novosAssinantesCalc = calcNovosAssinantesMes(eventosPagamentoPorUser, mesInicioNovos, mesFimNovosExcl);

    const { data: novosAssinantesProfiles } = novosAssinantesCalc.novosIds.length
      ? await supabaseAdmin
          .from("profiles")
          .select("user_id, nome, email, celular")
          .in("user_id", novosAssinantesCalc.novosIds.map((n) => n.user_id))
      : { data: [] as Array<{ user_id: string; nome: string | null; email: string | null; celular: string | null }> };

    const novos_assinantes_detalhes = novosAssinantesCalc.novosIds
      .map((n) => {
        const prof = (novosAssinantesProfiles ?? []).find((p) => p.user_id === n.user_id) as
          | { nome: string | null; email: string | null; celular: string | null }
          | undefined;
        return {
          user_id: n.user_id,
          nome: prof?.nome ?? null,
          email: prof?.email ?? null,
          celular: prof?.celular ?? null,
          via: n.via,
          virou_assinante_em: n.virou_assinante_em,
          // Badge cosmético: linha tem rastro de gateway externo mas não achamos
          // cobrança datável pra tirar do "novos". Trate com desconfiança.
          trocou_gateway: usersComGatewayId.has(n.user_id),
        };
      })
      .sort((a, b) => new Date(a.virou_assinante_em).getTime() - new Date(b.virou_assinante_em).getTime());
    const ultimoSnap = snapshots[snapshots.length - 1];

    const mediaNovoCadastros = calcMediaNovos(snapshots, "novos_cadastros", mesAtualStr);
    const mediaNovosPagantes = calcMediaNovos(snapshots, "novos_pagantes", mesAtualStr);

    const crescimento_absoluto = calcCrescimentoAbsoluto(snapshots, agora);

    const historico_crescimento = {
      snapshots,
      cadastros: {
        total_atual: ultimoSnap?.cadastros_acumulados ?? 0,
        media_novos_por_mes: mediaNovoCadastros,
        crescimento_ultimo_mes_pct: ultimoSnap?.crescimento_cadastros_pct ?? null,
        projecoes: calcProj(ultimoSnap?.cadastros_acumulados ?? 0, mediaNovoCadastros),
      },
      pagantes: {
        total_atual: totalPagantesAgora,
        media_novos_por_mes: mediaNovosPagantes,
        crescimento_ultimo_mes_pct: ultimoSnap?.crescimento_pagantes_pct ?? null,
        projecoes: calcProj(totalPagantesAgora, mediaNovosPagantes),
      },
      crescimento_absoluto,
    };

    const assinaturas = assinaturasAtivas || [];

    // Buscar assinaturas EXPIRADAS (status != active mas com plano pago em algum momento)
    const { data: assinaturasExpiradas, error: expErr } = await supabaseAdmin
      .from("assinaturas")
      .select("user_id, plano_tipo, status, data_fim, data_proxima_cobranca, payment_provider, updated_at")
      .neq("status", "active")
      .in("plano_tipo", Object.keys(PRECOS_MES));

    if (expErr) log("⚠️ Erro buscando expiradas", { err: expErr.message });
    const expiradas = assinaturasExpiradas || [];

    // Único provedor com pagamento ativo hoje é Pagar.me — Stripe/Ticto/multi_empresa
    // são residuais sem cobrança recorrente verificável e não contam como "assinante
    // ativo" (pagou nos últimos 30/365 dias), mesmo que ainda tenham acesso liberado.
    const isPagarme = (a: any) => (a.payment_provider || "").toLowerCase() === "pagarme";
    const dentroDoPrazo = (a: any) => !a.data_fim || new Date(a.data_fim).getTime() > agoraInstante.getTime();

    const vigentes = assinaturas.filter((a) => isPagarme(a) && dentroDoPrazo(a));
    const inadimplentes = assinaturas.filter((a) => isPagarme(a) && !dentroDoPrazo(a));
    const dbTotal = vigentes.length;
    const dbInadimplentes = inadimplentes.length;

    const vigentesParaMRR = vigentes;

    // MRR banco e detalhamento por plano (somente Pagar.me, dentro do prazo pago).
    // Planos anuais já são mensalizados via PRECOS_MES.
    const planBreakdown: Record<string, { count: number; mrr: number; nome: string }> = {};
    let mrrBanco = 0;
    for (const a of vigentesParaMRR) {
      const p = a.plano_tipo as string;
      const valor = PRECOS_MES[p] || 0;
      if (!planBreakdown[p]) {
        planBreakdown[p] = { count: 0, mrr: 0, nome: PLANO_NOMES[p] || p };
      }
      planBreakdown[p].count += 1;
      planBreakdown[p].mrr += valor;
      mrrBanco += valor;
    }

    // Detalhes dos inadimplentes para listagem
    const inadimplentesDetalhes = inadimplentes.map((a) => ({
      user_id: a.user_id,
      plano_tipo: a.plano_tipo,
      plano_nome: PLANO_NOMES[a.plano_tipo as string] || a.plano_tipo,
      data_vencimento: a.data_proxima_cobranca || a.data_fim,
      payment_provider: a.payment_provider,
      valor_mensal: PRECOS_MES[a.plano_tipo as string] || 0,
    }));

    // Detalhes dos assinantes vigentes
    const assinantesDetalhes = vigentes.map((a) => ({
      user_id: a.user_id,
      plano_tipo: a.plano_tipo,
      plano_nome: PLANO_NOMES[a.plano_tipo as string] || a.plano_tipo,
      proxima_cobranca: a.data_proxima_cobranca || a.data_fim,
      payment_provider: a.payment_provider,
      payment_method: a.payment_method,
      valor_mensal: PRECOS_MES[a.plano_tipo as string] || 0,
    }));

    // Buscar profiles dos user_ids para enriquecer renovações
    const userIds = [
      ...new Set([
        ...assinaturas.map((a) => a.user_id),
        ...expiradas.map((a: any) => a.user_id),
      ]),
    ];
    const { data: profiles } = await supabaseAdmin
      .from("profiles")
      .select("user_id, nome, email")
      .in("user_id", userIds.length > 0 ? userIds : ["00000000-0000-0000-0000-000000000000"]);
    const profileMap = new Map((profiles || []).map((p: any) => [p.user_id, p]));

    // Enriquecer inadimplentes com nome/email
    for (const inad of inadimplentesDetalhes) {
      const prof = profileMap.get(inad.user_id) as any;
      (inad as any).nome = prof?.nome || null;
      (inad as any).email = prof?.email || null;
    }

    // Enriquecer assinantes vigentes com nome/email
    for (const ass of assinantesDetalhes) {
      const prof = profileMap.get(ass.user_id) as any;
      (ass as any).nome = prof?.nome || null;
      (ass as any).email = prof?.email || null;
    }

    // Ordenar assinantes por nome
    assinantesDetalhes.sort((a: any, b: any) =>
      (a.nome || a.email || "").localeCompare(b.nome || b.email || "")
    );

    // Detalhes dos expirados (status canceled, past_due, etc)
    const expiradosDetalhes = expiradas.map((a: any) => {
      const prof = profileMap.get(a.user_id) as any;
      return {
        user_id: a.user_id,
        plano_tipo: a.plano_tipo,
        plano_nome: PLANO_NOMES[a.plano_tipo as string] || a.plano_tipo,
        status: a.status,
        data_expiracao: a.data_fim || a.data_proxima_cobranca || a.updated_at,
        payment_provider: a.payment_provider,
        nome: prof?.nome || null,
        email: prof?.email || null,
      };
    });
    expiradosDetalhes.sort((a, b) =>
      new Date(b.data_expiracao || 0).getTime() - new Date(a.data_expiracao || 0).getTime()
    );

    // ─── 2. Dados Pagar.me (derivados do banco local) ───────────────────
    // O provedor Pagar.me só processa PIX avulso para este sistema. Como a
    // API de subscriptions sempre retornará vazia, calculamos os totais
    // a partir das assinaturas vigentes com payment_provider = 'pagarme'.
    const pagarmeError: string | null = null;
    const pagarmeStatusBreakdown: Record<string, number> = {};
    const pagarmeRawDebug: any = { source: "local_db", note: "Pagar.me usado apenas para PIX avulso" };

    const assinaturasPagarmeVigentes = vigentes.filter(
      (a: any) => (a.payment_provider || "").toLowerCase() === "pagarme",
    );
    const pagarmeTotal = assinaturasPagarmeVigentes.length;

    let mrrPagarmeBruto = 0;
    let mrrPagarmeLiquido = 0;
    for (const a of assinaturasPagarmeVigentes) {
      const valor = PRECOS_MES[(a as any).plano_tipo as string] || 0;
      mrrPagarmeBruto += valor;
      mrrPagarmeLiquido += liquidoPix(valor);
    }

    const mesInicio = new Date(agora.getFullYear(), agora.getMonth(), 1);
    const mesFim = new Date(agora.getFullYear(), agora.getMonth() + 1, 0, 23, 59, 59);

    // ─── Valor real recebido na Pagar.me este mês (via API, bate com o extrato) ──
    let recebidoRealMes = 0;
    let recebidoRealMesCount = 0;
    let recebidoRealError: string | null = null;
    const recebidoRealDetalhes: any[] = [];
    if (PAGARME_KEY) {
      try {
        const operacoesPagas = await pagarmeOperacoesRecebidasNoPeriodo(PAGARME_KEY, mesInicio, mesFim);
        for (const o of operacoesPagas) {
          const valor = (o.amount || 0) / 100;
          recebidoRealMes += valor;
          recebidoRealMesCount += 1;
          recebidoRealDetalhes.push({
            operation_id: o.id,
            valor,
            taxa: (o.fee || 0) / 100,
            created_at: o.created_at,
            payment_date: o.movement_object?.payment_date || null,
          });
        }
        recebidoRealDetalhes.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        log("Operações recebidas Pagar.me", { count: operacoesPagas.length, total: recebidoRealMes });
      } catch (e) {
        recebidoRealError = e instanceof Error ? e.message : String(e);
        log("Erro ao buscar operações recebidas Pagar.me", { error: recebidoRealError });
      }
    } else {
      recebidoRealError = "PAGARME_SECRET_KEY não configurada";
    }

    const recebimentosCartaoMes: any[] = [];
    const renovacoesPendentesMes: any[] = [];

    // Adicionar renovações Pix/manuais do banco que não estão na Pagar.me ativa
    // (assinaturas Pix que esperam renovação manual no mês)
    for (const a of assinaturas) {
      const ref = a.data_proxima_cobranca || a.data_fim;
      if (!ref) continue;
      const dt = new Date(ref);
      if (dt < mesInicio || dt > mesFim) continue;

      const pm = (a.payment_method || "").toLowerCase();
      const isPix = pm === "pix" || (!a.pagarme_subscription_id && !a.stripe_subscription_id);
      if (!isPix) continue; // cartão já vem da Pagar.me

      const profile = profileMap.get(a.user_id);
      const valor = PRECOS_MES[a.plano_tipo as string] || 0;
      renovacoesPendentesMes.push({
        subscription_id: null,
        customer_name: (profile as any)?.nome || null,
        customer_email: (profile as any)?.email || null,
        plan_name: PLANO_NOMES[a.plano_tipo as string] || a.plano_tipo,
        amount: valor,
        amount_liquido: liquidoPix(valor),
        next_billing_at: ref,
        payment_method: "pix",
        expected_payout_at: ref,
      });
    }

    // Ordenar por data
    renovacoesPendentesMes.sort((a, b) =>
      new Date(a.next_billing_at).getTime() - new Date(b.next_billing_at).getTime()
    );
    recebimentosCartaoMes.sort((a, b) =>
      new Date(a.next_billing_at).getTime() - new Date(b.next_billing_at).getTime()
    );

    const totalReceberMesBruto = recebimentosCartaoMes.reduce((s, r) => s + r.amount, 0);
    const totalReceberMesLiquido = recebimentosCartaoMes.reduce((s, r) => s + r.amount_liquido, 0);

    // ─── Recorrência do mês: entrou vs. falta entrar ───────────────────
    // "Entrou" = assinante vigente em dia cujo data_fim está além do mês atual
    //   (período já foi pago, o próximo vence mês que vem ou mais)
    // "Falta entrar" = assinante vigente em dia cujo data_fim cai dentro do
    //   mês atual (renovação ainda pendente este mês) ou sem data_fim
    let recorrenciaEntrouMes = 0;
    let recorrenciaFaltaMes = 0;
    let recorrenciaFaltaUltimaData: string | null = null;
    const recorrenciaFaltaDetalhes: any[] = [];
    for (const a of vigentes) {
      const valor = PRECOS_MES[a.plano_tipo as string] || 0;
      if (!valor) continue;
      const ref = a.data_proxima_cobranca || a.data_fim;
      if (!ref) {
        // Sem data de referência: considera já pago
        recorrenciaEntrouMes += valor;
        continue;
      }
      const dtRef = new Date(ref);
      if (dtRef > mesFim) {
        // Próxima cobrança/expiração está além do mês: já pagou este ciclo
        recorrenciaEntrouMes += valor;
      } else {
        // Próxima cobrança/expiração cai neste mês ou está vencendo: ainda falta
        recorrenciaFaltaMes += valor;
        if (!recorrenciaFaltaUltimaData || dtRef > new Date(recorrenciaFaltaUltimaData)) {
          recorrenciaFaltaUltimaData = ref;
        }
        const prof = profileMap.get(a.user_id) as any;
        recorrenciaFaltaDetalhes.push({
          user_id: a.user_id,
          nome: prof?.nome || null,
          email: prof?.email || null,
          plano_tipo: a.plano_tipo,
          plano_nome: PLANO_NOMES[a.plano_tipo as string] || a.plano_tipo,
          data_vencimento: ref,
          payment_provider: a.payment_provider,
          valor_mensal: valor,
        });
      }
    }
    recorrenciaFaltaDetalhes.sort((a, b) =>
      new Date(a.data_vencimento).getTime() - new Date(b.data_vencimento).getTime()
    );

    const result = {
      // KPIs principais
      assinantes_db: dbTotal,
      assinantes_inadimplentes: dbInadimplentes,
      inadimplentes_detalhes: inadimplentesDetalhes,
      assinantes_detalhes: assinantesDetalhes,
      expirados_detalhes: expiradosDetalhes,
      total_expirados: expiradosDetalhes.length,
      assinantes_pagarme: pagarmeTotal,
      mrr_db: mrrBanco,
      mrr_pagarme_bruto: mrrPagarmeBruto,
      mrr_pagarme_liquido: mrrPagarmeLiquido,
      // Distribuição
      plan_breakdown: planBreakdown,
      // Recebimentos do mês (cartão)
      mes: `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`,
      recebimentos_cartao_mes: recebimentosCartaoMes,
      total_receber_mes_bruto: totalReceberMesBruto,
      total_receber_mes_liquido: totalReceberMesLiquido,
      // Renovações pendentes
      renovacoes_pendentes_mes: renovacoesPendentesMes,
      // Taxas usadas
      taxas: {
        cartao_percentual: TAXA_CARTAO_PERCENTUAL,
        cartao_fixa: TAXA_CARTAO_FIXA,
        pix_percentual: TAXA_PIX_PERCENTUAL,
        pix_fixa: TAXA_PIX_FIXA,
      },
      pagarme_error: pagarmeError,
      pagarme_status_breakdown: pagarmeStatusBreakdown,
      pagarme_debug: pagarmeRawDebug,
      historico_crescimento,
      // Novos Assinantes do Mês (mês corrente) — clientes que viraram pagantes
      // de fato, separando novo de reativação e de renovação.
      novos_assinantes_mes: novosAssinantesCalc.novos,
      reativacoes_mes: novosAssinantesCalc.reativacoes,
      renovacoes_mes: novosAssinantesCalc.renovacoes,
      novos_assinantes_total_pagaram_mes: novosAssinantesCalc.totalPagaram,
      novos_assinantes_detalhes,
      recorrencia_entrou_mes: recorrenciaEntrouMes,
      recorrencia_falta_mes: recorrenciaFaltaMes,
      recorrencia_falta_ate: recorrenciaFaltaUltimaData,
      recorrencia_falta_detalhes: recorrenciaFaltaDetalhes,
      recebido_real_mes: recebidoRealMes,
      recebido_real_mes_count: recebidoRealMesCount,
      recebido_real_mes_detalhes: recebidoRealDetalhes,
      recebido_real_error: recebidoRealError,
      last_update: agoraInstante.toISOString(),
    };

    log("✅ Resultado", {
      db: dbTotal,
      pagarme: pagarmeTotal,
      mrr_db: mrrBanco.toFixed(2),
      mrr_pagarme: mrrPagarmeBruto.toFixed(2),
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    log("ERRO", { message: msg });
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});