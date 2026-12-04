// deno test -A --no-check --node-modules-dir=none src/lib/equipe/paginarLista.test.ts
// Paginação do Histórico de OS no Perfil de Desempenho do funcionário.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paginarLista } from "./paginarLista.ts";

const numeros = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test("lista vazia: 1 página, sem itens, posições zeradas", () => {
  for (const tamanho of [20, 50, "todas"] as const) {
    const r = paginarLista([], 1, tamanho);
    assert.deepEqual(r, { itens: [], pagina: 1, totalPaginas: 1, totalItens: 0, inicio: 0, fim: 0 });
  }
});

test("menos de uma página: tudo na página 1", () => {
  const r = paginarLista(numeros(7), 1, 20);
  assert.deepEqual(r.itens, numeros(7));
  assert.equal(r.totalPaginas, 1);
  assert.equal(r.inicio, 1);
  assert.equal(r.fim, 7);
});

test("exatamente uma página: não cria página 2 vazia", () => {
  const r = paginarLista(numeros(20), 1, 20);
  assert.equal(r.totalPaginas, 1);
  assert.equal(r.itens.length, 20);
  assert.equal(paginarLista(numeros(50), 2, 50).pagina, 1);
});

test("várias páginas: recorte, última página parcial e posições", () => {
  const lista = numeros(57);
  const p1 = paginarLista(lista, 1, 20);
  assert.deepEqual(p1.itens, numeros(20));
  assert.equal(p1.totalPaginas, 3);
  const p2 = paginarLista(lista, 2, 20);
  assert.deepEqual(p2.itens, numeros(40).slice(20));
  assert.equal(p2.inicio, 21);
  assert.equal(p2.fim, 40);
  const p3 = paginarLista(lista, 3, 20);
  assert.deepEqual(p3.itens, [41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57]);
  assert.equal(p3.inicio, 41);
  assert.equal(p3.fim, 57);
  const p50 = paginarLista(lista, 2, 50);
  assert.equal(p50.totalPaginas, 2);
  assert.deepEqual(p50.itens, [51, 52, 53, 54, 55, 56, 57]);
});

test("Todas: uma página só com a lista inteira, qualquer página pedida", () => {
  const lista = numeros(137);
  for (const pagina of [1, 2, 99]) {
    const r = paginarLista(lista, pagina, "todas");
    assert.equal(r.pagina, 1);
    assert.equal(r.totalPaginas, 1);
    assert.deepEqual(r.itens, lista);
    assert.equal(r.inicio, 1);
    assert.equal(r.fim, 137);
  }
});

test("página fora do intervalo depois de filtrar vai para a última válida", () => {
  // Estava na página 3 de 57 OS; o filtro deixou 25 → só 2 páginas.
  const r = paginarLista(numeros(25), 3, 20);
  assert.equal(r.pagina, 2);
  assert.deepEqual(r.itens, [21, 22, 23, 24, 25]);
  // Filtro zerou a lista.
  assert.equal(paginarLista([], 3, 20).pagina, 1);
  // Página 0, negativa ou inválida vira a 1.
  assert.equal(paginarLista(numeros(30), 0, 20).pagina, 1);
  assert.equal(paginarLista(numeros(30), -4, 20).pagina, 1);
  assert.equal(paginarLista(numeros(30), Number.NaN, 20).pagina, 1);
});

test("não altera a lista original", () => {
  const lista = numeros(30);
  const copia = [...lista];
  paginarLista(lista, 2, 20);
  assert.deepEqual(lista, copia);
});
