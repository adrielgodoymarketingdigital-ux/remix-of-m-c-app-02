// node --test src/lib/indicacao/exibicaoValorPix.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ESPACO_MOEDA, exibicaoValorPix, formatarCentavos, textoDesconto } from "./exibicaoValorPix.ts";

const R = (s: string) => `R$${ESPACO_MOEDA}${s}`;

// Respostas como as Edge Functions devolvem (só os campos que importam).
const logado = (amount: unknown, desconto?: unknown, extra: Record<string, unknown> = {}) => ({
  order_id: "or_1",
  plan: { code: "basico_mensal", name: "Básico Mensal", amount_cents: amount },
  ...(desconto === undefined ? {} : { desconto }),
  ...extra,
});

test("formatarCentavos: formato brasileiro a partir de centavos inteiros", () => {
  assert.equal(formatarCentavos(1592), R("15,92"));
  assert.equal(formatarCentavos(100), R("1,00"));
  assert.equal(formatarCentavos(5), R("0,05"));
  assert.equal(formatarCentavos(0), R("0,00"));
  assert.equal(formatarCentavos(131880), R("1.318,80"));
  assert.equal(formatarCentavos(123456789), R("1.234.567,89"));
});

test("formatarCentavos: espaço que não quebra entre R$ e o número (igual ao Intl pt-BR)", () => {
  assert.equal(formatarCentavos(1592), "R$\u00a015,92");
  assert.equal(formatarCentavos(1592), new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(15.92));
});

test("formatarCentavos: nada que não seja inteiro ≥ 0", () => {
  for (const v of [15.92, -1, Number.NaN, Number.POSITIVE_INFINITY, "1592", null, undefined]) {
    assert.equal(formatarCentavos(v), null, String(v));
  }
});

test("sem desconto: só o valor final, sem linha extra", () => {
  const r = exibicaoValorPix(logado(1990, { origem: "nenhum", percentual: 0, centavos: 0, valor_base_centavos: 1990 }), "logado");
  assert.deepEqual(r, { valorFinal: R("19,90"), valorFinalCentavos: 1990, desconto: null });
});

test("desconto de indicação: original riscado, linha com a %, final", () => {
  const r = exibicaoValorPix(logado(1592, { origem: "indicacao", percentual: 20, centavos: 398, valor_base_centavos: 1990 }), "logado");
  assert.deepEqual(r, {
    valorFinal: R("15,92"),
    valorFinalCentavos: 1592,
    desconto: { original: R("19,90"), texto: "Desconto do programa de indicação (20%)", valor: R("3,98") },
  });
});

test("desconto de cupom: texto do cupom, sem %", () => {
  const r = exibicaoValorPix(logado(1490, { origem: "cupom", percentual: 10, centavos: 500, valor_base_centavos: 1990 }), "logado");
  assert.equal(r?.desconto?.texto, "Desconto do cupom");
  assert.equal(r?.desconto?.valor, R("5,00"));
  assert.equal(r?.valorFinal, R("14,90"));
});

test("empate (o servidor manda origem cupom): texto do cupom", () => {
  const r = exibicaoValorPix(logado(1791, { origem: "cupom", percentual: 10, centavos: 199, valor_base_centavos: 1990 }), "logado");
  assert.equal(r?.desconto?.texto, "Desconto do cupom");
  assert.equal(r?.desconto?.original, R("19,90"));
});

test("valor mínimo R$ 1,00", () => {
  const r = exibicaoValorPix(logado(100, { origem: "cupom", percentual: 0, centavos: 1890, valor_base_centavos: 1990 }), "logado");
  assert.equal(r?.valorFinal, R("1,00"));
  assert.equal(r?.desconto?.valor, R("18,90"));
});

test("upgrade com pro-rata, sem desconto: mostra o valor do pro-rata, não o de tabela", () => {
  const resp = logado(5995, { origem: "nenhum", percentual: 0, centavos: 0, valor_base_centavos: 5995 }, {
    is_upgrade: true, original_amount_cents: 7990, credit_amount_cents: 1995,
  });
  assert.deepEqual(exibicaoValorPix(resp, "logado"), { valorFinal: R("59,95"), valorFinalCentavos: 5995, desconto: null });
});

test("upgrade com pro-rata e indicação: original é a base do pro-rata", () => {
  const resp = logado(4796, { origem: "indicacao", percentual: 20, centavos: 1199, valor_base_centavos: 5995 }, { is_upgrade: true });
  const r = exibicaoValorPix(resp, "logado");
  assert.equal(r?.desconto?.original, R("59,95"));
  assert.equal(r?.valorFinal, R("47,96"));
});

test("resposta da função antiga (sem desconto): valor final, sem linha", () => {
  assert.deepEqual(exibicaoValorPix(logado(1990), "logado"), { valorFinal: R("19,90"), valorFinalCentavos: 1990, desconto: null });
});

test("campo ausente ou estranho: null (a tela volta ao de antes), sem lançar", () => {
  for (const resp of [
    null, undefined, "x", 42, [], {}, { plan: null }, { plan: {} }, { plan: { amount_cents: "1990" } },
    logado(19.9), logado(0), logado(-100), logado(Number.NaN),
  ]) {
    assert.equal(exibicaoValorPix(resp, "logado"), null, JSON.stringify(resp));
  }
});

test("bloco desconto estranho: valor final sem linha", () => {
  for (const d of [null, "x", {}, { centavos: "398", valor_base_centavos: 1990 }, { centavos: 398 }, { centavos: 398, valor_base_centavos: 1592 }, { centavos: 1.5, valor_base_centavos: 1990 }]) {
    assert.deepEqual(exibicaoValorPix(logado(1592, d), "logado")?.desconto, null, JSON.stringify(d));
  }
});

test("textoDesconto: % só quando for inteiro de verdade", () => {
  assert.equal(textoDesconto("indicacao", 10), "Desconto do programa de indicação (10%)");
  assert.equal(textoDesconto("indicacao", 15), "Desconto do programa de indicação (15%)");
  assert.equal(textoDesconto("indicacao", null), "Desconto do programa de indicação");
  assert.equal(textoDesconto("indicacao", "20"), "Desconto do programa de indicação");
  assert.equal(textoDesconto("indicacao", 0), "Desconto do programa de indicação");
  assert.equal(textoDesconto("cupom", 20), "Desconto do cupom");
  assert.equal(textoDesconto("outra", 20), "Desconto aplicado");
});

// ── renovação (/renovar, rota pública) ──
test("renovação com desconto: genérico, sem indicação nem %", () => {
  const r = exibicaoValorPix({ order_id: "or_r", valor_original_centavos: 1990, valor_final_centavos: 1592 }, "renovacao");
  assert.deepEqual(r, {
    valorFinal: R("15,92"),
    valorFinalCentavos: 1592,
    desconto: { original: R("19,90"), texto: "Desconto aplicado", valor: R("3,98") },
  });
});

test("renovação: o bloco desconto do logado é ignorado mesmo se vier", () => {
  const r = exibicaoValorPix({
    valor_original_centavos: 1990, valor_final_centavos: 1592,
    desconto: { origem: "indicacao", percentual: 20, centavos: 398, valor_base_centavos: 1990 },
  }, "renovacao");
  assert.equal(r?.desconto?.texto, "Desconto aplicado");
});

test("renovação sem desconto: final igual ao original, sem linha", () => {
  const r = exibicaoValorPix({ valor_original_centavos: 1990, valor_final_centavos: 1990 }, "renovacao");
  assert.deepEqual(r, { valorFinal: R("19,90"), valorFinalCentavos: 1990, desconto: null });
});

test("renovação: original ausente ou estranho → só o final", () => {
  for (const o of [undefined, null, "1990", 19.9, 0]) {
    assert.deepEqual(exibicaoValorPix({ valor_original_centavos: o, valor_final_centavos: 1592 }, "renovacao")?.desconto, null);
  }
});

test("renovação pela função antiga (sem os campos): null", () => {
  assert.equal(exibicaoValorPix({ order_id: "or_r", qr_code: "x" }, "renovacao"), null);
  assert.equal(exibicaoValorPix({ valor_final_centavos: "1592" }, "renovacao"), null);
  // resposta do logado lida como renovação não inventa valor
  assert.equal(exibicaoValorPix(logado(1592), "renovacao"), null);
});

test("renovação valor mínimo R$ 1,00", () => {
  const r = exibicaoValorPix({ valor_original_centavos: 1990, valor_final_centavos: 100 }, "renovacao");
  assert.equal(r?.valorFinal, R("1,00"));
  assert.equal(r?.desconto?.valor, R("18,90"));
});
