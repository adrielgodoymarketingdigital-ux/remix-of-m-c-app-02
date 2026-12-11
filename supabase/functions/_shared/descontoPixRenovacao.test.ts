// deno test supabase/functions/_shared/descontoPixRenovacao.test.ts
// PIX de renovação (rota pública /renovar) com desconto de indicação, sem
// rede: banco, RPC e Pagar.me são dependências falsas que registram cada
// chamada, numa linha do tempo única para provar a ordem.
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { type CupomBanco, type ErroBanco, MENSAGEM_PIX_SEM_REGISTRO, type RespostaPagarme, type RespostaRpc } from "./descontoPix.ts";
import { type DepsPedidoPixRenovacao, processarPedidoPixRenovacao } from "./descontoPixRenovacao.ts";
import { calcularCpfHmac } from "./cpfHmac.ts";
import type { PlanoTipoPago } from "./planos-config.ts";

const CPF = "52998224725"; // exemplo público, não é de cliente
const CHAVE = "chave-de-teste-chave-de-teste-chave-de-teste-";
const AGORA = Date.parse("2026-12-11T12:00:00Z");
const COLUNAS_NOVAS = ["valor_original_centavos", "desconto_origem", "desconto_indicacao_percent", "desconto_indicacao_centavos"];
const CORPO_CHAVES = [
  "expires_at", "order_id", "pix_copy_paste", "qr_code", "qr_code_url", "status", "valor_final_centavos", "valor_original_centavos",
];

const PAGARME_OK: RespostaPagarme = {
  ok: true,
  status: 200,
  data: {
    id: "or_r1",
    status: "pending",
    charges: [{ id: "ch_r1", status: "pending", last_transaction: { id: "tran_r1", status: "waiting_payment", qr_code: "00020101PIX", qr_code_url: "https://qr" } }],
  },
};

interface Cenario {
  chave?: string | null;
  faixa?: unknown;
  rpc?: (nome: string, args: Record<string, unknown>) => Promise<RespostaRpc>;
  pagarme?: RespostaPagarme;
  insert?: (tentativa: number, linha: Record<string, unknown>) => ErroBanco;
  cancelOk?: boolean;
}

function cenario(o: Cenario = {}) {
  const c = {
    tempo: [] as string[],
    rpc: [] as { nome: string; args: Record<string, unknown> }[],
    pagarme: [] as Record<string, unknown>[],
    inserts: [] as Record<string, unknown>[],
    cancel: [] as string[],
    avisos: [] as Record<string, unknown>[],
    logs: [] as string[],
  };
  const deps: DepsPedidoPixRenovacao = {
    log: (p, d) => { c.logs.push(`${p} ${d === undefined ? "" : JSON.stringify(d)}`); },
    lerChave: () => (o.chave === undefined ? CHAVE : o.chave),
    rpc: (nome, args) => {
      c.rpc.push({ nome, args });
      c.tempo.push(`rpc:${nome}`);
      if (o.rpc) return o.rpc(nome, args);
      if (nome === "indicacao_desconto_percentual") return Promise.resolve({ data: o.faixa ?? 0, error: null });
      return Promise.resolve({ data: null, error: null });
    },
    criarPedidoPagarme: (p) => { c.pagarme.push(p); c.tempo.push("pagarme"); return Promise.resolve(o.pagarme ?? PAGARME_OK); },
    cancelarCobrancaPagarme: (id) => { c.cancel.push(id); return Promise.resolve(o.cancelOk ?? true); },
    inserirPagamento: (l) => {
      c.inserts.push(l);
      c.tempo.push("insert");
      return Promise.resolve({ error: o.insert ? o.insert(c.inserts.length, l) : null });
    },
    avisarAdmin: (a) => { c.avisos.push(a); return Promise.resolve(true); },
    agora: () => AGORA,
    timeoutRpcMs: 30,
  };
  return { c, deps };
}

const renovar = (deps: DepsPedidoPixRenovacao, extra: { plano?: PlanoTipoPago; cupom?: CupomBanco | null } = {}) =>
  processarPedidoPixRenovacao({
    userId: "u1",
    userEmail: "dono@loja.com",
    plano: extra.plano ?? "basico_mensal",
    cpfDigits: CPF,
    cupom: extra.cupom ?? null,
    cliente: { nome: "Loja", telefone: "11988887777" },
  }, deps);

// deno-lint-ignore no-explicit-any
const item = (c: { pagarme: Record<string, unknown>[] }) => (c.pagarme[0].items as any[])[0];
// deno-lint-ignore no-explicit-any
const meta = (c: { pagarme: Record<string, unknown>[] }) => c.pagarme[0].metadata as any;
const semNovas = (l: Record<string, unknown>) => COLUNAS_NOVAS.every((k) => !(k in l));
const registros = (c: { rpc: { nome: string }[] }) => c.rpc.filter((x) => x.nome === "indicacao_registrar_cpf");

// ── faixas ────────────────────────────────────────────────────────────
for (const [faixa, final, desconto] of [[0, 1990, 0], [10, 1791, 199], [15, 1692, 298], [20, 1592, 398]]) {
  Deno.test(`faixa ${faixa}%: PIX de ${final}; gravado com o desconto; resposta só com os valores`, async () => {
    const { c, deps } = cenario({ faixa });
    const r = await renovar(deps);
    const origem = faixa ? "indicacao" : "nenhum";
    assertEquals(item(c).amount, final);
    assertEquals(item(c).description, "Renovação Básico Mensal");
    assertEquals(meta(c), {
      user_id: "u1", plano_tipo: "basico_mensal", origem: "renovacao",
      desconto_origem: origem, desconto_indicacao_percent: String(faixa),
    });
    assertEquals(c.inserts.length, 1);
    assertEquals(c.inserts[0].valor_centavos, final);
    assertEquals(c.inserts[0].valor_original_centavos, 1990);
    assertEquals(c.inserts[0].desconto_origem, origem);
    assertEquals(c.inserts[0].desconto_indicacao_percent, faixa);
    assertEquals(c.inserts[0].desconto_indicacao_centavos, desconto);
    assertEquals(r.corpo.valor_original_centavos, 1990);
    assertEquals(r.corpo.valor_final_centavos, final);
    assertEquals(r.valorFinalCentavos, final);
    assertEquals(r.orderId, "or_r1");
  });
}

// ── rota pública: a resposta não revela nada da indicação ───────────────
Deno.test("resposta pública: só os campos de antes + valor original e final (sem faixa, origem nem percentual)", async () => {
  const { deps } = cenario({ faixa: 20 });
  const r = await renovar(deps);
  assertEquals(Object.keys(r.corpo).sort(), CORPO_CHAVES);
  assertEquals(r.corpo, {
    order_id: "or_r1",
    status: "pending",
    qr_code: "00020101PIX",
    qr_code_url: "https://qr",
    pix_copy_paste: "00020101PIX",
    expires_at: new Date(AGORA + 3600_000).toISOString(),
    valor_original_centavos: 1990,
    valor_final_centavos: 1592,
  });
  const texto = JSON.stringify(r.corpo);
  for (const proibido of ["indicacao", "desconto", "percent", "faixa", "\"20\""]) {
    assertEquals(texto.includes(proibido), false, proibido);
  }
});

// ── ordem: faixa antes do pedido, CPF depois do pedido e do insert ──────────
Deno.test("faixa ANTES do pedido; CPF registrado DEPOIS do pedido e do pagamento gravado, com o pedido", async () => {
  const { c, deps } = cenario({ faixa: 10 });
  await renovar(deps);
  assertEquals(c.tempo, ["rpc:indicacao_desconto_percentual", "pagarme", "insert", "rpc:indicacao_registrar_cpf"]);
  assertEquals(c.rpc[0].args, { p_user_id: "u1" });
  assertEquals(c.rpc[1].args, {
    p_user_id: "u1", p_cpf_hmac: await calcularCpfHmac(CPF, CHAVE), p_origem: "pix_renovacao", p_pagarme_order_id: "or_r1",
  });
});

Deno.test("pedido recusado pela Pagar.me → CPF não é registrado e nada é gravado", async () => {
  const { c, deps } = cenario({ faixa: 20, pagarme: { ok: false, status: 422, data: { message: "recusado" } } });
  await assertRejects(() => renovar(deps), Error, "recusado");
  assertEquals(registros(c).length, 0);
  assertEquals(c.inserts.length, 0);
});

Deno.test("sem QR → erro de sempre, CPF não registrado, nada gravado", async () => {
  const semQr = { ok: true, status: 200, data: { id: "or_x", status: "pending", charges: [{ id: "ch", last_transaction: {} }] } };
  const { c, deps } = cenario({ pagarme: semQr });
  await assertRejects(() => renovar(deps), Error, "QR Code PIX não foi gerado");
  assertEquals(registros(c).length, 0);
  assertEquals(c.inserts.length, 0);
});

Deno.test("Pagar.me sem mensagem → mensagem de sempre", async () => {
  const { deps } = cenario({ pagarme: { ok: false, status: 500, data: {} } });
  await assertRejects(() => renovar(deps), Error, "Erro ao criar cobrança PIX.");
});

// ── falha ao registrar o CPF não derruba a venda ──────────────────────────
for (const [nome, rpc] of [
  ["erro do banco", (n: string) => Promise.resolve(n === "indicacao_registrar_cpf" ? { data: null, error: { code: "23514", message: "x" } } : { data: 20, error: null })],
  ["exceção", (n: string) => (n === "indicacao_registrar_cpf" ? Promise.reject(new Error("rede caiu")) : Promise.resolve({ data: 20, error: null }))],
  ["timeout", (n: string) => (n === "indicacao_registrar_cpf" ? new Promise<RespostaRpc>(() => {}) : Promise.resolve({ data: 20, error: null }))],
] as [string, (n: string) => Promise<RespostaRpc>][]) {
  Deno.test(`registrar CPF falha (${nome}) → a venda segue com o desconto já calculado, em menos de 1 s`, async () => {
    const { c, deps } = cenario({ rpc });
    const t0 = performance.now();
    const r = await renovar(deps);
    assertEquals(performance.now() - t0 < 1000, true);
    assertEquals(r.corpo.order_id, "or_r1");
    assertEquals(r.corpo.valor_final_centavos, 1592);
    assertEquals(c.inserts.length, 1);
    assertEquals(c.cancel.length + c.avisos.length, 0);
    assertEquals(c.logs.some((l) => l.includes("CPF da renovação não registrado")), true);
  });
}

Deno.test("HMAC que não sai (CPF inválido) no registro → a venda segue", async () => {
  const { c, deps } = cenario({ faixa: 10 });
  const r = await processarPedidoPixRenovacao({
    userId: "u1", userEmail: "dono@loja.com", plano: "basico_mensal", cpfDigits: "123", cupom: null,
    cliente: { nome: "Loja", telefone: "11988887777" },
  }, deps);
  assertEquals(r.corpo.valor_final_centavos, 1791);
  assertEquals(registros(c).length, 0);
});

// ── chave e RPC da faixa: sempre o valor de sempre ─────────────────────────
for (const chave of [null, "", "curta-demais"]) {
  Deno.test(`sem chave válida (${JSON.stringify(chave)}) → sem desconto e sem registrar CPF; a venda segue`, async () => {
    const { c, deps } = cenario({ chave, faixa: 20 });
    const r = await renovar(deps);
    assertEquals(item(c).amount, 1990);
    assertEquals(r.corpo.valor_final_centavos, 1990);
    assertEquals(c.rpc.length, 0);
    assertEquals(c.inserts[0].desconto_origem, "nenhum");
    // o motivo no log diz o que aconteceu (sem chave), não "hmac_falhou"
    assertEquals(c.logs.some((l) => l.includes("CPF da renovação não registrado") && l.includes('"motivo":"sem_chave"')), true);
  });
}

for (const [nome, rpc] of [
  ["erro do banco", () => Promise.resolve({ data: null, error: { code: "42883", message: "function does not exist" } })],
  ["exceção", () => Promise.reject(new Error("rede caiu"))],
  ["timeout", () => new Promise<RespostaRpc>(() => {})],
  ["faixa não numérica", () => Promise.resolve({ data: "20", error: null })],
] as [string, () => Promise<RespostaRpc>][]) {
  Deno.test(`RPC da faixa falha (${nome}) → valor cheio, venda segue em menos de 1 s`, async () => {
    const { c, deps } = cenario({ rpc });
    const t0 = performance.now();
    const r = await renovar(deps);
    assertEquals(performance.now() - t0 < 1000, true);
    assertEquals(item(c).amount, 1990);
    assertEquals(r.corpo.valor_final_centavos, 1990);
    assertEquals(meta(c).desconto_origem, "nenhum");
    assertEquals(meta(c).desconto_indicacao_percent, "0");
  });
}

// ── regras do desconto ─────────────────────────────────────────────────────
Deno.test("plano não mensal: sem desconto de indicação (faixa 20)", async () => {
  const { c, deps } = cenario({ faixa: 20 });
  const r = await renovar(deps, { plano: "basico_anual" });
  assertEquals(item(c).amount, 19080);
  assertEquals(r.corpo.valor_original_centavos, 19080);
  assertEquals(r.corpo.valor_final_centavos, 19080);
  assertEquals(c.inserts[0].desconto_origem, "nenhum");
  assertEquals(c.inserts[0].desconto_indicacao_percent, 0);
});

Deno.test("cupom maior: vale o cupom (não soma), faixa só registrada", async () => {
  const { c, deps } = cenario({ faixa: 10 });
  await renovar(deps, { cupom: { tipo: "flat", valor: 500 } });
  assertEquals(item(c).amount, 1490);
  assertEquals([c.inserts[0].desconto_origem, c.inserts[0].desconto_indicacao_percent, c.inserts[0].desconto_indicacao_centavos], ["cupom", 10, 0]);
  assertEquals(meta(c).desconto_origem, "cupom");
  assertEquals(meta(c).desconto_indicacao_percent, "10");
});

Deno.test("indicação maior: vale a indicação (não soma)", async () => {
  const { c, deps } = cenario({ faixa: 20 });
  await renovar(deps, { cupom: { tipo: "flat", valor: 300 } });
  assertEquals(item(c).amount, 1592);
  assertEquals(c.inserts[0].desconto_origem, "indicacao");
});

Deno.test("empate: vale o cupom", async () => {
  const { c, deps } = cenario({ faixa: 10 });
  await renovar(deps, { cupom: { tipo: "percent", valor: 10 } });
  assertEquals(item(c).amount, 1791);
  assertEquals(c.inserts[0].desconto_origem, "cupom");
});

Deno.test("mínimo de R$ 1,00", async () => {
  const { c, deps } = cenario({ faixa: 20 });
  const r = await renovar(deps, { cupom: { tipo: "flat", valor: 5000 } });
  assertEquals(item(c).amount, 100);
  assertEquals(r.corpo.valor_final_centavos, 100);
});

Deno.test("cupom esquisito → cálculo antigo, venda segue, colunas novas fora do insert", async () => {
  const { c, deps } = cenario({ faixa: 20 });
  const r = await renovar(deps, { cupom: { tipo: "flat", valor: -50 } });
  assertEquals(r.corpo.valor_final_centavos, 1990);
  assertEquals(semNovas(c.inserts[0]), true);
});

// ── gravação em pagamentos_pix ──────────────────────────────────────────────
Deno.test("insert falha por coluna nova → 1 nova tentativa só com as colunas antigas; CPF registrado depois", async () => {
  const { c, deps } = cenario({ faixa: 20, insert: (n) => (n === 1 ? { code: "42703", message: "column \"desconto_origem\" does not exist" } : null) });
  const r = await renovar(deps);
  assertEquals(c.inserts.length, 2);
  assertEquals(COLUNAS_NOVAS.every((k) => k in c.inserts[0]), true);
  assertEquals(semNovas(c.inserts[1]), true);
  assertEquals(c.inserts[1].valor_centavos, 1592);
  assertEquals(c.inserts[1].pagarme_order_id, "or_r1");
  assertEquals(r.corpo.order_id, "or_r1");
  assertEquals(c.tempo.at(-1), "rpc:indicacao_registrar_cpf");
  assertEquals(c.cancel.length + c.avisos.length, 0);
});

Deno.test("não grava → cancela a cobrança, avisa o admin, erro ao cliente e NÃO registra o CPF", async () => {
  const { c, deps } = cenario({ faixa: 20, insert: () => ({ code: "57014", message: "timeout" }) });
  await assertRejects(() => renovar(deps), Error, MENSAGEM_PIX_SEM_REGISTRO);
  assertEquals(c.inserts.length, 1);
  assertEquals(c.cancel, ["ch_r1"]);
  assertEquals(c.avisos.length, 1);
  assertEquals(c.avisos[0].tipo, "pagamento_falhou");
  const dados = c.avisos[0].dados as Record<string, unknown>;
  assertEquals(dados.pagarme_order_id, "or_r1");
  assertEquals(dados.origem, "renovacao");
  assertEquals(dados.cobranca_cancelada, true);
  assertEquals(registros(c).length, 0);
});

Deno.test("nova tentativa também falha → cancela, avisa e erro", async () => {
  const { c, deps } = cenario({ faixa: 20, insert: () => ({ code: "PGRST204", message: "x" }) });
  await assertRejects(() => renovar(deps), Error, MENSAGEM_PIX_SEM_REGISTRO);
  assertEquals(c.inserts.length, 2);
  assertEquals(c.cancel, ["ch_r1"]);
  assertEquals(c.avisos.length, 1);
});

Deno.test("cancelamento falha → o aviso diz que a cobrança NÃO foi cancelada", async () => {
  const { c, deps } = cenario({ insert: () => ({ message: "x" }), cancelOk: false });
  await assertRejects(() => renovar(deps), Error, MENSAGEM_PIX_SEM_REGISTRO);
  assertEquals((c.avisos[0].dados as Record<string, unknown>).cobranca_cancelada, false);
  assertEquals(String(c.avisos[0].mensagem).includes("NÃO foi cancelada"), true);
});

// ── logs sem dados pessoais ────────────────────────────────────────────────
Deno.test("log nunca leva CPF, HMAC nem o details do erro do banco", async () => {
  const hmac = await calcularCpfHmac(CPF, CHAVE);
  const { c, deps } = cenario({
    rpc: (n) => Promise.resolve(
      n === "indicacao_registrar_cpf"
        ? { data: null, error: { code: "23505", message: "dup", details: `Key (cpf_hmac)=(${hmac}) ${CPF}` } as ErroBanco }
        : { data: null, error: { code: "XX000", message: "falhou", details: `(${hmac})` } as ErroBanco },
    ),
    insert: (n) => (n === 1 ? { code: "42703", message: "desconto_origem", details: hmac } as ErroBanco : null),
  });
  await renovar(deps);
  const tudo = c.logs.join("\n");
  assertEquals(tudo.includes(CPF), false);
  assertEquals(tudo.includes(hmac), false);
  assertEquals(c.logs.length > 0, true);
});
