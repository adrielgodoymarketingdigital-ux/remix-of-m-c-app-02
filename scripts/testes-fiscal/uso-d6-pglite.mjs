// Teste da migration D6 (contador de notas e limite) em PGlite.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/uso-d6-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, bancoCom, criarRunner, FUNC, lerMigration } from "./baseFiscalPglite.mjs";

const D4 = "20261229120000_fiscal_termos_d4.sql";
const D6 = "20261229130000_fiscal_uso_d6.sql";
const db = await bancoCom(D4);
const { teste, como, recusa, fim } = criarRunner(db);

const nota = (uid, criada, extra = {}) => {
  const e = { tipo: "nfse", status: "autorizada", ambiente: "producao", spedy_id: "x", incerto: false, ...extra };
  return db.query(
    "INSERT INTO public.notas_fiscais (user_id, tipo, status, ambiente, spedy_id, incerto, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [uid, e.tipo, e.status, e.ambiente, e.spedy_id, e.incerto, criada],
  );
};
const uso = async (uid, mes) =>
  (await como("service_role", null, "SELECT public.fiscal_uso_mes($1::uuid, $2::date) AS n", [uid, mes]))[0].n;
const limite = async (uid) => (await como("service_role", null, "SELECT public.fiscal_limite_da_loja($1::uuid) AS n", [uid]))[0].n;

await teste("migration aplica e é idempotente (duas vezes); padrão global = 50; nenhuma loja liberada nem chave ligada", async () => {
  await db.exec(lerMigration(D6));
  await db.exec(lerMigration(D6));
  const g = (await db.query("SELECT ligada, limite_padrao_notas_mes FROM public.fiscal_liberacao_global")).rows;
  assert.deepEqual(g, [{ ligada: false, limite_padrao_notas_mes: 50 }]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM public.fiscal_lojas_liberadas")).rows[0].n, 0);
});

await teste("mês em Brasília: 01/12 00:30 de Brasília (03:30 UTC) é dezembro; 30/11 23:30 de Brasília (01/12 02:30 UTC) é novembro", async () => {
  await nota(A, "2026-12-01T03:30:00Z");  // 01/12 00:30 BRT
  await nota(A, "2026-12-01T02:30:00Z");  // 30/11 23:30 BRT
  await nota(A, "2026-12-31T23:59:00Z");  // 31/12 20:59 BRT
  await nota(A, "2027-01-01T02:59:59Z");  // 31/12 23:59:59 BRT -> dezembro
  await nota(A, "2027-01-01T03:00:00Z");  // 01/01 00:00 BRT -> janeiro
  assert.equal(await uso(A, "2026-12-01"), 3);
  assert.equal(await uso(A, "2026-11-01"), 1);
  assert.equal(await uso(A, "2027-01-01"), 1);
  // Qualquer dia do mês serve como "mês".
  assert.equal(await uso(A, "2026-12-17"), 3);
});

await teste("regra conservadora: conta toda nota de produção (todos os status e tipos); homologação não conta", async () => {
  for (const status of ["processando", "rejeitada", "cancelada", "erro"]) await nota(B, "2026-12-10T12:00:00Z", { status, spedy_id: null });
  await nota(B, "2026-12-10T12:00:00Z", { tipo: "nfe" });
  await nota(B, "2026-12-10T12:00:00Z", { tipo: "nfce", incerto: true });
  await nota(B, "2026-12-10T12:00:00Z", { ambiente: "homologacao" });
  await nota(B, "2026-12-10T12:00:00Z", { ambiente: "homologacao", status: "autorizada" });
  assert.equal(await uso(B, "2026-12-01"), 6);
});

await teste("isolamento: uma loja não soma as notas da outra; usuário sem notas = 0; nulo = 0", async () => {
  assert.equal(await uso(FUNC, "2026-12-01"), 0);
  assert.equal(await uso(null, "2026-12-01"), 0);
  assert.equal(await uso(A, "2026-12-01"), 3);
});

await teste("mês padrão = mês atual de Brasília", async () => {
  const mes = (await db.query("SELECT public.fiscal_mes_brasilia(now()) AS m, date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date AS e")).rows[0];
  assert.equal(String(mes.m), String(mes.e));
  await nota(ADMIN, new Date().toISOString());
  assert.equal((await como("service_role", null, "SELECT public.fiscal_uso_mes($1::uuid) AS n", [ADMIN]))[0].n, 1);
});

await teste("fiscal_mes_brasilia na virada: 01/01 02:59 UTC ainda é dezembro", async () => {
  const r = (await db.query("SELECT public.fiscal_mes_brasilia('2027-01-01T02:59:00Z') AS a, public.fiscal_mes_brasilia('2027-01-01T03:00:00Z') AS b")).rows[0];
  assert.deepEqual([r.a.toISOString().slice(0, 10), r.b.toISOString().slice(0, 10)], ["2026-12-01", "2027-01-01"]);
});

await teste("limite: padrão 50; limite próprio da loja vence; nulo volta ao padrão; padrão alterado vale para quem não tem próprio", async () => {
  assert.equal(await limite(A), 50);
  await db.exec(`INSERT INTO public.fiscal_lojas_liberadas (user_id, liberada, limite_notas_mes) VALUES ('${A}', true, 120)`);
  assert.equal(await limite(A), 120);
  assert.equal(await limite(B), 50);
  await db.exec(`UPDATE public.fiscal_lojas_liberadas SET limite_notas_mes = NULL WHERE user_id = '${A}'`);
  assert.equal(await limite(A), 50);
  await db.exec("UPDATE public.fiscal_liberacao_global SET limite_padrao_notas_mes = 80");
  assert.equal(await limite(A), 80);
  assert.equal(await limite(B), 80);
  await db.exec("UPDATE public.fiscal_liberacao_global SET limite_padrao_notas_mes = 50");
});

await teste("limites fora da faixa (negativo, acima de 100000) recusados", async () => {
  await recusa(db.exec("UPDATE public.fiscal_liberacao_global SET limite_padrao_notas_mes = -1"), /check/i);
  await recusa(db.exec(`UPDATE public.fiscal_lojas_liberadas SET limite_notas_mes = 100001 WHERE user_id = '${A}'`), /check/i);
});

await teste("fiscal_uso_e_limite (Edge Function): só service_role", async () => {
  const r = await como("service_role", null, "SELECT * FROM public.fiscal_uso_e_limite($1::uuid)", [B]);
  assert.equal(r[0].usadas, 6);
  assert.equal(r[0].limite, 50);
  for (const papel of ["authenticated", "anon"]) {
    await recusa(como(papel, A, "SELECT * FROM public.fiscal_uso_e_limite($1::uuid)", [B]), /permission denied/);
    await recusa(como(papel, A, "SELECT public.fiscal_uso_mes($1::uuid)", [B]), /permission denied/);
    await recusa(como(papel, A, "SELECT public.fiscal_limite_da_loja($1::uuid)", [B]), /permission denied/);
  }
});

await teste("fiscal_meu_uso(): só de quem está logado; anon recusado", async () => {
  const meu = await como("authenticated", ADMIN, "SELECT * FROM public.fiscal_meu_uso()");
  assert.equal(meu[0].usadas, 1);
  const func = await como("authenticated", FUNC, "SELECT * FROM public.fiscal_meu_uso()");
  assert.equal(func[0].usadas, 0);
  assert.equal((await como("authenticated", null, "SELECT * FROM public.fiscal_meu_uso()")).length, 0);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_meu_uso()"), /permission denied/);
});

await teste("reaplicar a D6 não muda limites já configurados", async () => {
  await db.exec("UPDATE public.fiscal_liberacao_global SET limite_padrao_notas_mes = 70");
  await db.exec(`UPDATE public.fiscal_lojas_liberadas SET limite_notas_mes = 33 WHERE user_id = '${A}'`);
  await db.exec(lerMigration(D6));
  assert.equal((await db.query("SELECT limite_padrao_notas_mes AS n FROM public.fiscal_liberacao_global")).rows[0].n, 70);
  assert.equal(await limite(A), 33);
});

fim();
