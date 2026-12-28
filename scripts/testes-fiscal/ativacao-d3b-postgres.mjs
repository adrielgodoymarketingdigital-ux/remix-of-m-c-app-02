// Concorrência da ativação de produção (D3B) em Postgres REAL e descartável.
// Cada "clique" faz o mesmo que a Edge Function: iniciar -> marcar a criação ->
// criar a empresa (aqui só contada) -> gravar -> encerrar.
// Rodar: PG_BIN=... PG_DIR=... PGLITE_DIR=... node scripts/testes-fiscal/ativacao-d3b-postgres.mjs
import assert from "node:assert/strict";
import { ADMIN, BASE, criarRunner, lerMigration } from "./baseFiscalPglite.mjs";
import { CADASTRO, D3_BASE, D3_PAINEL, D3B_ATIVACAO, MIGRATIONS_ANTES, TABELAS_FISCAIS } from "./baseProducaoD3.mjs";
import { subirPostgres } from "./postgresDescartavel.mjs";

const CONEXOES = 20;
const { pg, cfg } = subirPostgres(55441);
const db = new pg.Client(cfg);
await db.connect();
await db.query(BASE);
await db.query(lerMigration("20261228120000_fiscal_liberacao_d1.sql"));
for (const m of MIGRATIONS_ANTES) await db.query(lerMigration(m));
await db.query(TABELAS_FISCAIS);
await db.query(CADASTRO);
for (const m of [D3_BASE, D3_PAINEL, D3B_ATIVACAO]) await db.query(lerMigration(m));
console.log((await db.query("SHOW server_version")).rows[0].server_version);

const cs = await Promise.all(Array.from({ length: CONEXOES }, async () => {
  const c = new pg.Client(cfg);
  await c.connect();
  await c.query("SET ROLE service_role");
  return c;
}));
const { teste, fim } = criarRunner({ exec: (s) => db.query(s) });
const conta = (r) => r.reduce((o, x) => ({ ...o, [x]: (o[x] ?? 0) + 1 }), {});
const id = (grupo, n) => `00000000-0000-0000-000${grupo}-${String(n).padStart(12, "0")}`;
const cnpj = (n) => String(n).padStart(14, "0");
const V2 = "v2:producao:aXY=:Y2lmcmE=";

for (let n = 1; n <= CONEXOES; n++) {
  await db.query("INSERT INTO auth.users (id) VALUES ($1)", [id(2, n)]);
  await db.query("INSERT INTO public.fiscal_config (id, user_id) VALUES ($1,$2)", [id(3, n), id(2, n)]);
  await db.query("INSERT INTO public.configuracoes_loja (user_id, cnpj) VALUES ($1,$2)", [id(2, n), cnpj(n)]);
}
// Liberadas pelo caminho de verdade: a RPC do admin, que congela o CNPJ.
await db.query("BEGIN");
await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [ADMIN]);
for (let n = 1; n <= CONEXOES; n++) await db.query("SELECT public.fiscal_admin_definir_producao_loja($1,'liberada')", [id(2, n)]);
await db.query("COMMIT");

const usadas = async () => (await db.query("SELECT public.fiscal_vagas_usadas() AS n")).rows[0].n;
/** Uma vaga livre de 30: a titular + 28 empresas. */
const preparar = async () => {
  await db.query("TRUNCATE public.fiscal_empresas_producao");
  await db.query(`INSERT INTO public.fiscal_empresas_producao (config_id, user_id, cnpj)
    SELECT gen_random_uuid(), gen_random_uuid(), lpad((9000 + n)::text, 14, '0') FROM generate_series(1, 28) n`);
  assert.equal(await usadas(), 29);
};
let criadas = 0;
async function clique(c, n) {
  const r = (await c.query("SELECT * FROM public.fiscal_producao_iniciar($1,$2,$3)", [id(2, n), id(3, n), cnpj(n)])).rows[0];
  if (r.resultado !== "criar") return r.resultado;
  const chave = [r.empresa_id, r.token];
  if (!(await c.query("SELECT public.fiscal_producao_criacao_iniciada($1,$2) AS ok", chave)).rows[0].ok) return "nao_marcou";
  criadas++; // POST /companies
  await new Promise((ok) => setTimeout(ok, 15));
  const gravou = (await c.query("SELECT public.fiscal_gravar_empresa_producao($1,$2,$3,$4) AS ok", [...chave, `emp-${criadas}`, V2])).rows[0].ok;
  await c.query("SELECT public.fiscal_producao_encerrar($1,$2)", chave);
  return gravou ? "criou" : "nao_gravou";
}
const rodada = (loja) => Promise.all(cs.map((c, i) => clique(c, loja ?? i + 1).catch((e) => `erro ${e.code}`)));

await teste("20 lojas na ÚLTIMA vaga -> 1 criação, 19 'sem_vaga', total 30 (10 rodadas)", async () => {
  for (let i = 0; i < 10; i++) {
    await preparar();
    criadas = 0;
    assert.deepEqual(conta(await rodada()), { criou: 1, sem_vaga: 19 });
    assert.equal(criadas, 1);
    assert.equal(await usadas(), 30);
  }
});
await teste("20 cliques da MESMA loja -> UMA criação; os outros esperam ou retomam (10 rodadas)", async () => {
  for (let i = 0; i < 10; i++) {
    await preparar();
    criadas = 0;
    const r = conta(await rodada(1));
    assert.equal(criadas, 1, JSON.stringify(r));
    assert.equal(r.criou, 1);
    assert.equal((r.em_andamento ?? 0) + (r.continuar ?? 0), 19, JSON.stringify(r));
    assert.equal(await usadas(), 30);
  }
});
await teste("a tentativa caiu depois de pedir a criação: 20 cliques -> nenhuma criação nova, todos 'incerta'", async () => {
  await preparar();
  const r = (await db.query("SELECT * FROM public.fiscal_producao_iniciar($1,$2,$3)", [id(2, 1), id(3, 1), cnpj(1)])).rows[0];
  await db.query("SELECT public.fiscal_producao_criacao_iniciada($1,$2)", [r.empresa_id, r.token]);
  await db.query("UPDATE public.fiscal_empresas_producao SET tentativa_ate = now() - interval '1 second' WHERE id = $1", [r.empresa_id]);
  criadas = 0;
  assert.deepEqual(conta(await rodada(1)), { incerta: 20 });
  assert.equal(criadas, 0);
});

// Contraprova: a MESMA função sem a trava da chave geral e com uma pausa antes de reservar.
await teste("CONTRAPROVA sem as travas: o teste pega (mais de uma criação ou erro de índice)", async () => {
  const def = async (f) => (await db.query("SELECT pg_get_functiondef($1::regprocedure) AS d", [f])).rows[0].d;
  const ini = await def("public.fiscal_producao_iniciar(uuid,uuid,text)");
  const res = await def("public.fiscal_reservar_vaga(uuid,uuid,text)");
  const semIni = ini.replaceAll(" FOR UPDATE", "");
  const semRes = res.replace(" FOR UPDATE", "").replace("  INSERT INTO public.fiscal_empresas_producao", "  PERFORM pg_sleep(0.05);\n  INSERT INTO public.fiscal_empresas_producao");
  assert.notEqual(semIni, ini);
  assert.notEqual(semRes, res);
  await db.query(semIni);
  await db.query(semRes);
  await preparar();
  criadas = 0;
  const r = conta(await rodada());
  console.log(`     sem trava: ${JSON.stringify(r)}, ${criadas} criações, total ${await usadas()} de 30`);
  assert.ok(criadas > 1 && (await usadas()) > 30);
});

await Promise.all(cs.map((c) => c.end()));
await db.end();
fim();
