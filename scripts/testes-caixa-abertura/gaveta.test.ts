// deno test --no-check --allow-read --config scripts/testes-caixa-relogio/deno.json scripts/testes-caixa-abertura/gaveta.test.ts
// useCaixa REAL contra a copia da regra da main, no mesmo banco falso. Dados ficticios, sem rede.
import assert from "node:assert/strict";
import { useCaixa } from "../../src/hooks/useCaixa.ts";
import { devolucaoPassaDaGaveta } from "../../src/lib/vendas/trocaPDV.ts";
import { useCaixa as useCaixaMain } from "../testes-caixa-relogio/referencia/useCaixaOrigemMain.ts";
import { ABRE, H, caixaAberto, fechar, instalarRelogio, lojaCompleta, preparar, venda } from "../testes-caixa-relogio/cenario.ts";

const DETALHE = { pix: 100, notas: 150.5, moedas: 12.35 };
const exemplo = (extra: Record<string, unknown> = {}) => ({
  caixas: [caixaAberto({ saldo_inicial: 262.85, ...extra })],
  vendas: [venda(ABRE + H, { total: 80 })],
});
async function gaveta(useHook: () => any, tabelas: Record<string, any[]>) {
  preparar({ tabelas });
  const restaurar = instalarRelogio(() => 0);
  try { return await useHook().estimarDinheiroNaGaveta("cx"); } finally { restaurar(); }
}

Deno.test("exemplo: Pix 100 + 162,85 em notas e moedas + venda de 80 = 242,85 (antes 342,85)", async () => {
  const t = exemplo({ saldo_inicial_detalhe: DETALHE });
  assert.equal(await gaveta(useCaixaMain, t), 342.85);
  assert.equal(await gaveta(useCaixa, t), 242.85);
  assert.equal((await fechar(useCaixa, { tabelas: t })).patch.saldo_final, 242.85);
});

Deno.test("alerta de devolucao usa o mesmo valor: 300 em dinheiro agora avisa", async () => {
  const t = exemplo({ saldo_inicial_detalhe: DETALHE });
  const avisa = (dinheiroNaGaveta: number, valorDevolucao: number) => devolucaoPassaDaGaveta({ valorDevolucao, forma: "dinheiro", dinheiroNaGaveta });
  assert.equal(avisa(await gaveta(useCaixaMain, t), 300), false);
  const nova = await gaveta(useCaixa, t);
  assert.deepEqual([avisa(nova, 300), avisa(nova, 242.85), avisa(nova, 242.86)], [true, false, true]);
});

for (const [nome, extra] of [["coluna ausente", {}], ["detalhe NULL", { saldo_inicial_detalhe: null }], ["separado sem Pix", { saldo_inicial_detalhe: { pix: 0, notas: 100, moedas: 0 } }]] as const) {
  Deno.test(`${nome}: fechamento e gaveta identicos aos da main, com todo tipo de lancamento`, async () => {
    const t = { ...lojaCompleta(), caixas: [caixaAberto(extra)] };
    assert.deepEqual((await fechar(useCaixa, { tabelas: t })).patch, (await fechar(useCaixaMain, { tabelas: t })).patch);
    assert.ok(Object.is(await gaveta(useCaixa, t), await gaveta(useCaixaMain, t)));
  });
}

Deno.test("com Pix separado: no fechamento completo so o saldo_final muda, e exatamente o Pix", async () => {
  const t = { ...lojaCompleta(), caixas: [caixaAberto({ saldo_inicial_detalhe: { pix: 40, notas: 60, moedas: 0 } })] };
  const { saldo_final: novo, ...resto } = (await fechar(useCaixa, { tabelas: t })).patch;
  const { saldo_final: antigo, ...restoMain } = (await fechar(useCaixaMain, { tabelas: t })).patch;
  assert.deepEqual(resto, restoMain);
  assert.equal(Math.round((antigo - novo) * 100), 4000);
});

Deno.test("saldo contado digitado a mao continua sendo gravado como veio", async () => {
  assert.equal((await fechar(useCaixa, { tabelas: exemplo({ saldo_inicial_detalhe: DETALHE }) }, 240)).patch.saldo_final, 240);
});
