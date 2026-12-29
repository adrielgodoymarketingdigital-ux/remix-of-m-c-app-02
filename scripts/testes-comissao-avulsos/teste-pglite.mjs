// Migration 20270104120000 num Postgres 17 local (PGlite): roda DUAS vezes, RLS
// e "funcionário de outra loja recusado". Não toca em produção.
//   npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node --test scripts/testes-comissao-avulsos/teste-pglite.mjs
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const { PGlite } = createRequire(path.join(path.resolve(process.env.PGLITE_DIR ?? "."), "noop.js"))("@electric-sql/pglite");
const ler = (p) => readFileSync(path.join(import.meta.dirname, "../..", "supabase/migrations", p), "utf8");
const MIGRATION = ler("20270104120000_avulsos_funcionario_comissao.sql");
const servicosOriginal = ler("20260302185500_0df8550b-13a8-41c1-8e2b-1de2a27d3c2b.sql");
const vendasOriginal = ler("20260516000007_create_vendas_avulsas.sql");
const fnFuncionario = ler("20260207001545_09939c28-bbe9-4b0d-9d87-1d82582c5527.sql").match(/CREATE OR REPLACE FUNCTION public\.is_funcionario_of[\s\S]*?\$\$;/)[0];

const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DONO1 = u(1), DONO2 = u(2), LOGIN1 = u(3), LOGIN2 = u(4), F1 = u(11), F1B = u(12), F2 = u(21), F1INAT = u(13);
let db;
const policies = async () => (await db.query("select tablename, policyname, cmd, qual, with_check, roles::text from pg_policies order by 1,2")).rows;
async function como(uid, sql, params) {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${uid}'`);
  try { return await db.query(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.sub"); }
}
const recusado = (p, code) => assert.rejects(p, (e) => e.code === code, code);
const TAB = {
  vendas_avulsas: (dono, f) => [`insert into vendas_avulsas (user_id, descricao, valor, forma_pagamento, funcionario_id) values ($1,'x',10,'pix',$2) returning id, funcionario_id`, [dono, f]],
  servicos_avulsos: (dono, f) => [`insert into servicos_avulsos (user_id, nome, preco, funcionario_id) values ($1,'x',10,$2) returning id, funcionario_id`, [dono, f]],
};
let policiesAntes, linhasAntes;

before(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ begin new.updated_at = now(); return new; end $$;
    CREATE TABLE public.loja_funcionarios (id uuid PRIMARY KEY, loja_user_id uuid, funcionario_user_id uuid, nome text, ativo boolean);
    ALTER TABLE public.loja_funcionarios ENABLE ROW LEVEL SECURITY;
    ${fnFuncionario}
    GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
    INSERT INTO auth.users VALUES ('${DONO1}'),('${DONO2}'),('${LOGIN1}'),('${LOGIN2}');
    INSERT INTO loja_funcionarios VALUES ('${F1}','${DONO1}','${LOGIN1}','Ana',true),('${F1B}','${DONO1}',null,'Bia',true),
      ('${F1INAT}','${DONO1}',null,'Ina',false),('${F2}','${DONO2}','${LOGIN2}','Zeca',true);
    ${servicosOriginal}
    ${vendasOriginal}
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    INSERT INTO vendas_avulsas (user_id, descricao, valor, forma_pagamento) VALUES ('${DONO1}','antiga',50,'pix');
    INSERT INTO servicos_avulsos (user_id, nome, preco) VALUES ('${DONO1}','antigo',80);`);
  policiesAntes = await policies();
  linhasAntes = (await db.query("select id, descricao, valor from vendas_avulsas")).rows;
  await db.exec(MIGRATION);
});

test("roda duas vezes: uma coluna, uma FK, um índice e uma trava por tabela", async () => {
  await db.exec(MIGRATION);
  for (const t of Object.keys(TAB)) {
    const n = async (sql) => Number((await db.query(sql, [t])).rows[0].n);
    assert.equal(await n("select count(*) n from information_schema.columns where table_name=$1 and column_name='funcionario_id' and is_nullable='YES' and data_type='uuid'"), 1);
    assert.equal(await n("select count(*) n from pg_constraint where conrelid=$1::regclass and contype='f' and confrelid='loja_funcionarios'::regclass and confdeltype='n'"), 1);
    assert.equal(await n("select count(*) n from pg_indexes where tablename=$1 and indexdef like '%funcionario_id%'"), 1);
    assert.equal(await n("select count(*) n from pg_trigger where tgrelid=$1::regclass and tgname like '%validar_funcionario'"), 1);
  }
});
test("RLS não mudou e os registros antigos ficaram iguais, com funcionário NULL", async () => {
  assert.deepEqual(await policies(), policiesAntes);
  assert.deepEqual((await db.query("select id, descricao, valor from vendas_avulsas")).rows, linhasAntes);
  for (const t of Object.keys(TAB)) assert.equal((await db.query(`select count(*)::int n from ${t} where funcionario_id is not null`)).rows[0].n, 0);
});
for (const [t, ins] of Object.entries(TAB)) {
  test(`${t}: dono e funcionário gravam com funcionário da loja, ou sem`, async () => {
    assert.equal((await como(DONO1, ...ins(DONO1, F1))).rows[0].funcionario_id, F1);
    assert.equal((await como(LOGIN1, ...ins(DONO1, F1B))).rows[0].funcionario_id, F1B);
    assert.equal((await como(DONO1, ...ins(DONO1, null))).rows[0].funcionario_id, null);
  });
  test(`${t}: funcionário de OUTRA loja é recusado (inserir, trocar, e mudar o dono)`, async () => {
    await recusado(como(DONO1, ...ins(DONO1, F2)), "AV001");
    await recusado(como(LOGIN1, ...ins(DONO1, F2)), "AV001");
    await recusado(como(DONO1, ...ins(DONO1, u(99))), "AV001");
    const { id } = (await como(DONO1, ...ins(DONO1, F1))).rows[0];
    await recusado(como(DONO1, `update ${t} set funcionario_id=$1 where id=$2`, [F2, id]), "AV001");
    await recusado(db.query(`update ${t} set user_id=$1 where id=$2`, [DONO2, id]), "AV001");
    await recusado(como(DONO2, ...ins(DONO1, F1)), "42501"); // RLS: outra loja não grava aqui
    assert.equal((await como(DONO2, `update ${t} set funcionario_id=null where id=$1 returning id`, [id])).rows.length, 0);
    assert.equal((await como(DONO2, `select id from ${t} where id=$1`, [id])).rows.length, 0);
    assert.equal((await como(DONO1, `update ${t} set funcionario_id=$1 where id=$2 returning id`, [F1B, id])).rows.length, 1);
  });
  test(`${t}: excluir o funcionário deixa NULL, sem apagar o avulso`, async () => {
    const { id } = (await como(DONO1, ...ins(DONO1, F1INAT))).rows[0];
    await db.exec("BEGIN");
    await db.query("delete from loja_funcionarios where id=$1", [F1INAT]);
    assert.equal((await db.query(`select funcionario_id from ${t} where id=$1`, [id])).rows[0].funcionario_id, null);
    await db.exec("ROLLBACK");
  });
}
test("funcionário (login) não edita venda avulsa, mas edita serviço avulso: igual a hoje", async () => {
  const v = (await como(DONO1, ...TAB.vendas_avulsas(DONO1, F1))).rows[0].id, s = (await como(DONO1, ...TAB.servicos_avulsos(DONO1, F1))).rows[0].id;
  assert.equal((await como(LOGIN1, "update vendas_avulsas set funcionario_id=null where id=$1 returning id", [v])).rows.length, 0);
  assert.equal((await como(LOGIN1, "update servicos_avulsos set funcionario_id=null where id=$1 returning id", [s])).rows.length, 1);
});
test("rollback comentado no topo funciona, e a migration volta a aplicar", async () => {
  const cab = MIGRATION.slice(0, MIGRATION.indexOf("\nBEGIN;\n")).split("\n").map((l) => l.replace(/^--\s?/, "").trim());
  await db.exec(cab.slice(cab.indexOf("BEGIN;"), cab.indexOf("COMMIT;") + 1).join("\n"));
  assert.equal((await db.query("select count(*)::int n from information_schema.columns where column_name='funcionario_id' and table_name in ('vendas_avulsas','servicos_avulsos')")).rows[0].n, 0);
  await db.exec(MIGRATION);
});
