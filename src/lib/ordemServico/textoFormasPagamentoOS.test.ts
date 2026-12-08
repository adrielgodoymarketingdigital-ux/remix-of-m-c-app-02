// Texto da forma de pagamento da OS nas impressões e no Extrato.
// Rodar (o esbuild resolve o alias @/ pelo tsconfig):
//   node_modules/.bin/esbuild src/lib/ordemServico/textoFormasPagamentoOS.test.ts --bundle --platform=node \
//     --format=esm --outfile=/tmp/textoFormas.test.mjs --log-level=warning && node --test /tmp/textoFormas.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  composicaoFormasExtratoOS,
  entradaDaOS,
  fatiasRotuladasOS,
  formasPagamentoEmBlocoOS,
  linhasFormasPagamentoOS,
  textoFormasPagamentoOS,
} from "./textoFormasPagamentoOS.ts";
import { formatCurrency } from "../formatters.ts";

// Mesmo formato que as impressões usam ("R$ 70,00" com espaço não separável do Intl).
const brl = (v: number) => formatCurrency(v);
// Os textos esperados abaixo são escritos com espaço comum; o Intl usa o não separável.
const txt = (s: string | null) => (s === null ? null : s.replace(/\u00a0/g, " "));
const lns = (l: string[]) => l.map((x) => x.replace(/\u00a0/g, " "));

/** Captura console.warn durante fn. */
function comAvisos<T>(fn: () => T): { valor: T; avisos: unknown[][] } {
  const original = console.warn;
  const avisos: unknown[][] = [];
  console.warn = (...args: unknown[]) => { avisos.push(args); };
  try {
    return { valor: fn(), avisos };
  } finally {
    console.warn = original;
  }
}

// ── 1 forma, sem entrada ────────────────────────────────────────────────────

test("1 forma sem entrada: nome amigável no lugar do código (todas as formas conhecidas)", () => {
  const casos: Record<string, string> = {
    pix: "PIX",
    dinheiro: "Dinheiro",
    debito: "Débito",
    credito: "Crédito",
    credito_parcelado: "Crédito Parcelado",
    a_prazo: "A Receber",
    a_receber: "A Receber",
  };
  for (const [forma, nome] of Object.entries(casos)) {
    const os = { total: 120, forma_pagamento: forma };
    const { valor, avisos } = comAvisos(() => textoFormasPagamentoOS(os, brl));
    assert.equal(valor, nome, forma);
    assert.deepEqual(linhasFormasPagamentoOS(os, brl), [nome]);
    assert.equal(formasPagamentoEmBlocoOS(linhasFormasPagamentoOS(os, brl)), false, "80mm: ao lado do título");
    assert.equal(composicaoFormasExtratoOS(os, brl), null, "Extrato: segue com a forma única de sempre");
    assert.equal(fatiasRotuladasOS(os), null);
    assert.equal(avisos.length, 0);
  }
});

test("1 forma: a forma da coluna ordens_servico.forma_pagamento continua sendo a usada", () => {
  // Mesma fonte de antes (só o nome mudou), mesmo que dados_pagamento.forma exista.
  const os = { total: 120, forma_pagamento: "pix", avarias: { dados_pagamento: { forma: "dinheiro" } } };
  assert.equal(textoFormasPagamentoOS(os, brl), "PIX");
});

test("1 forma desconhecida/antiga: sai o código como está (mesma regra de nomeFormaPagamento)", () => {
  for (const forma of ["Cartão (antigo)", "boleto_x", "PIX"]) {
    assert.equal(textoFormasPagamentoOS({ total: 120, forma_pagamento: forma }, brl), forma);
  }
});

test("sem forma nenhuma: null / lista vazia (bloco continua escondido), mesmo com entrada", () => {
  for (const os of [
    null,
    undefined,
    {},
    { forma_pagamento: null },
    { forma_pagamento: "" },
    { total: 120, forma_pagamento: "", avarias: { dados_pagamento: { entrada: 50, forma_pagamento_entrada: "pix" } } },
  ]) {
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
    assert.equal(textoFormasPagamentoOS({ ...base, ...extra }, brl), "Dinheiro");
  }
});

// ── 1 forma, com entrada ────────────────────────────────────────────────────

test("1 forma com entrada: a entrada vira uma parte e a soma bate com o total", () => {
  const os = {
    total: 120,
    forma_pagamento: "dinheiro",
    avarias: { dados_pagamento: { forma: "dinheiro", entrada: 50, forma_pagamento_entrada: "pix" } },
  };
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "Entrada R$ 50,00 em PIX + R$ 70,00 em Dinheiro");
  assert.deepEqual(lns(linhasFormasPagamentoOS(os, brl)), ["Entrada R$ 50,00 em PIX", "+ R$ 70,00 em Dinheiro"]);
  assert.equal(formasPagamentoEmBlocoOS(linhasFormasPagamentoOS(os, brl)), true, "80mm: itens embaixo do título");
});

test("entrada sem forma gravada (OS Simplificada / OS antiga): 'Entrada R$ 50,00' sem inventar forma", () => {
  for (const forma_pagamento_entrada of [undefined, null, ""]) {
    const os = { total: 120, forma_pagamento: "pix", avarias: { dados_pagamento: { entrada: 50, forma_pagamento_entrada } } };
    assert.equal(txt(textoFormasPagamentoOS(os, brl)), "Entrada R$ 50,00 + R$ 70,00 em PIX");
    assert.deepEqual(entradaDaOS(os), { valor: 50, forma: null, nome: null });
  }
});

test("entrada zero, negativa ou inválida = sem entrada", () => {
  for (const entrada of [0, -10, "abc", null, undefined]) {
    const os = { total: 120, forma_pagamento: "pix", avarias: { dados_pagamento: { entrada, forma_pagamento_entrada: "dinheiro" } } };
    assert.equal(textoFormasPagamentoOS(os, brl), "PIX");
    assert.equal(entradaDaOS(os), null);
  }
});

test("OS toda paga na entrada: só a entrada (parte de R$ 0,00 não aparece); 80mm em bloco", () => {
  const os = { total: 200, forma_pagamento: "dinheiro", avarias: { dados_pagamento: { entrada: 200, forma_pagamento_entrada: "pix" } } };
  assert.deepEqual(lns(linhasFormasPagamentoOS(os, brl)), ["Entrada R$ 200,00 em PIX"]);
  assert.equal(formasPagamentoEmBlocoOS(linhasFormasPagamentoOS(os, brl)), true);
});

test("entrada que não fecha com o total (maior que o total): texto sem entrada + console.warn", () => {
  const os = { total: 100, forma_pagamento: "pix", avarias: { dados_pagamento: { entrada: 150, forma_pagamento_entrada: "dinheiro" } } };
  const { valor, avisos } = comAvisos(() => textoFormasPagamentoOS(os, brl));
  assert.equal(valor, "PIX");
  assert.equal(avisos.length, 1);
  assert.match(String(avisos[0][0]), /não fecham com o total/);

  const duas = { ...os, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 30 };
  const r2 = comAvisos(() => textoFormasPagamentoOS(duas, brl));
  assert.equal(txt(r2.valor), "R$ 0,00 em Dinheiro + R$ 0,00 em PIX", "o mesmo texto de antes (sem entrada)");
  assert.equal(r2.avisos.length, 1);
});

// ── 2 formas ────────────────────────────────────────────────────────────────

test("2 formas sem entrada: Dinheiro + PIX, valores da divisão do saldo", () => {
  const os = { total: 120, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 50 };
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "R$ 70,00 em Dinheiro + R$ 50,00 em PIX");
  assert.deepEqual(lns(linhasFormasPagamentoOS(os, brl)), ["R$ 70,00 em Dinheiro", "+ R$ 50,00 em PIX"]);
  assert.equal(formasPagamentoEmBlocoOS(linhasFormasPagamentoOS(os, brl)), true);
  assert.equal(txt(composicaoFormasExtratoOS(os, brl)), "Dinheiro R$ 70,00 + PIX R$ 50,00");
});

test("2 formas com entrada: entrada + as duas partes do saldo, somando o total", () => {
  const os = {
    total: 120,
    forma_pagamento: "dinheiro",
    segunda_forma_pagamento: "pix",
    valor_segunda_forma: 30,
    avarias: { dados_pagamento: { entrada: 50, forma_pagamento_entrada: "pix" } },
  };
  // saldo 70 = 40 dinheiro + 30 pix
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "Entrada R$ 50,00 em PIX + R$ 40,00 em Dinheiro + R$ 30,00 em PIX");
  assert.deepEqual(lns(linhasFormasPagamentoOS(os, brl)), ["Entrada R$ 50,00 em PIX", "+ R$ 40,00 em Dinheiro", "+ R$ 30,00 em PIX"]);
  // Extrato: a composição segue só com o saldo (a entrada já tem linha própria lá).
  assert.equal(txt(composicaoFormasExtratoOS(os, brl)), "Dinheiro R$ 40,00 + PIX R$ 30,00");
  const soma = (fatiasRotuladasOS(os) ?? []).reduce((a, f) => a + f.valor, 0);
  assert.equal(soma, 70);
});

test("1ª forma vem de avarias.dados_pagamento.forma quando há 2ª forma (mesma regra do caixa)", () => {
  const os = {
    total: 100,
    forma_pagamento: "dinheiro",
    segunda_forma_pagamento: "pix",
    valor_segunda_forma: 40,
    avarias: { dados_pagamento: { forma: "debito" } },
  };
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "R$ 60,00 em Débito + R$ 40,00 em PIX");
});

test("formatador padrão = o das impressões", () => {
  const os = {
    total: 120, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 50,
    avarias: { dados_pagamento: { entrada: 20, forma_pagamento_entrada: "debito" } },
  };
  assert.equal(textoFormasPagamentoOS(os), textoFormasPagamentoOS(os, brl));
  assert.equal(composicaoFormasExtratoOS(os), composicaoFormasExtratoOS(os, brl));
});

// ── A prazo ─────────────────────────────────────────────────────────────────

test("a prazo: aparece como A Receber (1 forma, 2 formas e com entrada)", () => {
  assert.equal(textoFormasPagamentoOS({ total: 300, forma_pagamento: "a_prazo" }, brl), "A Receber");
  const os = { total: 300, forma_pagamento: "pix", segunda_forma_pagamento: "a_prazo", valor_segunda_forma: 100 };
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "R$ 200,00 em PIX + R$ 100,00 em A Receber");
  const os2 = { total: 300, forma_pagamento: "a_receber", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 100 };
  assert.equal(txt(textoFormasPagamentoOS(os2, brl)), "R$ 200,00 em A Receber + R$ 100,00 em Dinheiro");
  const os3 = { total: 300, forma_pagamento: "a_prazo", avarias: { dados_pagamento: { forma: "a_prazo", entrada: 100, forma_pagamento_entrada: "dinheiro" } } };
  assert.equal(txt(textoFormasPagamentoOS(os3, brl)), "Entrada R$ 100,00 em Dinheiro + R$ 200,00 em A Receber");
});

// ── Centavos ────────────────────────────────────────────────────────────────

test("centavos e milhar sem erro de ponto flutuante (a soma fecha ao centavo)", () => {
  const os = { total: 1234.57, forma_pagamento: "credito", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 0.1 };
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "R$ 1.234,47 em Crédito + R$ 0,10 em Dinheiro");
  const os2 = { total: "99.99", forma_pagamento: "pix", segunda_forma_pagamento: "debito", valor_segunda_forma: "33.33" };
  assert.equal(txt(textoFormasPagamentoOS(os2, brl)), "R$ 66,66 em PIX + R$ 33,33 em Débito");

  const comEntrada = {
    total: "99.99", forma_pagamento: "pix", segunda_forma_pagamento: "debito", valor_segunda_forma: "0.1",
    avarias: { dados_pagamento: { entrada: "33.33", forma_pagamento_entrada: "dinheiro" } },
  };
  const { valor, avisos } = comAvisos(() => textoFormasPagamentoOS(comEntrada, brl));
  assert.equal(txt(valor), "Entrada R$ 33,33 em Dinheiro + R$ 66,56 em PIX + R$ 0,10 em Débito");
  assert.equal(avisos.length, 0);

  // 0,1 + 0,2 (clássico do ponto flutuante) com 1 forma
  const os3 = { total: 0.3, forma_pagamento: "pix", avarias: { dados_pagamento: { entrada: 0.1, forma_pagamento_entrada: "dinheiro" } } };
  const r3 = comAvisos(() => textoFormasPagamentoOS(os3, brl));
  assert.equal(txt(r3.valor), "Entrada R$ 0,10 em Dinheiro + R$ 0,20 em PIX");
  assert.equal(r3.avisos.length, 0);
});

test("2ª forma maior que o saldo (dado incoerente): limitada ao saldo, nunca soma mais que a OS", () => {
  const os = { total: 100, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 150 };
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "R$ 0,00 em Dinheiro + R$ 100,00 em PIX");
});

// ── Forma desconhecida ──────────────────────────────────────────────────────

test("forma desconhecida: sai o código como está, inclusive na entrada", () => {
  const os = { total: 100, forma_pagamento: "boleto_x", segunda_forma_pagamento: "pix", valor_segunda_forma: 30 };
  assert.equal(txt(textoFormasPagamentoOS(os, brl)), "R$ 70,00 em boleto_x + R$ 30,00 em PIX");
  const semPrimeira = { total: 100, segunda_forma_pagamento: "pix", valor_segunda_forma: 30 };
  assert.equal(txt(textoFormasPagamentoOS(semPrimeira, brl)), "R$ 70,00 em Não informada + R$ 30,00 em PIX");
  const entradaEstranha = { total: 100, forma_pagamento: "pix", avarias: { dados_pagamento: { entrada: 10, forma_pagamento_entrada: "cheque_x" } } };
  assert.equal(txt(textoFormasPagamentoOS(entradaEstranha, brl)), "Entrada R$ 10,00 em cheque_x + R$ 90,00 em PIX");
});

// ── Extrato ─────────────────────────────────────────────────────────────────

test("Extrato: sufixo de parcelas por fatia só quando > 1", () => {
  const os = { total: 300, forma_pagamento: "credito_parcelado", segunda_forma_pagamento: "pix", valor_segunda_forma: 100 };
  assert.equal(txt(composicaoFormasExtratoOS(os, brl, { primeira: 3 })), "Crédito Parcelado R$ 200,00 em 3× + PIX R$ 100,00");
  assert.equal(txt(composicaoFormasExtratoOS(os, brl, { primeira: 1, segunda: null })), "Crédito Parcelado R$ 200,00 + PIX R$ 100,00");
  const os2 = { total: 300, forma_pagamento: "dinheiro", segunda_forma_pagamento: "credito_parcelado", valor_segunda_forma: 100 };
  assert.equal(txt(composicaoFormasExtratoOS(os2, brl, { segunda: "4" })), "Dinheiro R$ 200,00 + Crédito Parcelado R$ 100,00 em 4×");
});

// ── Pior caso de largura (cupom 80 mm / PDF térmico) ────────────────────────

test("pior caso de largura: no máximo 3 linhas, a mais longa com 41 caracteres", () => {
  // Medido no Chromium (scripts/os-pagamento-duplo-exibicao, OS longa-entrada): cabe em 80 mm.
  const os = {
    total: 199999.98,
    forma_pagamento: "credito_parcelado",
    segunda_forma_pagamento: "a_prazo",
    valor_segunda_forma: 49999.99,
    avarias: { dados_pagamento: { entrada: 99999.99, forma_pagamento_entrada: "credito_parcelado" } },
  };
  const linhas = lns(linhasFormasPagamentoOS(os, brl));
  assert.deepEqual(linhas, [
    "Entrada R$ 99.999,99 em Crédito Parcelado",
    "+ R$ 50.000,00 em Crédito Parcelado",
    "+ R$ 49.999,99 em A Receber",
  ]);
  for (const l of linhas) assert.ok(l.length <= 41, `linha longa: ${l} (${l.length})`);

  const semEntrada = { ...os, total: 99999.99, avarias: undefined };
  for (const l of linhasFormasPagamentoOS(semEntrada, brl)) assert.ok(l.length <= 35, `linha longa: ${l} (${l.length})`);
});
