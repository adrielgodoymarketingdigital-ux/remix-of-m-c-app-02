// Teste da migration da fase 5A (nota de produtos) num Postgres 17 local
// (PGlite, WebAssembly). Não toca em produção: réplica mínima de auth.uid(),
// dos papéis do Supabase e de fiscal_config/fiscal_segredos com os mesmos
// REVOKE/GRANT da etapa 1.
//
// Rodar (o PGlite não é dependência do projeto):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/produtos-5a-pglite.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = readFileSync(join(raiz, "supabase/migrations/20261223120000_fiscal_produtos_5a.sql"), "utf8");

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const C = "00000000-0000-0000-0000-00000000000c";

const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.produtos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome text);
CREATE TABLE public.pecas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome text);
INSERT INTO public.produtos (nome) VALUES ('Película');
INSERT INTO public.pecas (nome) VALUES ('Conector');

CREATE TABLE public.fiscal_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  empresa_id uuid
);
CREATE TABLE public.fiscal_segredos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id uuid NOT NULL UNIQUE REFERENCES public.fiscal_config(id),
  api_key_cifrada text, csc_id text, csc_token_cifrado text
);
ALTER TABLE public.fiscal_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_segredos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiscal_segredos FROM anon, authenticated;

-- A: matriz com CSC completo. B: CSC sem token. C: CSC só numa filial.
INSERT INTO public.fiscal_config (id, user_id, empresa_id) VALUES
  ('10000000-0000-0000-0000-00000000000a', '${A}', NULL),
  ('10000000-0000-0000-0000-00000000000b', '${B}', NULL),
  ('10000000-0000-0000-0000-00000000000c', '${C}', '20000000-0000-0000-0000-000000000001');
INSERT INTO public.fiscal_segredos (config_id, csc_id, csc_token_cifrado) VALUES
  ('10000000-0000-0000-0000-00000000000a', '1', 'cifrado-segredo-A'),
  ('10000000-0000-0000-0000-00000000000b', '1', '  '),
  ('10000000-0000-0000-0000-00000000000c', '1', 'cifrado-segredo-C');
`;

const db = new PGlite();
await db.exec(BASE);

let ok = 0;
const caso = async (nome, fn) => {
  await fn();
  ok += 1;
  console.log(`ok - ${nome}`);
};

const comoUsuario = async (papel, uid, sql) => {
  await db.exec(`SET ROLE ${papel}; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec("RESET ROLE;");
  }
};
const falha = async (papel, uid, sql, padrao) => {
  await assert.rejects(() => comoUsuario(papel, uid, sql), padrao);
};

await caso("migration aplica e reaplica (idempotente)", async () => {
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
});

await caso("colunas: tem_nota_entrada nullable sem default; exigir_nota_entrada NOT NULL DEFAULT false", async () => {
  const r = await db.query(`
    SELECT table_name, column_name, is_nullable, column_default, data_type
      FROM information_schema.columns
     WHERE column_name IN ('tem_nota_entrada', 'exigir_nota_entrada') ORDER BY table_name`);
  assert.deepEqual(r.rows.map((c) => [c.table_name, c.is_nullable, c.column_default, c.data_type]), [
    ["fiscal_config", "NO", "false", "boolean"],
    ["pecas", "YES", null, "boolean"],
    ["produtos", "YES", null, "boolean"],
  ]);
  const linhas = await db.query("SELECT tem_nota_entrada FROM public.produtos UNION ALL SELECT tem_nota_entrada FROM public.pecas");
  assert.ok(linhas.rows.every((l) => l.tem_nota_entrada === null));
  const cfg = await db.query("SELECT bool_or(exigir_nota_entrada) AS algum FROM public.fiscal_config");
  assert.equal(cfg.rows[0].algum, false);
});

await caso("INSERT sem a coluna nova (como a fiscal-config-salvar faz) nasce com false", async () => {
  await db.exec(`INSERT INTO public.fiscal_config (id, user_id) VALUES ('10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-0000000000ff')`);
  const r = await db.query(`SELECT exigir_nota_entrada FROM public.fiscal_config WHERE id = '10000000-0000-0000-0000-0000000000ff'`);
  assert.equal(r.rows[0].exigir_nota_entrada, false);
});

await caso("RPC: dono com CSC completo = true (só boolean)", async () => {
  const r = await comoUsuario("authenticated", A, "SELECT public.fiscal_csc_configurado() AS v");
  assert.deepEqual(r.rows, [{ v: true }]);
  assert.equal(r.fields.length, 1);
});

await caso("RPC: token em branco = false; CSC só na filial = false; sem config = false", async () => {
  assert.equal((await comoUsuario("authenticated", B, "SELECT public.fiscal_csc_configurado() AS v")).rows[0].v, false);
  assert.equal((await comoUsuario("authenticated", C, "SELECT public.fiscal_csc_configurado() AS v")).rows[0].v, false);
  assert.equal((await comoUsuario("authenticated", "00000000-0000-0000-0000-000000000099", "SELECT public.fiscal_csc_configurado() AS v")).rows[0].v, false);
});

await caso("RPC: sem auth.uid() recusa", async () => {
  await falha("authenticated", null, "SELECT public.fiscal_csc_configurado()", /fiscal_csc:nao_autenticado/);
});

await caso("RPC: anon e PUBLIC sem EXECUTE; authenticated com EXECUTE", async () => {
  await falha("anon", A, "SELECT public.fiscal_csc_configurado()", /permission denied/);
  const r = await db.query(`
    SELECT has_function_privilege('anon', 'public.fiscal_csc_configurado()', 'EXECUTE') AS anon,
           has_function_privilege('authenticated', 'public.fiscal_csc_configurado()', 'EXECUTE') AS auth,
           (SELECT proacl::text FROM pg_proc WHERE proname = 'fiscal_csc_configurado') AS acl,
           (SELECT prosecdef FROM pg_proc WHERE proname = 'fiscal_csc_configurado') AS definer,
           (SELECT array_to_string(proconfig, ',') FROM pg_proc WHERE proname = 'fiscal_csc_configurado') AS cfg,
           (SELECT prorettype::regtype::text FROM pg_proc WHERE proname = 'fiscal_csc_configurado') AS ret`);
  const l = r.rows[0];
  assert.equal(l.anon, false);
  assert.equal(l.auth, true);
  assert.ok(!/(^|[{,])=X/.test(l.acl), `PUBLIC não pode ter EXECUTE: ${l.acl}`);
  assert.equal(l.definer, true);
  assert.equal(l.cfg, "search_path=public");
  assert.equal(l.ret, "boolean");
});

await caso("navegador continua sem ler fiscal_segredos", async () => {
  await falha("authenticated", A, "SELECT csc_token_cifrado FROM public.fiscal_segredos", /permission denied/);
});

console.log(`\n${ok} casos ok`);
