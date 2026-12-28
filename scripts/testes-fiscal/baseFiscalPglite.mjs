// Base comum dos testes PGlite da Parte D (D1, D4, D6, D7). Não toca em
// produção: réplica mínima de auth.users/auth.uid(), dos papéis do Supabase
// (com os default privileges que dariam acesso a tudo se as migrations não
// revogassem), user_roles/has_role, loja_funcionarios, empresa_usuarios,
// configuracoes_loja, notas_fiscais e o _zerar_catalogo() REAL (copiado da
// migration 20261129120000).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
export const raiz = resolve(aqui, "../..");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

export const lerMigration = (nome) => readFileSync(join(raiz, "supabase/migrations", nome), "utf8");

export const ADMIN = "00000000-0000-0000-0000-0000000000ad";
export const A = "00000000-0000-0000-0000-00000000000a";
export const B = "00000000-0000-0000-0000-00000000000b";
export const C = "00000000-0000-0000-0000-00000000000c";
export const FUNC = "00000000-0000-0000-0000-0000000000f1";
export const GER = "00000000-0000-0000-0000-0000000000e1";

const catalogoReal = () => {
  const fonte = lerMigration("20261129120000_os_defeitos_sugeridos.sql");
  const ini = fonte.indexOf("CREATE OR REPLACE FUNCTION public._zerar_catalogo()");
  const fim = fonte.indexOf("$function$;", ini);
  assert.ok(ini > 0 && fim > ini, "_zerar_catalogo não encontrado na migration 20261129120000");
  return fonte.slice(ini, fim + "$function$;".length);
};

export const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), loja_user_id uuid NOT NULL,
  funcionario_user_id uuid, ativo boolean, eh_dono boolean NOT NULL DEFAULT false);
CREATE TABLE public.empresa_usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, gerente_id uuid, proprietario_id uuid, ativa boolean);
CREATE TABLE public.configuracoes_loja (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, empresa_id uuid,
  nome_loja text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.notas_fiscais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL, empresa_id uuid,
  tipo text NOT NULL CHECK (tipo IN ('nfse', 'nfe', 'nfce')),
  origem text NOT NULL DEFAULT 'os', origem_id uuid NOT NULL DEFAULT gen_random_uuid(),
  referencia text NOT NULL DEFAULT gen_random_uuid()::text UNIQUE,
  status text NOT NULL DEFAULT 'processando' CHECK (status IN ('processando', 'autorizada', 'rejeitada', 'cancelada', 'erro')),
  ambiente text NOT NULL CHECK (ambiente IN ('homologacao', 'producao')),
  spedy_id text, incerto boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.notas_fiscais ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notas_fiscais FROM anon, authenticated;

${catalogoReal()}
REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated;

INSERT INTO auth.users (id, email) VALUES
  ('${ADMIN}', 'adriel@mecapp.test'), ('${A}', 'joao.celulares@exemplo.test'), ('${B}', 'maria@exemplo.test'),
  ('${C}', 'loja.c@exemplo.test'), ('${FUNC}', 'funcionario@exemplo.test'), ('${GER}', 'gerente@exemplo.test');
INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN}', 'admin');
INSERT INTO public.loja_funcionarios (loja_user_id, funcionario_user_id, ativo) VALUES ('${A}', '${FUNC}', true);
INSERT INTO public.empresa_usuarios (empresa_id, gerente_id, proprietario_id, ativa) VALUES (gen_random_uuid(), '${GER}', '${A}', true);
INSERT INTO public.configuracoes_loja (user_id, empresa_id, nome_loja, created_at) VALUES
  ('${ADMIN}', NULL, 'MecApp Matriz', '2026-01-01'),
  ('${A}', NULL, 'João Celulares', '2026-01-01'),
  ('${A}', gen_random_uuid(), 'João Celulares Filial', '2026-02-01'),
  ('${B}', NULL, 'Maria Assistência', '2026-01-01'),
  ('${C}', NULL, NULL, '2026-01-01');
`;

/** Banco vazio (para quem monta a própria cadeia de migrations). */
export const novoBanco = () => new PGlite();

/** Banco novo com a base, D1 e as migrations pedidas (na ordem). */
export async function bancoCom(...migrations) {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(lerMigration("20261228120000_fiscal_liberacao_d1.sql"));
  for (const m of migrations) await db.exec(lerMigration(m));
  return db;
}

export function criarRunner(db) {
  let falhas = 0;
  let total = 0;
  const teste = async (nome, fn) => {
    total++;
    try {
      await fn();
      console.log(`ok   ${nome}`);
    } catch (err) {
      falhas++;
      console.log(`FALHA ${nome}\n     ${err?.message ?? err}`);
      try { await db.exec("ROLLBACK"); } catch { /* sem transação */ }
    }
  };
  /** Roda como `papel` (auth.uid() = uid); desfaz no fim, a não ser que gravar = true. */
  const como = async (papel, uid, sql, params = [], gravar = false) => {
    await db.exec("BEGIN");
    try {
      await db.exec(`SET LOCAL ROLE ${papel}`);
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ""]);
      const r = await db.query(sql, params);
      await db.exec(gravar ? "COMMIT" : "ROLLBACK");
      return r.rows;
    } catch (err) {
      await db.exec("ROLLBACK");
      throw err;
    }
  };
  const recusa = async (promessa, trecho) => {
    try {
      await promessa;
    } catch (err) {
      if (trecho) assert.match(String(err?.message ?? err), trecho);
      return;
    }
    throw new Error("era para recusar");
  };
  const fim = () => {
    console.log(`\n${total - falhas}/${total} ok`);
    process.exit(falhas ? 1 : 0);
  };
  return { teste, como, recusa, fim };
}
