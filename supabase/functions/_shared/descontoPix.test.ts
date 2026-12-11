// deno test supabase/functions/_shared/descontoPix.test.ts
// Pedido PIX logado com desconto de indicação, sem rede: banco, RPC e
// Pagar.me são dependências falsas que registram cada chamada.
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  calculoAntigo,
  type CupomBanco,
  type DepsPedidoPix,
  type ErroBanco,
  erroDasColunasNovas,
  MENSAGEM_PIX_SEM_REGISTRO,
  processarPedidoPix,
  type RespostaPagarme,
  type RespostaRpc,
} from "./descontoPix.ts";
import { calcularCpfHmac } from "./cpfHmac.ts";
import type { PlanoTipoPago } from "./planos-config.ts";

const CPF = "52998224725"; // exemplo público, não é de cliente
const CHAVE = "chave-de-teste-chave-de-teste-chave-de-teste-";
const AGORA = Date.parse("2026-12-11T12:00:00Z");
const COLUNAS_NOVAS = ["valor_original_centavos", "desconto_origem", "desconto_indicacao_percent", "desconto_indicacao_centavos"];

const PAGARME_OK: RespostaPagarme = {
  ok: true,
  status: 200,
  data: {
    id: "or_1",
    status: "pending",
    charges: [{ id: "ch_1", status: "pending", last_transaction: { id: "tran_1", status: "waiting_payment", qr_code: "00020101PIX", qr_code_url: "https://qr" } }],
  },
};

interface Cenario {
  chave?: string | null;
  faixa?: unknown;
  rpc?: (nome: string, args: Record<string, unknown>) => Promise<RespostaRpc>;
  assinatura?: { plano_tipo: string; data_inicio: string; data_fim: string } | null;
  cupom?: CupomBanco | null;
  pagarme?: RespostaPagarme;
  insert?: (tentativa: number, linha: Record<string, unknown>) => ErroBanco;
  cancelOk?: boolean;
}

function cenario(o: Cenario = {}) {
  const c = {
    rpc: [] as { nome: string; args: Record<string, unknown> }[],
    pagarme: [] as Record<string, unknown>[],
    inserts: [] as Record<string, unknown>[],
    cancel: [] as string[],
    avisos: [] as Record<string, unknown>[],
    logs: [] as string[],
  };
  const deps: DepsPedidoPix = {
    log: (p, d) => { c.logs.push(`${p} ${d === undefined ? "" : JSON.stringify(d)}`); },
    lerChave: () => (o.chave === undefined ? CHAVE : o.chave),
    rpc: (nome, args) => {
      c.rpc.push({ nome, args });
      if (o.rpc) return o.rpc(nome, args);
      if (nome === "indicacao_desconto_percentual") return Promise.resolve({ data: o.faixa ?? 0, error: null });
      return Promise.resolve({ data: null, error: null });
    },
    buscarAssinaturaAtual: () => Promise.resolve(o.assinatura ?? null),
    buscarCupom: () => Promise.resolve(o.cupom ?? null),
    criarPedidoPagarme: (p) => { c.pagarme.push(p); return Promise.resolve(o.pagarme ?? PAGARME_OK); },
    cancelarCobrancaPagarme: (id) => { c.cancel.push(id); return Promise.resolve(o.cancelOk ?? true); },
    inserirPagamento: (l) => {
      c.inserts.push(l);
      return Promise.resolve({ error: o.insert ? o.insert(c.inserts.length, l) : null });
    },
    avisarAdmin: (a) => { c.avisos.push(a); return Promise.resolve(true); },
    agora: () => AGORA,
    timeoutRpcMs: 30,
  };
  return { c, deps };
}

const pedido = (
  deps: DepsPedidoPix,
  extra: { plano?: PlanoTipoPago; simular?: boolean; couponId?: string | null; cpf?: string | null } = {},
) =>
  processarPedidoPix({
    userId: "u1",
    userEmail: "dono@loja.com",
    plano: extra.plano ?? "basico_mensal",
    cpfDigits: extra.cpf === undefined ? (extra.simular ? null : CPF) : extra.cpf,
    couponId: extra.couponId === undefined ? null : extra.couponId,
    simular: extra.simular ?? false,
    cliente: { nome: "Loja", telefone: "11988887777" },
  }, deps);

// deno-lint-ignore no-explicit-any
const item = (c: { pagarme: Record<string, unknown>[] }) => (c.pagarme[0].items as any[])[0].amount;
// deno-lint-ignore no-explicit-any
const meta = (c: { pagarme: Record<string, unknown>[] }) => c.pagarme[0].metadata as any;
const semNovas = (l: Record<string, unknown>) => COLUNAS_NOVAS.every((k) => !(k in l));

// ── faixas ────────────────────────────────────────────────────────────
for (const [faixa, final, desconto] of [[0, 1990, 0], [10, 1791, 199], [15, 1692, 298], [20, 1592, 398]]) {
  Deno.test(`faixa ${faixa}%: PIX de ${final}, gravado e devolvido com o desconto`, async () => {
    const { c, deps } = cenario({ faixa });
    const r = await pedido(deps);
    const origem = faixa ? "indicacao" : "nenhum";
    assertEquals(item(c), final);
    assertEquals(meta(c).desconto_origem, origem);
    assertEquals(meta(c).desconto_indicacao_percent, String(faixa));
    assertEquals(meta(c).user_id, "u1");
    assertEquals(meta(c).plano_tipo, "basico_mensal");
    assertEquals(c.inserts.length, 1);
    assertEquals(c.inserts[0].valor_centavos, final);
    assertEquals(c.inserts[0].valor_original_centavos, 1990);
    assertEquals(c.inserts[0].desconto_origem, origem);
    assertEquals(c.inserts[0].desconto_indicacao_percent, faixa);
    assertEquals(c.inserts[0].desconto_indicacao_centavos, desconto);
    assertEquals((r.plan as Record<string, unknown>).amount_cents, final);
    assertEquals(r.desconto, { origem, percentual: faixa, centavos: desconto, valor_base_centavos: 1990 });
  });
}

Deno.test("resposta mantém todos os campos de antes", async () => {
  const { deps } = cenario({ faixa: 10 });
  const r = await pedido(deps);
  assertEquals(Object.keys(r).sort(), ["desconto", "expires_at", "order_id", "pix_copy_paste", "plan", "qr_code", "qr_code_url", "status"]);
  assertEquals(r.order_id, "or_1");
  assertEquals(r.qr_code, "00020101PIX");
  assertEquals(r.pix_copy_paste, "00020101PIX");
  assertEquals(r.qr_code_url, "https://qr");
  assertEquals(r.expires_at, new Date(AGORA + 3600_000).toISOString());
  assertEquals(r.plan, { code: "basico_mensal", name: "Básico Mensal", amount_cents: 1791 });
});

// ── ordem e argumentos das RPCs ─────────────────────────────────────────
Deno.test("registra o HMAC do CPF ANTES de pedir a faixa (service_role, origem pix, sem pedido)", async () => {
  const { c, deps } = cenario({ faixa: 20 });
  await pedido(deps);
  assertEquals(c.rpc.map((x) => x.nome), ["indicacao_registrar_cpf", "indicacao_desconto_percentual"]);
  assertEquals(c.rpc[0].args, {
    p_user_id: "u1", p_cpf_hmac: await calcularCpfHmac(CPF, CHAVE), p_origem: "pix", p_pagarme_order_id: null,
  });
  assertEquals(c.rpc[1].args, { p_user_id: "u1" });
});

// ── regra de ouro: falha da indicação não impede a venda ─────────────────────
for (const chave of [null, "", "x".repeat(31)]) {
  Deno.test(`chave ausente/curta (${JSON.stringify(chave)?.length ?? 0} car.): PIX sai sem desconto e sem chamar RPC`, async () => {
    const { c, deps } = cenario({ chave, faixa: 20 });
    const r = await pedido(deps);
    assertEquals(c.rpc.length, 0);
    assertEquals(item(c), 1990);
    assertEquals(r.desconto, { origem: "nenhum", percentual: 0, centavos: 0, valor_base_centavos: 1990 });
    assertEquals(c.logs.some((l) => l.includes("sem_chave")), true);
  });
}

const falhasRpc: [string, Cenario["rpc"]][] = [
  ["registrar_cpf com erro", (n) => Promise.resolve(n === "indicacao_registrar_cpf" ? { data: null, error: { code: "23514", message: "violates check" } } : { data: 20, error: null })],
  ["registrar_cpf lança", (n) => n === "indicacao_registrar_cpf" ? Promise.reject(new Error("rede caiu")) : Promise.resolve({ data: 20, error: null })],
  ["registrar_cpf não responde (timeout)", (n) => n === "indicacao_registrar_cpf" ? new Promise(() => {}) : Promise.resolve({ data: 20, error: null })],
  ["faixa com erro", (n) => Promise.resolve(n === "indicacao_desconto_percentual" ? { data: null, error: { code: "42883", message: "function does not exist" } } : { data: null, error: null })],
  ["faixa lança", (n) => n === "indicacao_desconto_percentual" ? Promise.reject(new Error("boom")) : Promise.resolve({ data: null, error: null })],
  ["faixa não responde (timeout)", (n) => n === "indicacao_desconto_percentual" ? new Promise(() => {}) : Promise.resolve({ data: null, error: null })],
  ["faixa em texto", (n) => Promise.resolve({ data: n === "indicacao_desconto_percentual" ? "20" : null, error: null })],
  ["faixa NaN", (n) => Promise.resolve({ data: n === "indicacao_desconto_percentual" ? Number.NaN : null, error: null })],
];
for (const [nome, rpc] of falhasRpc) {
  Deno.test(`RPC: ${nome} → PIX sai pelo preço cheio, venda segue (sem esperar além do timeout)`, async () => {
    const { c, deps } = cenario({ rpc });
    const inicio = performance.now();
    const r = await pedido(deps);
    const ms = performance.now() - inicio;
    assertEquals(ms < 1000, true, `demorou ${Math.round(ms)} ms (timeout de teste = 30 ms)`);
    assertEquals(item(c), 1990);
    assertEquals(c.inserts.length, 1);
    assertEquals((r.desconto as Record<string, unknown>).centavos, 0);
  });
}

Deno.test("RPC com erro: cupom continua valendo", async () => {
  const { c, deps } = cenario({
    rpc: () => Promise.resolve({ data: null, error: { message: "x" } }),
    cupom: { tipo: "percent", valor: 10 },
  });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 1791);
  assertEquals(meta(c).coupon_id, "cup1");
  assertEquals(meta(c).desconto_origem, "cupom");
});

Deno.test("log nunca leva CPF nem HMAC (nem no details do erro do banco)", async () => {
  const hmac = await calcularCpfHmac(CPF, CHAVE);
  const cenarios: Cenario[] = [
    { faixa: 20 },
    { rpc: () => Promise.resolve({ data: null, error: { code: "23514", message: "violates check", details: `Failing row contains (u1, ${hmac}, pix)` } as ErroBanco }) },
    { rpc: () => Promise.reject(new Error("timeout")) },
    { chave: null },
    { insert: () => ({ code: "42703", message: "column \"desconto_origem\" does not exist" }) },
  ];
  for (const o of cenarios) {
    const { c, deps } = cenario(o);
    await pedido(deps).catch(() => {}); // o último cenário termina em erro (insert sempre falha)
    const tudo = c.logs.join("\n");
    assertEquals(tudo.includes(CPF), false, tudo);
    assertEquals(tudo.includes(hmac), false, tudo);
  }
});

Deno.test("CPF inválido para o HMAC (não deveria chegar aqui) → sem desconto, venda segue", async () => {
  const { c, deps } = cenario({ faixa: 20 });
  await pedido(deps, { cpf: "123" });
  assertEquals(c.rpc.length, 0);
  assertEquals(item(c), 1990);
});

// ── plano não mensal ───────────────────────────────────────────────────────
Deno.test("plano anual: sem desconto de indicação mesmo com faixa 20", async () => {
  const { c, deps } = cenario({ faixa: 20 });
  const r = await pedido(deps, { plano: "profissional_anual" });
  assertEquals(item(c), 89880);
  assertEquals(c.inserts[0].desconto_indicacao_percent, 0);
  assertEquals(r.desconto, { origem: "nenhum", percentual: 0, centavos: 0, valor_base_centavos: 89880 });
});

// ── cupom × indicação ────────────────────────────────────────────────────────
Deno.test("cupom maior: vale o cupom, faixa registrada", async () => {
  const { c, deps } = cenario({ faixa: 20, cupom: { tipo: "percent", valor: 30 } });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 1393);
  assertEquals([c.inserts[0].desconto_origem, c.inserts[0].desconto_indicacao_percent, c.inserts[0].desconto_indicacao_centavos], ["cupom", 20, 0]);
});

Deno.test("indicação maior: vale a indicação (não soma)", async () => {
  const { c, deps } = cenario({ faixa: 20, cupom: { tipo: "flat", valor: 300 } });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 1592);
  assertEquals(c.inserts[0].desconto_origem, "indicacao");
});

Deno.test("empate: vale o cupom", async () => {
  const { c, deps } = cenario({ faixa: 10, cupom: { tipo: "percent", valor: 10 } });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 1791);
  assertEquals(c.inserts[0].desconto_origem, "cupom");
});

Deno.test("cupom percentual decimal: aceito com o arredondamento de sempre", async () => {
  const { c, deps } = cenario({ faixa: 0, cupom: { tipo: "percent", valor: 12.5 } });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 1741);
  assertEquals(c.inserts[0].desconto_origem, "cupom");
});

Deno.test("cupom de tipo diferente de 'percent' vira valor fixo", async () => {
  const { c, deps } = cenario({ faixa: 0, cupom: { tipo: "flat", valor: 500 } });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 1490);
  const { c: c2, deps: d2 } = cenario({ faixa: 0, cupom: { tipo: "fixo", valor: 500 } });
  await pedido(d2, { couponId: "cup1" });
  assertEquals(item(c2), 1490);
});

Deno.test("cupom esquisito no banco (valor negativo/null): cálculo antigo, venda segue, colunas novas NULL", async () => {
  const { c, deps } = cenario({ faixa: 20, cupom: { tipo: "flat", valor: -50 } });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 1990); // o código antigo cobraria 2040 (1990 − (−50)); agora ignora
  assertEquals(semNovas(c.inserts[0]), true);
  const { c: c2, deps: d2 } = cenario({ faixa: 20, cupom: { tipo: "percent", valor: null } });
  await pedido(d2, { couponId: "cup1" });
  assertEquals(item(c2), 1990);
});

Deno.test("calculoAntigo = fórmula do create-pix-order antes da fase 2", () => {
  for (const [base, cupom, esperado] of [
    [1990, null, 1990], [1990, { tipo: "percent", valor: 10 }, 1791], [1990, { tipo: "percent", valor: 12.5 }, 1741],
    [1990, { tipo: "flat", valor: 5000 }, 100], [1990, { tipo: "percent", valor: Number.NaN }, 1990],
    [1990, { tipo: "flat", valor: -50 }, 1990], [1990, { tipo: "percent", valor: -10 }, 1990],
  ] as [number, CupomBanco | null, number][]) assertEquals(calculoAntigo(base, cupom), esperado);
});

// ── mínimo e pro-rata ────────────────────────────────────────────────────────
Deno.test("mínimo de R$ 1,00", async () => {
  const { c, deps } = cenario({ faixa: 20, cupom: { tipo: "flat", valor: 5000 } });
  await pedido(deps, { couponId: "cup1" });
  assertEquals(item(c), 100);
  assertEquals(c.inserts[0].valor_centavos, 100);
});

Deno.test("pro-rata pelo preço de TABELA e indicação sobre o valor que sobra", async () => {
  // intermediário mensal (39,90) com metade do ciclo → crédito 19,95; profissional 79,90 → base 59,95
  const { c, deps } = cenario({
    faixa: 20,
    assinatura: { plano_tipo: "intermediario_mensal", data_inicio: new Date(AGORA - 15 * 86400_000).toISOString(), data_fim: new Date(AGORA + 15 * 86400_000).toISOString() },
  });
  const r = await pedido(deps, { plano: "profissional_mensal" });
  assertEquals(r.credit_amount_cents, 1995);
  assertEquals(r.original_amount_cents, 7990);
  assertEquals(r.is_upgrade, true);
  assertEquals(r.upgrade_from, "Intermediário Mensal");
  assertEquals(c.inserts[0].valor_original_centavos, 5995);
  assertEquals(item(c), 5995 - 1199);
  // deno-lint-ignore no-explicit-any
  assertEquals((c.pagarme[0].items as any[])[0].description, "Upgrade Intermediário Mensal → Profissional Mensal (pro-rata)");
});

// ── gravação em pagamentos_pix ─────────────────────────────────────────────────
for (const erro of [
  { code: "42703", message: "column \"desconto_origem\" does not exist" },
  { code: "PGRST204", message: "Could not find the 'valor_original_centavos' column" },
  { code: "23514", message: "violates check constraint \"pagamentos_pix_valor_original_coerente_chk\"" },
]) {
  Deno.test(`insert falha por coluna nova (${erro.code}) → 1 nova tentativa só com as colunas antigas`, async () => {
    const { c, deps } = cenario({ faixa: 20, insert: (n) => (n === 1 ? erro : null) });
    const r = await pedido(deps);
    assertEquals(c.inserts.length, 2);
    assertEquals(COLUNAS_NOVAS.every((k) => k in c.inserts[0]), true);
    assertEquals(semNovas(c.inserts[1]), true);
    assertEquals(c.inserts[1].valor_centavos, 1592);
    assertEquals(c.inserts[1].pagarme_order_id, "or_1");
    assertEquals(r.order_id, "or_1");
    assertEquals(c.cancel.length + c.avisos.length, 0);
  });
}

Deno.test("nova tentativa também falha → cancela a cobrança, avisa o admin e devolve erro", async () => {
  const { c, deps } = cenario({ faixa: 20, insert: () => ({ code: "42703", message: "desconto_origem" }) });
  await assertRejects(() => pedido(deps), Error, MENSAGEM_PIX_SEM_REGISTRO);
  assertEquals(c.inserts.length, 2);
  assertEquals(c.cancel, ["ch_1"]);
  assertEquals(c.avisos.length, 1);
  assertEquals(c.avisos[0].tipo, "pagamento_falhou");
  assertEquals((c.avisos[0].dados as Record<string, unknown>).cobranca_cancelada, true);
  assertEquals((c.avisos[0].dados as Record<string, unknown>).pagarme_order_id, "or_1");
});

Deno.test("erro do insert que não é das colunas novas → sem nova tentativa; cancela e avisa", async () => {
  const { c, deps } = cenario({ faixa: 20, insert: () => ({ code: "57014", message: "canceling statement due to statement timeout" }) });
  await assertRejects(() => pedido(deps), Error, MENSAGEM_PIX_SEM_REGISTRO);
  assertEquals(c.inserts.length, 1);
  assertEquals(c.cancel, ["ch_1"]);
  assertEquals(c.avisos.length, 1);
});

Deno.test("cancelamento falha → o aviso diz que a cobrança NÃO foi cancelada", async () => {
  const { c, deps } = cenario({ insert: () => ({ message: "x" }), cancelOk: false });
  await assertRejects(() => pedido(deps), Error, MENSAGEM_PIX_SEM_REGISTRO);
  assertEquals((c.avisos[0].dados as Record<string, unknown>).cobranca_cancelada, false);
  assertEquals(String(c.avisos[0].mensagem).includes("NÃO foi cancelada"), true);
});

Deno.test("cálculo antigo (sem colunas novas) com insert falhando → sem nova tentativa", async () => {
  const { c, deps } = cenario({ cupom: { tipo: "flat", valor: -1 }, insert: () => ({ code: "42703", message: "x" }) });
  await assertRejects(() => pedido(deps, { couponId: "cup1" }), Error, MENSAGEM_PIX_SEM_REGISTRO);
  assertEquals(c.inserts.length, 1);
});

Deno.test("erroDasColunasNovas: só coluna inexistente, CHECK ou nome de coluna nova", () => {
  assertEquals(erroDasColunasNovas({ code: "42703" }), true);
  assertEquals(erroDasColunasNovas({ code: "PGRST204" }), true);
  assertEquals(erroDasColunasNovas({ code: "23514" }), true);
  assertEquals(erroDasColunasNovas({ message: "x desconto_indicacao_centavos y" }), true);
  assertEquals(erroDasColunasNovas({ code: "57014", message: "timeout" }), false);
  assertEquals(erroDasColunasNovas({ code: "23505", message: "duplicate key" }), false);
  assertEquals(erroDasColunasNovas(null), false);
});

// ── Pagar.me (comportamento de antes) ───────────────────────────────────────────
Deno.test("Pagar.me recusa → erro de sempre, nada gravado", async () => {
  const { c, deps } = cenario({
    faixa: 20,
    pagarme: { ok: false, status: 422, data: { message: "x", charges: [{ last_transaction: { gateway_response: { errors: [{ message: "action_forbidden" }] } } }] } },
  });
  await assertRejects(() => pedido(deps), Error, "O gateway recusou a geração do PIX");
  assertEquals(c.inserts.length, 0);
});

Deno.test("transação falhou ou sem QR → erro de sempre, nada gravado", async () => {
  const falhou = { ok: true, status: 200, data: { id: "or_2", status: "failed", charges: [{ id: "ch", status: "failed", last_transaction: {} }] } };
  const { c, deps } = cenario({ pagarme: falhou });
  await assertRejects(() => pedido(deps), Error, "QR Code PIX não foi gerado");
  const semQr = { ok: true, status: 200, data: { id: "or_3", status: "pending", charges: [{ id: "ch", status: "pending", last_transaction: {} }] } };
  const { c: c2, deps: d2 } = cenario({ pagarme: semQr });
  await assertRejects(() => pedido(d2), Error, "QR Code PIX não foi gerado");
  assertEquals(c.inserts.length + c2.inserts.length, 0);
});

// ── simular ──────────────────────────────────────────────────────────────────────
Deno.test("simular: calcula sem Pagar.me, sem gravar, sem registrar CPF e sem cupom consumido", async () => {
  const { c, deps } = cenario({ faixa: 15, cupom: { tipo: "percent", valor: 10 } });
  const r = await pedido(deps, { simular: true, couponId: "cup1" });
  assertEquals(c.pagarme.length, 0);
  assertEquals(c.inserts.length, 0);
  assertEquals(c.cancel.length, 0);
  assertEquals(c.avisos.length, 0);
  assertEquals(c.rpc.map((x) => x.nome), ["indicacao_desconto_percentual"]);
  assertEquals(r, {
    simulacao: true,
    plan: { code: "basico_mensal", name: "Básico Mensal", amount_cents: 1692 },
    desconto: { origem: "indicacao", percentual: 15, centavos: 298, valor_base_centavos: 1990 },
  });
});

Deno.test("simular mesmo recebendo CPF não registra nada", async () => {
  const { c, deps } = cenario({ faixa: 10 });
  await pedido(deps, { simular: true, cpf: CPF });
  assertEquals(c.rpc.map((x) => x.nome), ["indicacao_desconto_percentual"]);
  assertEquals(c.inserts.length + c.pagarme.length, 0);
});

for (const chave of [null, "", "x".repeat(31)]) {
  Deno.test(`simular sem chave válida (${JSON.stringify(chave)?.length ?? 0} car.): mostra o que o pedido real faria`, async () => {
    const { c, deps } = cenario({ chave, faixa: 20 });
    const r = await pedido(deps, { simular: true });
    assertEquals(c.rpc.length, 0);
    assertEquals((r.plan as Record<string, unknown>).amount_cents, 1990);
  });
}

Deno.test("simular upgrade devolve os campos de pro-rata", async () => {
  const { deps } = cenario({
    faixa: 0,
    assinatura: { plano_tipo: "basico_mensal", data_inicio: new Date(AGORA - 10 * 86400_000).toISOString(), data_fim: new Date(AGORA + 20 * 86400_000).toISOString() },
  });
  const r = await pedido(deps, { simular: true, plano: "intermediario_mensal" });
  assertEquals(r.is_upgrade, true);
  assertEquals(r.credit_amount_cents, 1327);
  assertEquals((r.plan as Record<string, unknown>).amount_cents, 3990 - 1327);
});
