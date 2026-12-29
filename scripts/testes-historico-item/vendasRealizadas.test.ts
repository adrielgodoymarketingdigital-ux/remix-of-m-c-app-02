// TZ=UTC node --test scripts/testes-historico-item/*.test.ts   (rodar também com TZ=America/Sao_Paulo e Asia/Tokyo)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  melhorDiaDaSemana,
  rankingProdutos,
  resumirVendasItem,
  separarVendasRealizadas,
  vendasPorDiaDaSemana,
  type LinhaVendaItem,
} from "../../src/lib/vendas/vendasRealizadas.core.ts";

let seq = 0;
const linha = (p: Partial<LinhaVendaItem> = {}): LinhaVendaItem => ({
  id: `v${String(++seq).padStart(4, "0")}`,
  data: "2026-12-10T15:00:00Z",
  produto_id: "p1",
  cliente_id: "c1",
  quantidade: 1,
  total: 100,
  custo_unitario: 60,
  forma_pagamento: "pix",
  recebido: true,
  cancelada: false,
  grupo_venda: `g${seq}`,
  observacoes: "Capinha",
  ...p,
});
/** Como o PDV grava 3x a receber: quantidade CHEIA em cada linha, total e custo divididos. */
const parcelas3x = (p: Partial<LinhaVendaItem> = {}) =>
  [1, 2, 3].map((n) => linha({ grupo_venda: "g3x", forma_pagamento: "a_receber", recebido: false, parcela_numero: n, total_parcelas: 3, quantidade: 2, total: 100, custo_unitario: 20, ...p }));

const vendasDe = (l: LinhaVendaItem[]) => separarVendasRealizadas(l).vendas;
const resumo = (l: LinhaVendaItem[]) => resumirVendasItem(vendasDe(l));

test("venda simples, com desconto", () => {
  const r = resumo([linha({ quantidade: 2, total: 200, valor_desconto_manual: 15, valor_desconto_cupom: 5 })]);
  assert.deepEqual([r.unidades, r.valor, r.lucro], [2, 180, 60]);
});

test("parcelada 3x: uma venda, quantidade uma vez, valor = soma das parcelas", () => {
  const v = vendasDe(parcelas3x());
  assert.equal(v.length, 1);
  assert.deepEqual([v[0].quantidade, v[0].valor, v[0].custo, v[0].parcelas], [2, 300, 120, 3]);
});

test("parcelada 3x com uma parcela cancelada (a 2 ou a 1): soma as ativas, quantidade uma vez", () => {
  for (const i of [0, 1]) {
    const l = parcelas3x();
    l[i].cancelada = true;
    const r = resumo(l);
    assert.deepEqual([r.unidades, r.valor], [2, 200]);
  }
});

test("dois itens diferentes parcelados no mesmo carrinho não se misturam", () => {
  assert.equal(vendasDe([...parcelas3x(), ...parcelas3x({ produto_id: "p2" })]).length, 2);
});

test("mesmo produto em duas linhas do carrinho, parcelado: soma as duas quantidades", () => {
  const r = resumo([...parcelas3x(), ...parcelas3x({ quantidade: 1 })]);
  assert.equal(r.unidades, 3);
});

test("parcelada antiga em outra forma: parcela 1 vezes o total, como a tela de Vendas", () => {
  const l = [1, 2, 3].map((n) => linha({ forma_pagamento: "credito", grupo_venda: "gc", parcela_numero: n, total_parcelas: 3, total: 50 }));
  const v = vendasDe(l);
  assert.deepEqual([v.length, v[0].valor, v[0].quantidade], [1, 150, 1]);
});

test("cancelada e apagada ficam fora", () => {
  const r = resumo([linha({ cancelada: true }), linha({ deleted_at: "2026-12-11T00:00:00Z" })]);
  assert.deepEqual([r.unidades, r.valor, r.lucro, r.primeira, r.ultima], [0, 0, null, null, null]);
});

test("cancelada nula (venda antiga) conta", () => {
  assert.equal(resumo([linha({ cancelada: null })]).unidades, 1);
});

test("pagamento duplo: só a linha principal, à vista ou com a 2ª forma a receber", () => {
  for (const segunda of ["dinheiro", "a_receber"]) {
    const g = { grupo_venda: "gd" };
    const r = resumo([
      linha({ ...g, total: 100, segunda_forma_pagamento: segunda, valor_segunda_forma: 40 }),
      linha({ ...g, total: 40, custo_unitario: 0, forma_pagamento: segunda, observacoes: "pagamento_duplo_secundario" }),
    ]);
    assert.deepEqual([r.unidades, r.valor, r.lucro], [1, 100, 40]);
  }
});

test("sem cliente: conta e devolve clienteId nulo", () => {
  assert.equal(vendasDe([linha({ cliente_id: null })])[0].clienteId, null);
});

test("sem custo (nulo ou 0): lucro nulo; misturado, soma só as que têm custo", () => {
  assert.equal(resumo([linha({ custo_unitario: null }), linha({ custo_unitario: 0 })]).lucro, null);
  const r = resumo([linha({ custo_unitario: null }), linha()]);
  assert.deepEqual([r.lucro, r.vendasSemCusto, r.valor], [40, 1, 200]);
});

test("item usado em OS fica separado, com o número da OS", () => {
  const { vendas, usosEmOS } = separarVendasRealizadas([linha(), linha({ observacoes: "Peça/Produto utilizado na OS 000123" })]);
  assert.deepEqual([vendas.length, usosEmOS.length, usosEmOS[0].numeroOS], [1, 1, "000123"]);
});

test("ordem: mais recente primeiro; primeira e última datas", () => {
  const datas = ["2026-12-01T10:00:00Z", "2026-12-20T10:00:00Z", "2026-12-05T10:00:00+00:00"];
  const l = datas.map((data) => linha({ data }));
  assert.deepEqual(vendasDe(l).map((v) => v.data), [datas[1], datas[2], datas[0]]);
  const r = resumo(l);
  assert.deepEqual([r.primeira, r.ultima], [datas[0], datas[1]]);
});

test("dia da semana em Brasília: 22h de sábado não vira domingo; 0h de domingo é domingo", () => {
  // 12/12/2026 é sábado; 22h em Brasília = 01:00 UTC de domingo.
  const p = vendasPorDiaDaSemana(vendasDe([linha({ data: "2026-12-13T01:00:00Z" }), linha({ data: "2026-12-13T03:00:00Z", total: 30 })]));
  assert.deepEqual([p[5].valor, p[6].valor], [100, 30]);
  assert.equal(melhorDiaDaSemana(p), 5);
});

test("dia da semana: carrinho com 3 itens é uma venda; sem vendas não há melhor dia", () => {
  // 10/12/2026 é quinta.
  const p = vendasPorDiaDaSemana(vendasDe(["p1", "p2", "p3"].map((produto_id) => linha({ grupo_venda: "g", produto_id }))));
  assert.deepEqual(p[3], { dia: 3, valor: 300, quantidade: 1 });
  assert.equal(melhorDiaDaSemana(vendasPorDiaDaSemana([])), null);
});

test("ranking: por unidades, empate por valor, só produtos, no máximo 5", () => {
  const l = [
    linha({ produto_id: "a", quantidade: 1, total: 500 }),
    linha({ produto_id: "b", quantidade: 5, total: 50 }),
    linha({ produto_id: "c", quantidade: 1, total: 900 }),
    linha({ produto_id: null, peca_id: "x", quantidade: 99 }),
    ...parcelas3x({ produto_id: "d" }),
    linha({ produto_id: "e", total: 2 }),
    linha({ produto_id: "f", total: 1 }),
  ];
  const r = rankingProdutos(vendasDe(l));
  assert.deepEqual(r.map((i) => [i.produtoId, i.unidades]), [["b", 5], ["d", 2], ["c", 1], ["a", 1], ["e", 1]]);
});
