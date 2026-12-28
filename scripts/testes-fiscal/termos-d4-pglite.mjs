// Teste da migration D4 (fiscal_aceites + _zerar_catalogo) em PGlite.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/termos-d4-pglite.mjs
// (mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16)
import assert from "node:assert/strict";
import { A, ADMIN, B, bancoCom, criarRunner, FUNC, lerMigration } from "./baseFiscalPglite.mjs";

const D4 = "20261229120000_fiscal_termos_d4.sql";
const H1 = "a".repeat(64);
const H2 = "b".repeat(64);
const db = await bancoCom();
const { teste, como, recusa, fim } = criarRunner(db);

const insereServico = (uid, versao, hash, extra = "") =>
  como("service_role", null, `INSERT INTO public.fiscal_aceites (user_id, versao, hash_sha256${extra ? ", user_agent" : ""}) VALUES ($1, $2, $3${extra ? ", $4" : ""}) RETURNING id`,
    extra ? [uid, versao, hash, extra] : [uid, versao, hash], true);

await teste("catálogo do 'Começar do zero' ANTES: sem as tabelas da Parte D", async () => {
  const r = await db.query("SELECT count(*)::int AS n FROM public._zerar_catalogo() WHERE tabela IN ('public.fiscal_lojas_liberadas','public.fiscal_aceites')");
  assert.equal(r.rows[0].n, 0);
});

let linhasAntes;
await teste("migration aplica e é idempotente (duas vezes)", async () => {
  linhasAntes = (await db.query("SELECT count(*)::int AS n FROM public._zerar_catalogo()")).rows[0].n;
  await db.exec(lerMigration(D4));
  await db.exec(lerMigration(D4));
});

await teste("_zerar_catalogo: +2 linhas MANTER (1071 liberação, 1072 aceites), sem ordem repetida, resto igual", async () => {
  const r = await db.query("SELECT ordem, lista, categoria, tabela, filtro FROM public._zerar_catalogo() WHERE ordem IN (1070, 1071, 1072) ORDER BY ordem");
  assert.deepEqual(r.rows.map((x) => [x.ordem, x.lista, x.tabela, x.filtro]), [
    [1070, "MANTER", "public.fiscal_uso_mensal", "user_id = $1"],
    [1071, "MANTER", "public.fiscal_lojas_liberadas", "user_id = $1"],
    [1072, "MANTER", "public.fiscal_aceites", "user_id = $1"],
  ]);
  const n = (await db.query("SELECT count(*)::int AS n, count(DISTINCT ordem)::int AS d FROM public._zerar_catalogo()")).rows[0];
  assert.deepEqual(n, { n: linhasAntes + 2, d: linhasAntes + 2 });
});

await teste("_zerar_catalogo continua fora do alcance do navegador", async () => {
  await recusa(como("authenticated", A, "SELECT * FROM public._zerar_catalogo()"), /permission denied/);
});

await teste("service_role (Edge Function) INSERE; navegador não insere", async () => {
  await insereServico(A, "v1-rascunho", H1, "Mozilla/5.0");
  await recusa(como("authenticated", A, "INSERT INTO public.fiscal_aceites (user_id, versao, hash_sha256) VALUES ($1, 'v1', $2)", [A, H1], true), /permission denied/);
  await recusa(como("anon", null, "INSERT INTO public.fiscal_aceites (user_id, versao, hash_sha256) VALUES ($1, 'v1', $2)", [A, H1], true), /permission denied/);
});

await teste("SEM UPDATE nem DELETE para ninguém do app (navegador e service_role)", async () => {
  for (const papel of ["authenticated", "service_role", "anon"]) {
    await recusa(como(papel, A, "UPDATE public.fiscal_aceites SET versao = 'x'", [], true), /permission denied/);
    await recusa(como(papel, A, "DELETE FROM public.fiscal_aceites", [], true), /permission denied/);
  }
  const n = (await db.query("SELECT count(*)::int AS n, min(versao) AS v FROM public.fiscal_aceites")).rows[0];
  assert.deepEqual(n, { n: 1, v: "v1-rascunho" });
});

await teste("UNIQUE (user_id, versao, hash): o mesmo aceite duas vezes é recusado (23505)", async () => {
  await recusa(insereServico(A, "v1-rascunho", H1), /duplicate key|uq_fiscal_aceites/);
  await insereServico(A, "v1-rascunho", H2); // texto diferente = novo aceite
  await insereServico(A, "v1", H2);
});

await teste("formato: hash precisa ser 64 hex minúsculos; versão 1..64; user_agent até 512", async () => {
  await recusa(insereServico(B, "v1", "ABC"), /check/i);
  await recusa(insereServico(B, "v1", "A".repeat(64)), /check/i);
  await recusa(insereServico(B, "", H1), /check/i);
  await recusa(insereServico(B, "x".repeat(65), H1), /check/i);
  await recusa(insereServico(B, "v1", H1, "u".repeat(513)), /check/i);
});

await teste("RLS: dono vê só os seus; outra loja e funcionário não veem; admin vê todos; anon nada", async () => {
  await insereServico(B, "v1-rascunho", H1);
  assert.equal((await como("authenticated", A, "SELECT * FROM public.fiscal_aceites")).length, 3);
  assert.ok((await como("authenticated", A, "SELECT user_id FROM public.fiscal_aceites")).every((r) => r.user_id === A));
  assert.equal((await como("authenticated", B, "SELECT * FROM public.fiscal_aceites")).length, 1);
  assert.equal((await como("authenticated", FUNC, "SELECT * FROM public.fiscal_aceites")).length, 0);
  assert.equal((await como("authenticated", ADMIN, "SELECT * FROM public.fiscal_aceites")).length, 4);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_aceites"), /permission denied/);
});

await teste("fiscal_meu_aceite_termos(): o ÚLTIMO aceite de quem está logado; nada de outro usuário", async () => {
  await db.exec(`UPDATE public.fiscal_aceites SET aceito_em = '2026-12-01' WHERE user_id = '${A}' AND hash_sha256 = '${H1}'`);
  await db.exec(`UPDATE public.fiscal_aceites SET aceito_em = '2026-12-20' WHERE user_id = '${A}' AND versao = 'v1'`);
  await db.exec(`UPDATE public.fiscal_aceites SET aceito_em = '2026-12-10' WHERE user_id = '${A}' AND versao = 'v1-rascunho' AND hash_sha256 = '${H2}'`);
  const a = await como("authenticated", A, "SELECT * FROM public.fiscal_meu_aceite_termos()");
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].versao, a[0].hash_sha256], ["v1", H2]);
  assert.equal((await como("authenticated", FUNC, "SELECT * FROM public.fiscal_meu_aceite_termos()")).length, 0);
  assert.equal((await como("authenticated", null, "SELECT * FROM public.fiscal_meu_aceite_termos()")).length, 0);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_meu_aceite_termos()"), /permission denied/);
});

await teste("excluir a conta (auth.users) leva os aceites junto (o CASCADE não depende de DELETE do app)", async () => {
  await db.exec(`DELETE FROM auth.users WHERE id = '${B}'`);
  const n = (await db.query(`SELECT count(*)::int AS n FROM public.fiscal_aceites WHERE user_id = '${B}'`)).rows[0].n;
  assert.equal(n, 0);
});

fim();
