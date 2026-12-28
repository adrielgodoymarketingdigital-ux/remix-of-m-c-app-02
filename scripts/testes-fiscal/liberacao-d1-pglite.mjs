// Teste da migration D1 (liberação do fiscal para lojistas) num Postgres 17
// local (PGlite, WebAssembly). Não toca em produção: réplica mínima de
// auth.users/auth.uid(), dos papéis do Supabase (com os mesmos default
// privileges, que dariam acesso a tudo se a migration não revogasse), de
// user_roles/has_role, loja_funcionarios e empresa_usuarios.
//
// Rodar (o PGlite não é dependência do projeto):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/liberacao-d1-pglite.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = readFileSync(join(raiz, "supabase/migrations/20261228120000_fiscal_liberacao_d1.sql"), "utf8");

// Duas lojas (A e B), admin, funcionário da loja A, gerente de filial da loja A.
const ADMIN = "00000000-0000-0000-0000-0000000000ad";
const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const FUNC = "00000000-0000-0000-0000-0000000000f1";
const FUNC_INATIVO = "00000000-0000-0000-0000-0000000000f2";
const GER = "00000000-0000-0000-0000-0000000000e1";
const ANON_UID = null;

const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;

CREATE TABLE public.loja_funcionarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loja_user_id uuid NOT NULL,
  funcionario_user_id uuid,
  ativo boolean,
  eh_dono boolean NOT NULL DEFAULT false
);
CREATE TABLE public.empresa_usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid, gerente_id uuid, proprietario_id uuid, ativa boolean
);

INSERT INTO auth.users (id) VALUES ('${ADMIN}'), ('${A}'), ('${B}'), ('${FUNC}'), ('${FUNC_INATIVO}'), ('${GER}');
INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN}', 'admin');
-- Loja A: funcionário ativo, funcionário desligado, o "dono como funcionário" (sem login) e gerente de filial.
INSERT INTO public.loja_funcionarios (loja_user_id, funcionario_user_id, ativo, eh_dono) VALUES
  ('${A}', '${FUNC}', true, false),
  ('${A}', '${FUNC_INATIVO}', false, false),
  ('${A}', NULL, true, true);
INSERT INTO public.empresa_usuarios (empresa_id, gerente_id, proprietario_id, ativa) VALUES
  (gen_random_uuid(), '${GER}', '${A}', true);
`;

const db = new PGlite();
await db.exec(BASE);

let falhas = 0;
let total = 0;
async function teste(nome, fn) {
  total++;
  try {
    await fn();
    console.log(`ok   ${nome}`);
  } catch (err) {
    falhas++;
    console.log(`FALHA ${nome}\n     ${err?.message ?? err}`);
    try { await db.exec("ROLLBACK"); } catch { /* sem transação aberta */ }
  }
}

/** Roda `sql` como `papel` (e auth.uid() = uid) numa transação desfeita no fim. */
async function como(papel, uid, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.exec(`SET LOCAL ROLE ${papel}`);
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ""]);
    const r = await db.query(sql, params);
    return r.rows;
  } finally {
    await db.exec("ROLLBACK");
  }
}

/** Como `como`, mas mantém o efeito (COMMIT). */
async function comoGravando(papel, uid, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.exec(`SET LOCAL ROLE ${papel}`);
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ""]);
    const r = await db.query(sql, params);
    await db.exec("COMMIT");
    return r.rows;
  } catch (err) {
    await db.exec("ROLLBACK");
    throw err;
  }
}

async function recusa(promessa, trecho) {
  try {
    await promessa;
  } catch (err) {
    if (trecho) assert.match(String(err?.message ?? err), trecho);
    return;
  }
  throw new Error("era para recusar");
}

const status = async (uid) =>
  (await como("service_role", null, "SELECT public.fiscal_acesso_dono($1::uuid) AS s", [uid]))[0].s;
const meuAcesso = async (uid) =>
  (await como("authenticated", uid, "SELECT public.fiscal_meu_acesso() AS v"))[0].v;

// ---------------------------------------------------------------------
await teste("migration aplica e é idempotente (duas vezes)", async () => {
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
  const g = await db.query("SELECT count(*)::int AS n, bool_or(ligada) AS ligada FROM public.fiscal_liberacao_global");
  assert.deepEqual(g.rows[0], { n: 1, ligada: false });
});

await teste("padrão: chave geral DESLIGADA e ninguém liberado (lojas A e B)", async () => {
  assert.equal(await status(A), "nao_liberado");
  assert.equal(await status(B), "nao_liberado");
  assert.equal(await status(null), "nao_liberado");
  assert.equal(await meuAcesso(A), false);
  assert.equal(await meuAcesso(B), false);
});

await teste("admin: fiscal_meu_acesso = true sem depender das tabelas", async () => {
  assert.equal(await meuAcesso(ADMIN), true);
});

await teste("funcionário ativo (login vinculado) e gerente de filial: nunca 'liberado'", async () => {
  assert.equal(await status(FUNC), "funcionario");
  assert.equal(await status(GER), "gerente");
});

await teste("funcionário desligado (ativo=false) não é tratado como funcionário", async () => {
  assert.equal(await status(FUNC_INATIVO), "nao_liberado");
});

await teste("funcionário com ativo NULL: falha fechada (conta como funcionário)", async () => {
  await db.exec(`UPDATE public.loja_funcionarios SET ativo = NULL WHERE funcionario_user_id = '${FUNC}'`);
  try {
    assert.equal(await status(FUNC), "funcionario");
  } finally {
    await db.exec(`UPDATE public.loja_funcionarios SET ativo = true WHERE funcionario_user_id = '${FUNC}'`);
  }
});

await teste("navegador (authenticated) e anon NÃO executam fiscal_acesso_dono", async () => {
  await recusa(como("authenticated", A, "SELECT public.fiscal_acesso_dono($1::uuid)", [B]), /permission denied/);
  await recusa(como("anon", ANON_UID, "SELECT public.fiscal_acesso_dono($1::uuid)", [B]), /permission denied/);
});

await teste("anon NÃO executa fiscal_meu_acesso nem as RPCs do admin", async () => {
  await recusa(como("anon", ANON_UID, "SELECT public.fiscal_meu_acesso()"), /permission denied/);
  await recusa(como("anon", ANON_UID, "SELECT public.fiscal_admin_definir_global(true)"), /permission denied/);
  await recusa(como("anon", ANON_UID, `SELECT public.fiscal_admin_liberar_loja('${A}', true)`), /permission denied/);
});

await teste("lojista NÃO grava nem lê as tabelas de liberação (RLS + privilégios)", async () => {
  await recusa(como("authenticated", A, `INSERT INTO public.fiscal_lojas_liberadas (user_id) VALUES ('${A}')`), /permission denied/);
  await recusa(como("authenticated", A, "UPDATE public.fiscal_liberacao_global SET ligada = true"), /permission denied/);
  await recusa(como("authenticated", A, "DELETE FROM public.fiscal_lojas_liberadas"), /permission denied/);
  await recusa(como("authenticated", A, "INSERT INTO public.fiscal_liberacao_eventos (tipo, ligada) VALUES ('global', true)"), /permission denied/);
  assert.equal((await como("authenticated", A, "SELECT * FROM public.fiscal_liberacao_global")).length, 0);
  assert.equal((await como("anon", ANON_UID, "SELECT 1")).length, 1);
  await recusa(como("anon", ANON_UID, "SELECT * FROM public.fiscal_liberacao_global"), /permission denied/);
});

await teste("lojista (não admin) chamando as RPCs do admin: 42501 Acesso negado, nada muda", async () => {
  await recusa(comoGravando("authenticated", A, "SELECT public.fiscal_admin_definir_global(true)"), /Acesso negado/);
  await recusa(comoGravando("authenticated", A, `SELECT public.fiscal_admin_liberar_loja('${A}', true)`), /Acesso negado/);
  await recusa(comoGravando("authenticated", FUNC, `SELECT public.fiscal_admin_liberar_loja('${FUNC}', true)`), /Acesso negado/);
  assert.equal(await status(A), "nao_liberado");
  const n = await db.query("SELECT count(*)::int AS n FROM public.fiscal_lojas_liberadas");
  assert.equal(n.rows[0].n, 0);
});

await teste("admin libera a loja A: só A passa; B continua fora; funcionário e gerente de A continuam fora", async () => {
  const r = await comoGravando("authenticated", ADMIN, `SELECT public.fiscal_admin_liberar_loja('${A}', true, ' piloto ') AS v`);
  assert.equal(r[0].v, true);
  assert.equal(await status(A), "liberado");
  assert.equal(await status(B), "nao_liberado");
  assert.equal(await status(FUNC), "funcionario");
  assert.equal(await status(GER), "gerente");
  assert.equal(await meuAcesso(A), true);
  assert.equal(await meuAcesso(B), false);
  assert.equal(await meuAcesso(FUNC), false);
  assert.equal(await meuAcesso(GER), false);
  const l = await db.query(`SELECT liberada, observacao, alterado_por FROM public.fiscal_lojas_liberadas WHERE user_id = '${A}'`);
  assert.deepEqual(l.rows[0], { liberada: true, observacao: "piloto", alterado_por: ADMIN });
});

await teste("admin lê as tabelas (policy só admin)", async () => {
  assert.equal((await como("authenticated", ADMIN, "SELECT * FROM public.fiscal_lojas_liberadas")).length, 1);
  assert.equal((await como("authenticated", ADMIN, "SELECT * FROM public.fiscal_liberacao_global")).length, 1);
  assert.equal((await como("authenticated", A, "SELECT * FROM public.fiscal_lojas_liberadas")).length, 0);
});

await teste("liberar usuário inexistente: erro, nada gravado", async () => {
  await recusa(comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_liberar_loja('00000000-0000-0000-0000-000000000999', true)"), /não encontrado/);
});

await teste("chave geral ligada: B passa; funcionário e gerente continuam fora", async () => {
  await comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_definir_global(true)");
  assert.equal(await status(B), "liberado");
  assert.equal(await status(A), "liberado");
  assert.equal(await status(FUNC), "funcionario");
  assert.equal(await status(GER), "gerente");
  assert.equal(await meuAcesso(B), true);
  assert.equal(await meuAcesso(FUNC), false);
});

await teste("desligar a chave geral: B sai na hora; A (liberada uma a uma) continua", async () => {
  await comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_definir_global(false)");
  assert.equal(await status(B), "nao_liberado");
  assert.equal(await status(A), "liberado");
});

await teste("admin revoga a loja A (liberada=false): A sai; observação anterior preservada", async () => {
  await comoGravando("authenticated", ADMIN, `SELECT public.fiscal_admin_liberar_loja('${A}', false)`);
  assert.equal(await status(A), "nao_liberado");
  const l = await db.query(`SELECT liberada, observacao FROM public.fiscal_lojas_liberadas WHERE user_id = '${A}'`);
  assert.deepEqual(l.rows[0], { liberada: false, observacao: "piloto" });
});

await teste("emergência no SQL Editor (UPDATE direto, auth.uid() nulo) funciona e fica no histórico", async () => {
  await comoGravando("authenticated", ADMIN, `SELECT public.fiscal_admin_liberar_loja('${B}', true)`);
  await comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_definir_global(true)");
  await db.exec("UPDATE public.fiscal_liberacao_global SET ligada = false, alterado_em = now()");
  await db.exec("UPDATE public.fiscal_lojas_liberadas SET liberada = false, alterado_em = now()");
  assert.equal(await status(A), "nao_liberado");
  assert.equal(await status(B), "nao_liberado");
  const ult = await db.query("SELECT tipo, ligada, feito_por FROM public.fiscal_liberacao_eventos ORDER BY id DESC LIMIT 1");
  assert.equal(ult.rows[0].ligada, false);
});

await teste("histórico: criação desligada + cada mudança, com quem fez", async () => {
  const ev = await db.query("SELECT tipo, loja_id, ligada, feito_por FROM public.fiscal_liberacao_eventos ORDER BY id");
  const linhas = ev.rows;
  assert.deepEqual(linhas[0], { tipo: "global", loja_id: null, ligada: false, feito_por: null });
  assert.ok(linhas.some((e) => e.tipo === "loja" && e.loja_id === A && e.ligada === true && e.feito_por === ADMIN));
  assert.ok(linhas.some((e) => e.tipo === "global" && e.ligada === true && e.feito_por === ADMIN));
  // UPDATE na chave geral sem mudar o valor não gera evento.
  const antes = linhas.length;
  await db.exec("UPDATE public.fiscal_liberacao_global SET alterado_em = now()");
  const depois = (await db.query("SELECT count(*)::int AS n FROM public.fiscal_liberacao_eventos")).rows[0].n;
  assert.equal(depois, antes);
});

await teste("reaplicar a migration não religa nada nem duplica a chave geral", async () => {
  await comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_definir_global(true)");
  await db.exec(MIGRATION);
  const g = await db.query("SELECT count(*)::int AS n, bool_or(ligada) AS ligada FROM public.fiscal_liberacao_global");
  assert.deepEqual(g.rows[0], { n: 1, ligada: true });
  await comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_definir_global(false)");
});

await teste("só existe uma linha na chave geral (id = true)", async () => {
  await recusa(db.exec("INSERT INTO public.fiscal_liberacao_global (id, ligada) VALUES (false, true)"), /check/i);
});

await teste("parâmetros nulos nas RPCs: recusados", async () => {
  await recusa(comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_definir_global(NULL)"), /true ou false/);
  await recusa(comoGravando("authenticated", ADMIN, "SELECT public.fiscal_admin_liberar_loja(NULL, true)"), /Informe/);
});

console.log(`\n${total - falhas}/${total} ok`);
process.exit(falhas ? 1 : 0);
