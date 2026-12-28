// Concorrência das vagas de produção (D3) em Postgres REAL e descartável.
// Sobe um servidor próprio em pasta temporária, só em 127.0.0.1, e apaga no fim:
// não aceita endereço de banco, então não tem como atingir o Supabase.
// Rodar: PG_BIN=/caminho/postgres17/bin PG_DIR=/pasta/com/node_modules/pg \
//        PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/vagas-d3-postgres.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { BASE, criarRunner, lerMigration } from "./baseFiscalPglite.mjs";
import { D3_BASE, D3_PAINEL, MIGRATIONS_ANTES, TABELAS_FISCAIS } from "./baseProducaoD3.mjs";

const pg = createRequire(join(resolve(process.env.PG_DIR ?? "."), "noop.js"))("pg");
const bin = (n) => join(process.env.PG_BIN ?? "", n);
const pasta = mkdtempSync(join(tmpdir(), "vagas-d3-"));
const porta = 55440;
const CONEXOES = 20;
const cfg = { host: "127.0.0.1", port: porta, user: "postgres", database: "postgres" };
execFileSync(bin("initdb"), ["-D", pasta, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
execFileSync(bin("pg_ctl"), ["-D", pasta, "-w", "-o", `-p ${porta} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`, "-l", join(pasta, "log"), "start"], { stdio: "ignore" });
process.on("exit", () => {
  try { execFileSync(bin("pg_ctl"), ["-D", pasta, "-m", "immediate", "stop"], { stdio: "ignore" }); } catch { /* já parou */ }
  rmSync(pasta, { recursive: true, force: true });
});

const db = new pg.Client(cfg);
await db.connect();
await db.query(BASE);
await db.query(lerMigration("20261228120000_fiscal_liberacao_d1.sql"));
for (const m of MIGRATIONS_ANTES) await db.query(lerMigration(m));
await db.query(TABELAS_FISCAIS);
await db.query(lerMigration(D3_BASE));
await db.query(lerMigration(D3_PAINEL));
console.log((await db.query("SHOW server_version")).rows[0].server_version);

const cs = await Promise.all(Array.from({ length: CONEXOES }, async () => {
  const c = new pg.Client(cfg);
  await c.connect();
  await c.query("SET ROLE service_role");
  return c;
}));
const { teste, fim } = criarRunner({ exec: (s) => db.query(s) });
const conta = (r) => r.reduce((o, x) => ({ ...o, [x]: (o[x] ?? 0) + 1 }), {});

// Uma loja por conexão + 28 empresas ocupando vaga (com a titular: 29 de 30).
await db.query(`INSERT INTO auth.users (id) SELECT ('00000000-0000-0000-0002-' || lpad(n::text, 12, '0'))::uuid FROM generate_series(1, ${CONEXOES}) n`);
await db.query(`INSERT INTO public.fiscal_config (id, user_id) SELECT ('00000000-0000-0000-0003-' || lpad(n::text, 12, '0'))::uuid,
  ('00000000-0000-0000-0002-' || lpad(n::text, 12, '0'))::uuid FROM generate_series(1, ${CONEXOES}) n`);
const id = (grupo, n) => `00000000-0000-0000-000${grupo}-${String(n).padStart(12, "0")}`;
const cnpj = (n) => String(n).padStart(14, "0");
const preparar = async () => {
  await db.query("TRUNCATE public.fiscal_empresas_producao");
  await db.query(`INSERT INTO public.fiscal_empresas_producao (config_id, user_id, cnpj)
    SELECT gen_random_uuid(), gen_random_uuid(), lpad((9000 + n)::text, 14, '0') FROM generate_series(1, 28) n`);
  assert.equal((await db.query("SELECT public.fiscal_vagas_usadas() AS n")).rows[0].n, 29);
};
const disparar = (loja) => Promise.all(cs.map((c, i) => {
  const n = loja ?? i + 1;
  return c.query("SELECT resultado FROM public.fiscal_reservar_vaga($1,$2,$3)", [id(2, n), id(3, n), cnpj(n)])
    .then((r) => r.rows[0].resultado, (e) => `erro ${e.code}`);
}));
const usadas = async () => (await db.query("SELECT public.fiscal_vagas_usadas() AS n")).rows[0].n;

await teste("COM a trava: 20 lojas, 1 vaga -> 1 entra, 19 'sem_vaga', total 30 (10 rodadas)", async () => {
  for (let i = 0; i < 10; i++) {
    await preparar();
    assert.deepEqual(conta(await disparar()), { reservada: 1, sem_vaga: 19 });
    assert.equal(await usadas(), 30);
  }
});
await teste("COM a trava: mesma loja, 20 cliques -> 1 reserva, 19 'ja_existe', nenhum erro", async () => {
  await preparar();
  assert.deepEqual(conta(await disparar(1)), { reservada: 1, ja_existe: 19 });
  assert.equal(await usadas(), 30);
});
await teste("senha: 20 tentativas ao mesmo tempo na mesma loja -> só 5 passam", async () => {
  const r = await Promise.all(cs.map((c) => c.query("SELECT permitido FROM public.fiscal_certificado_tentar($1,'producao')", [id(2, 1)]).then((x) => String(x.rows[0].permitido))));
  assert.deepEqual(conta(r), { true: 5, false: 15 });
});

// Contraprova: a MESMA função, sem o FOR UPDATE e com uma pausa entre contar e gravar.
const def = (await db.query("SELECT pg_get_functiondef('public.fiscal_reservar_vaga(uuid,uuid,text)'::regprocedure) AS d")).rows[0].d;
const pausa = (d) => d.replace("  INSERT INTO public.fiscal_empresas_producao", "  PERFORM pg_sleep(0.05);\n  INSERT INTO public.fiscal_empresas_producao");
await teste("COM a trava e a mesma pausa da contraprova: continua 1 de 20", async () => {
  assert.notEqual(pausa(def), def);
  await db.query(pausa(def));
  await preparar();
  assert.deepEqual(conta(await disparar()), { reservada: 1, sem_vaga: 19 });
});
await teste("CONTRAPROVA sem a trava: passa do teto (o teste pega o erro)", async () => {
  const semTrava = pausa(def).replace(" FOR UPDATE", "");
  assert.notEqual(semTrava, pausa(def));
  await db.query(semTrava);
  await preparar();
  const r = conta(await disparar());
  const total = await usadas();
  console.log(`     sem trava: ${JSON.stringify(r)}, total ${total} de 30`);
  assert.ok(total > 30, "sem a trava era para estourar o teto");
});

await Promise.all(cs.map((c) => c.end()));
await db.end();
fim();
