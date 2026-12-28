// Teste da migration da franquia (D3B) em PGlite: rejeitada não conta; volta à regra antiga.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/franquia-d3b-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, bancoCom, criarRunner, lerMigration } from "./baseFiscalPglite.mjs";
import { MIGRATIONS_ANTES } from "./baseProducaoD3.mjs";

const sql = lerMigration("20261231130000_fiscal_franquia_d3b.sql");
const db = await bancoCom(...MIGRATIONS_ANTES);
const { teste, como, recusa, fim } = criarRunner(db);
const uso = async (uid) => (await como("service_role", null, "SELECT public.fiscal_uso_mes($1::uuid, '2026-12-01'::date) AS n", [uid]))[0].n;
const notas = async () => (await db.query("SELECT * FROM public.notas_fiscais ORDER BY id")).rows;

// [ambiente, status, tem id na Spedy, conta na regra nova]
const CASOS = ["homologacao", "producao"].flatMap((amb) =>
  ["autorizada", "cancelada", "processando", "rejeitada", "erro"].flatMap((st) =>
    [true, false].map((id) => [amb, st, id, amb === "producao" && (["autorizada", "cancelada", "processando"].includes(st) || (st === "erro" && id))])));
for (const uid of [A, ADMIN]) for (const [amb, st, id] of CASOS) {
  await db.query("INSERT INTO public.notas_fiscais (user_id, tipo, status, ambiente, spedy_id, created_at) VALUES ($1,'nfse',$2,$3,$4,'2026-12-10')", [uid, st, amb, id ? "x" : null]);
}
const antes = await notas();

await teste("arquivo: BEGIN/COMMIT, sem DROP, sem DELETE e só UMA função trocada", () => {
  const corpo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(corpo, /^\s*BEGIN;[\s\S]*COMMIT;\s*$/);
  assert.doesNotMatch(corpo, /\b(DROP|DELETE|TRUNCATE|UPDATE|INSERT|ALTER)\b/i);
  assert.equal(corpo.match(/CREATE OR REPLACE FUNCTION/g).length, 1);
});
await teste("antes: conta as 10 de produção", async () => assert.deepEqual([await uso(A), await uso(ADMIN)], [10, 10]));
await teste("depois (duas vezes): cada combinação de ambiente, status e id; nenhuma nota alterada", async () => {
  await db.exec(sql);
  await db.exec(sql);
  assert.deepEqual([await uso(A), await uso(ADMIN)], [7, 7]);
  for (const [amb, st, id, conta] of CASOS) {
    const r = await db.query("SELECT public.fiscal_nota_conta_franquia(n) AS c FROM public.notas_fiscais n WHERE user_id=$1 AND ambiente=$2 AND status=$3 AND (spedy_id IS NOT NULL)=$4", [A, amb, st, id]);
    assert.deepEqual(r.rows, [{ c: conta }], `${amb} ${st} ${id}`);
  }
  assert.deepEqual(await notas(), antes);
});
await teste("continua fechada para o navegador", async () => {
  for (const p of ["anon", "authenticated"]) await recusa(como(p, A, "SELECT public.fiscal_nota_conta_franquia(NULL)"), /permission denied/);
});
await teste("o comando do cabeçalho restaura a regra antiga, com as mesmas permissões", async () => {
  const volta = /--   (CREATE OR REPLACE FUNCTION[\s\S]*?\$\$;)/.exec(sql)[1].replace(/\n--/g, "\n");
  await db.exec(volta);
  assert.equal(await uso(A), 10);
  await recusa(como("authenticated", A, "SELECT public.fiscal_nota_conta_franquia(NULL)"), /permission denied/);
});
fim();
