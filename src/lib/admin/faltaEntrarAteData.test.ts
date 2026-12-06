// deno test -A --no-check src/lib/admin/faltaEntrarAteData.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { diaBrasilia, faltaEntrarAte, limitesDoMes } from "./faltaEntrarAteData.ts";

const item = (user_id: string, data_vencimento: string, valor_mensal: number) => ({
  user_id,
  data_vencimento,
  valor_mensal,
});

const HOJE = new Date("2026-12-06T15:00:00-03:00");

const LISTA = [
  item("a", "2026-12-03T12:00:00Z", 49.9), // vencido (antes de hoje)
  item("b", "2026-12-10T12:00:00Z", 79.9),
  item("c", "2026-12-19T23:30:00-03:00", 99.9), // dia 19 em Brasília (20 em UTC)
  item("d", "2026-12-20T01:00:00Z", 39.9), // dia 19 às 22h em Brasília
  item("e", "2026-12-20T12:00:00Z", 59.9),
  item("f", "2026-12-31T23:00:00Z", 29.9),
];

test("diaBrasilia usa o fuso de São Paulo", () => {
  assert.equal(diaBrasilia("2026-12-20T01:00:00Z"), "2026-12-19");
  assert.equal(diaBrasilia("2026-12-20T03:00:00Z"), "2026-12-20");
  assert.equal(diaBrasilia("lixo"), null);
});

test("sem data limite soma a lista toda", () => {
  const r = faltaEntrarAte(LISTA, null, HOJE);
  assert.equal(r.quantidade, 6);
  assert.equal(r.total, 359.4);
  assert.equal(r.vencidos, 1);
});

test("até o dia 19 inclui o dia 19 inteiro de Brasília", () => {
  const r = faltaEntrarAte(LISTA, "2026-12-19", HOJE);
  assert.deepEqual(r.itens.map((i) => i.user_id), ["a", "b", "c", "d"]);
  assert.equal(r.total, 269.6);
  assert.equal(r.vencidos, 1);
});

test("data antes de todos os vencimentos dá zero", () => {
  const r = faltaEntrarAte(LISTA, "2026-12-01", HOJE);
  assert.equal(r.quantidade, 0);
  assert.equal(r.total, 0);
});

test("vencimento inválido continua contando como pendente", () => {
  const r = faltaEntrarAte([item("x", "", 10)], "2026-12-05", HOJE);
  assert.equal(r.quantidade, 1);
  assert.equal(r.vencidos, 0);
});

test("limitesDoMes", () => {
  assert.deepEqual(limitesDoMes("2026-12"), { primeiro: "2026-12-01", ultimo: "2026-12-31" });
  assert.deepEqual(limitesDoMes("2028-02"), { primeiro: "2028-02-01", ultimo: "2028-02-29" });
  assert.equal(limitesDoMes("2026-13"), null);
});
