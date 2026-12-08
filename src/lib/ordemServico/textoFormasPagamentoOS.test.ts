// Texto da forma de pagamento da OS nas impressões e no Extrato (Fase 3 do pagamento em duas formas).
// Rodar (o esbuild resolve o alias @/ pelo tsconfig):
//   node_modules/.bin/esbuild src/lib/ordemServico/textoFormasPagamentoOS.test.ts --bundle --platform=node \
//     --format=esm --outfile=/tmp/textoFormas.test.mjs --log-level=warning && node --test /tmp/textoFormas.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  composicaoFormasExtratoOS,
  fatiasRotuladasOS,
  linhasFormasPagamentoOS,
  textoFormasPagamentoOS,
} from "./textoFormasPagamentoOS.ts";
import { formatCurrency } from "../formatters.ts";

// Mesmo formato que as impressões usam ("R$ 70,00" com espaço não separável do Intl).
const brl = (v: number) => formatCurrency(v);

test("sem 2ª forma: devolve forma_pagamento cru, exatamente como as impressões mostravam", () => {
  for (const forma of ["pix", "dinheiro", "credito_parcelado", "a_prazo", "PIX", "Cartão (antigo)", "outro"]) {
    const os = { total: 120, forma_pagamento: forma };
    assert.equal(textoFormasPagamentoOS(os, brl), forma);
    assert.deepEqual(linhasFormasPagamentoOS(os, brl), [forma]);
    assert.equal(composicaoFormasExtratoOS(os, brl), null);
    assert.equal(fatiasRotuladasOS(os), null);
  }
});

test("sem forma nenhuma: null / lista vazia (bloco continua escondido)", () => {
  for (const os of [null, undefined, {}, { forma_pagamento: null }, { forma_pagamento: "" }]) {
    assert.equal(textoFormasPagamentoOS(os, brl), null);
    assert.deepEqual(linhasFormasPagamentoOS(os, brl), []);
  }
});

test("2ª forma inválida (zero, negativa, sem forma, lixo) = OS de uma forma", () => {
  const base = { total: 120, forma_pagamento: "dinheiro" };
  for (const extra of [
    { segunda_forma_pagamento: "pix", valor_segunda_forma: 0 },
    { segunda_forma_pagamento: "pix", valor_segunda_forma: -5 },
    { segunda_forma_pagamento: "pix", valor_segunda_forma: "abc" },
    { segunda_forma_pagamento: null, valor_segunda_forma: 50 },
    { segunda_forma_pagamento: "pix", valor_segunda_forma: null },
  ]) {
    assert.equal(textoFormasPagamentoOS({ ...base, ...extra }, brl), "dinheiro");
  }
});

test("com 2ª forma: Dinheiro + PIX, valores da divisão do saldo e nomes amigáveis", () => {
  const os = { total: 120, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 50 };
  assert.equal(textoFormasPagamentoOS(os, brl), `${brl(70)} em Dinheiro + ${brl(50)} em PIX`);
  assert.equal(textoFormasPagamentoOS(os, brl), "R$ 70,00 em Dinheiro + R$ 50,00 em PIX");
  assert.deepEqual(linhasFormasPagamentoOS(os, brl), [`${brl(70)} em Dinheiro`, `+ ${brl(50)} em PIX`]);
  assert.equal(composicaoFormasExtratoOS(os, brl), `Dinheiro ${brl(70)} + PIX ${brl(50)}`);
});

test("formatador padrão = o das impressões", () => {
  const os = { total: 120, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 50 };
  assert.equal(textoFormasPagamentoOS(os), textoFormasPagamentoOS(os, brl));
  assert.equal(composicaoFormasExtratoOS(os), composicaoFormasExtratoOS(os, brl));
});

test("1ª forma vem de avarias.dados_pagamento.forma quando existe (mesma regra do caixa)", () => {
  const os = {
    total: 100,
    forma_pagamento: "dinheiro",
    segunda_forma_pagamento: "pix",
    valor_segunda_forma: 40,
    avarias: { dados_pagamento: { forma: "debito" } },
  };
  assert.equal(textoFormasPagamentoOS(os, brl), `${brl(60)} em Débito + ${brl(40)} em PIX`);
});

test("com entrada + 2ª forma: só o saldo é dividido (a entrada fica fora do texto)", () => {
  const os = {
    total: 200,
    forma_pagamento: "dinheiro",
    segunda_forma_pagamento: "pix",
    valor_segunda_forma: 50,
    avarias: { dados_pagamento: { entrada: 80 } },
  };
  // saldo 120 = 70 dinheiro + 50 pix
  assert.equal(textoFormasPagamentoOS(os, brl), `${brl(70)} em Dinheiro + ${brl(50)} em PIX`);
  const soma = (fatiasRotuladasOS(os) ?? []).reduce((a, f) => a + f.valor, 0);
  assert.equal(soma, 120);
});

test("2ª forma a prazo: aparece como A Receber", () => {
  const os = { total: 300, forma_pagamento: "pix", segunda_forma_pagamento: "a_prazo", valor_segunda_forma: 100 };
  assert.equal(textoFormasPagamentoOS(os, brl), `${brl(200)} em PIX + ${brl(100)} em A Receber`);
  const os2 = { total: 300, forma_pagamento: "a_receber", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 100 };
  assert.equal(textoFormasPagamentoOS(os2, brl), `${brl(200)} em A Receber + ${brl(100)} em Dinheiro`);
});

test("valores quebrados: centavos e milhar sem erro de ponto flutuante", () => {
  const os = { total: 1234.57, forma_pagamento: "credito", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 0.1 };
  assert.equal(textoFormasPagamentoOS(os, brl), "R$ 1.234,47 em Crédito + R$ 0,10 em Dinheiro");
  const os2 = { total: "99.99", forma_pagamento: "pix", segunda_forma_pagamento: "debito", valor_segunda_forma: "33.33" };
  assert.equal(textoFormasPagamentoOS(os2, brl), "R$ 66,66 em PIX + R$ 33,33 em Débito");
});

test("2ª forma maior que o saldo (dado incoerente): limitada ao saldo, nunca soma mais que a OS", () => {
  const os = { total: 100, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 150 };
  assert.equal(textoFormasPagamentoOS(os, brl), `${brl(0)} em Dinheiro + ${brl(100)} em PIX`);
});

test("forma desconhecida: sai o código como está (mesma regra de nomeFormaPagamento)", () => {
  const os = { total: 100, forma_pagamento: "boleto_x", segunda_forma_pagamento: "pix", valor_segunda_forma: 30 };
  assert.equal(textoFormasPagamentoOS(os, brl), `${brl(70)} em boleto_x + ${brl(30)} em PIX`);
  const semPrimeira = { total: 100, segunda_forma_pagamento: "pix", valor_segunda_forma: 30 };
  assert.equal(textoFormasPagamentoOS(semPrimeira, brl), `${brl(70)} em Não informada + ${brl(30)} em PIX`);
});

test("Extrato: sufixo de parcelas por fatia só quando > 1", () => {
  const os = { total: 300, forma_pagamento: "credito_parcelado", segunda_forma_pagamento: "pix", valor_segunda_forma: 100 };
  assert.equal(composicaoFormasExtratoOS(os, brl, { primeira: 3 }), `Crédito Parcelado ${brl(200)} em 3× + PIX ${brl(100)}`);
  assert.equal(composicaoFormasExtratoOS(os, brl, { primeira: 1, segunda: null }), `Crédito Parcelado ${brl(200)} + PIX ${brl(100)}`);
  const os2 = { total: 300, forma_pagamento: "dinheiro", segunda_forma_pagamento: "credito_parcelado", valor_segunda_forma: 100 };
  assert.equal(composicaoFormasExtratoOS(os2, brl, { segunda: "4" }), `Dinheiro ${brl(200)} + Crédito Parcelado ${brl(100)} em 4×`);
});

test("80mm: no máximo 2 linhas curtas com 2ª forma", () => {
  const os = { total: 99999.99, forma_pagamento: "credito_parcelado", segunda_forma_pagamento: "a_prazo", valor_segunda_forma: 49999.99 };
  const linhas = linhasFormasPagamentoOS(os, brl);
  assert.equal(linhas.length, 2);
  for (const l of linhas) assert.ok(l.length <= 34, `linha longa: ${l} (${l.length})`);
});
