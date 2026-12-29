// TZ=UTC node --test scripts/testes-historico-item/*.test.ts   (rodar também com TZ=America/Sao_Paulo e Asia/Tokyo)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  melhorDiaDaSemana,
  rankingItens,
  resumoDoPeriodo,
  separarVendasRealizadas,
  vendasPorDiaDaSemana,
  type LinhaVendaItem,
} from "../../src/lib/vendas/vendasRealizadas.core.ts";
import { periodoDaOpcao } from "../../src/lib/vendas/periodosVendas.ts";

let seq = 0;
const linha = (p: Partial<LinhaVendaItem> = {}): LinhaVendaItem => ({
  id: `v${String(++seq).padStart(4, "0")}`, data: "2026-12-10T15:00:00Z", quantidade: 1, total: 100, custo_unitario: 60,
  forma_pagamento: "pix", recebido: true, cancelada: false, grupo_venda: `g${seq}`, observacoes: "Item", ...p,
});
const produto = (id: string, p: Partial<LinhaVendaItem> = {}) => linha({ produto_id: id, produtos: { nome: `Produto ${id}` }, ...p });
const peca = (id: string, p: Partial<LinhaVendaItem> = {}) => linha({ peca_id: id, pecas: { nome: `Peça ${id}` }, ...p });
const parcelas3x = (id: string) =>
  [1, 2, 3].map((n) => produto(id, { grupo_venda: "g3x", forma_pagamento: "a_receber", recebido: false, parcela_numero: n, total_parcelas: 3, quantidade: 2, total: 100, custo_unitario: 20 }));
const vendasDe = (l: LinhaVendaItem[]) => separarVendasRealizadas(l).vendas;
const ids = (l: { id: string }[]) => l.map((i) => i.id);

test("ranking: produto e peça misturados, com nome, valor, lucro e última venda; aparelho fora", () => {
  const r = rankingItens(vendasDe([
    produto("a"), peca("x", { quantidade: 3, total: 90, custo_unitario: 10, data: "2026-12-11T15:00:00Z" }), peca("x", { data: "2026-12-02T15:00:00Z" }),
    linha({ dispositivo_id: "d", total: 5000 }),
  ]));
  assert.deepEqual(r, [
    { id: "x", tipo: "peca", nome: "Peça x", unidades: 4, valor: 190, lucro: 100, ultima: "2026-12-11T15:00:00Z" },
    { id: "a", tipo: "produto", nome: "Produto a", unidades: 1, valor: 100, lucro: 40, ultima: "2026-12-10T15:00:00Z" },
  ]);
});

test("ranking: produto e peça com o mesmo id não se somam", () => {
  assert.equal(rankingItens(vendasDe([produto("a"), peca("a")])).length, 2);
});

test("ranking: empate em unidades → valor; empate total → id; limite", () => {
  const v = vendasDe([produto("c"), produto("b"), peca("x", { total: 300 })]);
  assert.deepEqual(ids(rankingItens(v)), ["x", "b", "c"]);
  assert.deepEqual(ids(rankingItens(v, { limite: 1 })), ["x"]);
});

test("ranking: filtro por tipo", () => {
  const v = vendasDe([produto("a"), peca("x")]);
  assert.deepEqual(ids(rankingItens(v, { tipo: "produto" })), ["a"]);
  assert.deepEqual(ids(rankingItens(v, { tipo: "peca" })), ["x"]);
  assert.equal(rankingItens(v, { tipo: "todos" }).length, 2);
});

test("ranking: busca sem acento nem maiúscula, por palavras em qualquer ordem", () => {
  const v = vendasDe([produto("a", { produtos: { nome: "Película  3D iPhone" } }), peca("x", { pecas: { nome: "Conector" } }), produto("s", { produtos: null })]);
  for (const busca of ["pelicula", "PELÍCULA", "iphone 3d", " peli "]) assert.deepEqual(ids(rankingItens(v, { busca })), ["a"]);
  assert.equal(rankingItens(v, { busca: "xyz" }).length, 0);
  assert.equal(rankingItens(v, { busca: "  " }).length, 3);
});

test("ranking: por valor e por lucro (prejuízo antes de sem custo)", () => {
  const v = vendasDe([
    produto("a", { quantidade: 5, total: 100, custo_unitario: 30 }), // lucro -50
    produto("b", { total: 900, custo_unitario: null }), // sem custo
    peca("x", { total: 200, custo_unitario: 20 }), // lucro 180
  ]);
  assert.deepEqual(ids(rankingItens(v, { ordenarPor: "unidades" })), ["a", "b", "x"]);
  assert.deepEqual(ids(rankingItens(v, { ordenarPor: "valor" })), ["b", "x", "a"]);
  const lucro = rankingItens(v, { ordenarPor: "lucro" });
  assert.deepEqual(lucro.map((i) => [i.id, i.lucro]), [["x", 180], ["a", -50], ["b", null]]);
});

test("3x conta uma vez; cancelada, apagada, 2ª forma e uso em OS ficam fora do ranking e do resumo", () => {
  const v = vendasDe([
    ...parcelas3x("a"),
    produto("a", { cancelada: true }), produto("a", { deleted_at: "2026-12-11T00:00:00Z" }),
    produto("a", { observacoes: "pagamento_duplo_secundario" }),
    produto("a", { observacoes: "Peça/Produto utilizado na OS 000123" }), peca("x", { observacoes: "Peça/Produto utilizado na OS 000123" }),
  ]);
  const r = rankingItens(v);
  assert.deepEqual(r.map((i) => [i.id, i.unidades, i.valor, i.lucro]), [["a", 2, 300, 180]]);
  assert.deepEqual(resumoDoPeriodo(v), { total: 300, vendas: 1, ticketMedio: 300, unidades: 2 });
});

test("resumo: carrinho com vários itens é uma venda; aparelho entra; ticket arredondado", () => {
  const v = vendasDe([
    produto("a", { grupo_venda: "g", total: 10 }), peca("x", { grupo_venda: "g", total: 20 }),
    linha({ dispositivo_id: "d", total: 1000 }), produto("a", { grupo_venda: null, total: 70 }),
  ]);
  assert.deepEqual(resumoDoPeriodo(v), { total: 1100, vendas: 3, ticketMedio: 366.67, unidades: 4 });
});

test("resumo sem vendas: ticket médio 0, sem divisão por zero", () => {
  assert.deepEqual(resumoDoPeriodo([]), { total: 0, vendas: 0, ticketMedio: 0, unidades: 0 });
});

test("dias da semana somam o mesmo que o resumo; 22h de sábado em Brasília é sábado, com peça e aparelho", () => {
  const v = vendasDe([peca("x", { data: "2026-12-13T01:00:00Z", total: 500 }), linha({ dispositivo_id: "d", data: "2026-12-13T03:00:00Z" }), ...parcelas3x("a")]);
  const dias = vendasPorDiaDaSemana(v);
  assert.deepEqual([dias[5].valor, dias[6].valor], [500, 100]);
  assert.equal(melhorDiaDaSemana(dias), 5);
  const r = resumoDoPeriodo(v);
  assert.equal(dias.reduce((s, d) => s + d.valor, 0), r.total);
  assert.equal(dias.reduce((s, d) => s + d.quantidade, 0), r.vendas);
});

test("períodos: mês anterior ao selecionado (vira o ano, fevereiro bissexto) e últimos N dias com hoje", () => {
  const mes = (inicio: string, fim: string) => ({ inicio, fim });
  const hoje = "2026-12-29";
  const dez = mes("2026-12-01", "2026-12-31");
  assert.deepEqual(periodoDaOpcao("mesSelecionado", dez, hoje), dez);
  assert.deepEqual(periodoDaOpcao("mesAnterior", dez, hoje), mes("2026-11-01", "2026-11-30"));
  assert.deepEqual(periodoDaOpcao("mesAnterior", mes("2026-01-01", "2026-01-31"), hoje), mes("2025-12-01", "2025-12-31"));
  assert.deepEqual(periodoDaOpcao("mesAnterior", mes("2028-03-01", "2028-03-31"), hoje), mes("2028-02-01", "2028-02-29"));
  assert.deepEqual(periodoDaOpcao("ultimos7", dez, hoje), mes("2026-12-23", hoje));
  assert.deepEqual(periodoDaOpcao("ultimos30", dez, hoje), mes("2026-11-30", hoje));
  assert.deepEqual(periodoDaOpcao("ultimos90", dez, "2027-01-05"), mes("2026-10-08", "2027-01-05"));
});
