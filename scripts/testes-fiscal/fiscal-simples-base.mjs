// Fiscal simples: banco PGlite com a cadeia das migrations fiscais até 20270105120000 (as de PDV e prazo não tocam nestas funções),
// mais uma réplica mínima de public.assinaturas. Só dados fictícios; nenhum acesso ao Supabase.
import assert from "node:assert/strict";
import { A, ADMIN, B, BASE, C, criarRunner, lerMigration, novoBanco } from "./baseFiscalPglite.mjs";
import { CADASTRO, CFG } from "./baseProducaoD3.mjs";

export const CADEIA = [
  "20261022120000_fiscal_etapa1_tabelas.sql", "20261023120000_fiscal_etapa2a_colunas.sql", "20261216120000_fiscal_fase4_nfse_os.sql",
  "20261221120000_fiscal_atividade_simples.sql", "20261222120000_os_separar_peca_servico.sql", "20261222130000_os_separar_peca_nome.sql",
  "20261223120000_fiscal_produtos_5a.sql", "20261227120000_fiscal_produtos_5b.sql", "20261228120000_fiscal_liberacao_d1.sql",
  "20261229120000_fiscal_termos_d4.sql", "20261229130000_fiscal_uso_d6.sql", "20261229140000_fiscal_admin_d7.sql",
  "20261230120000_fiscal_producao_d3.sql", "20261230130000_fiscal_producao_painel_d3.sql", "20261231120000_fiscal_producao_ativacao_d3b.sql",
  "20261231130000_fiscal_franquia_d3b.sql", "20270101120000_fiscal_sem_limite.sql", "20270102120000_fiscal_produtos_5c.sql",
  "20270103120000_fiscal_perfis_loja.sql", "20270104130000_fiscal_notas_arquivos.sql", "20270105120000_fiscal_produtos_producao.sql",
];
export const NOVAS = {
  plano: "20270110120000_fiscal_simples_acesso_plano.sql",
  fila: "20270110130000_fiscal_simples_fila_producao.sql",
  capacidade: "20270110140000_fiscal_simples_capacidade.sql",
};

const FORA_DO_FISCAL = `
CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
CREATE FUNCTION public.is_funcionario_of(_loja uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.loja_funcionarios WHERE loja_user_id = _loja AND funcionario_user_id = auth.uid() AND ativo) $$;
CREATE TABLE public.empresas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), proprietario_id uuid);
CREATE TABLE public.clientes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, nome text);
CREATE TABLE public.produtos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, nome text);
CREATE TABLE public.pecas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, nome text);
CREATE TABLE public.servicos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, nome text);
CREATE TABLE public.dispositivos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid);
CREATE TABLE public.ordens_servico (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid,
  avarias jsonb, total numeric, deleted_at timestamptz, updated_at timestamptz);
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
CREATE TYPE public.plano_tipo AS ENUM ('demonstracao','trial','free','admin','basico_mensal','basico_anual','intermediario_mensal',
  'intermediario_anual','profissional_mensal','profissional_anual','profissional_ultra_mensal','profissional_ultra_anual');
CREATE TYPE public.status_assinatura AS ENUM ('active','canceled','incomplete','incomplete_expired','past_due','trialing','unpaid');
CREATE TABLE public.assinaturas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL UNIQUE,
  plano_tipo public.plano_tipo NOT NULL, status public.status_assinatura NOT NULL, data_fim timestamptz, updated_at timestamptz DEFAULT now(),
  bloqueado_admin boolean DEFAULT false, bloqueado_tipo text);
ALTER TABLE public.assinaturas ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE, mercado text NOT NULL DEFAULT 'BR');
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, title text NOT NULL,
  body text NOT NULL, url text, type text, sent_at timestamptz DEFAULT now());
`;
// notas_fiscais aqui é a REAL (etapa 1 + fase 4), não a réplica da base.
const baseSemNotas = () => {
  const ini = BASE.indexOf("CREATE TABLE public.notas_fiscais (");
  const marca = "REVOKE ALL ON public.notas_fiscais FROM anon, authenticated;";
  assert.ok(ini > 0);
  return BASE.slice(0, ini) + BASE.slice(BASE.indexOf(marca) + marca.length);
};

export async function bancoSimples(...migrations) {
  const db = novoBanco();
  await db.exec(baseSemNotas());
  await db.exec(FORA_DO_FISCAL);
  await db.exec(CADASTRO);
  for (const m of [...CADEIA, ...migrations]) await db.exec(lerMigration(m)).catch((e) => { throw new Error(`${m}: ${e.message}`); });
  await db.exec(`
INSERT INTO public.fiscal_config (id, user_id, spedy_company_id, ambiente) VALUES
  ('${CFG[ADMIN]}', '${ADMIN}', 'titular', 'producao'), ('${CFG[A]}', '${A}', 'teste-a', 'homologacao'),
  ('${CFG[B]}', '${B}', 'teste-b', 'homologacao'), ('${CFG[C]}', '${C}', NULL, 'homologacao');
INSERT INTO public.fiscal_segredos (config_id, api_key_cifrada) VALUES ('${CFG[ADMIN]}', 'titular:v1'), ('${CFG[A]}', 'v1:a'), ('${CFG[B]}', 'v1:b');`);
  return db;
}

export function ferramentas(db) {
  const r = criarRunner(db);
  const linhas = async (sql, p = []) => (await db.query(sql, p)).rows;
  return {
    ...r, linhas,
    adm: (sql, p = [], gravar = true) => r.como("authenticated", ADMIN, sql, p, gravar),
    srv: (sql, p = [], gravar = true) => r.como("service_role", null, sql, p, gravar),
    dono: (uid, sql, p = []) => r.como("authenticated", uid, sql, p),
    assinar: (uid, plano, status = "active", extra = {}) => db.query(
      `INSERT INTO public.assinaturas (user_id, plano_tipo, status, data_fim, updated_at, bloqueado_admin, bloqueado_tipo)
       VALUES ($1, $2, $3, now() + $4::interval, now() + $5::interval, $6, $7)
       ON CONFLICT (user_id) DO UPDATE SET plano_tipo = EXCLUDED.plano_tipo, status = EXCLUDED.status, data_fim = EXCLUDED.data_fim,
         updated_at = EXCLUDED.updated_at, bloqueado_admin = EXCLUDED.bloqueado_admin, bloqueado_tipo = EXCLUDED.bloqueado_tipo`,
      [uid, plano, status, "fim" in extra ? extra.fim : "10 days", extra.mudou ?? "0 days", extra.bloqueado ?? false, extra.tipo ?? null]),
    nota: (uid, tipo = "nfse", ambiente = "producao", status = "autorizada", emissor = "production") => db.query(
      `INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente, ambiente_emissor, emitida_em, spedy_id)
       VALUES ($1, $2, 'os', gen_random_uuid(), gen_random_uuid()::text, $3, $4, $5, now(), gen_random_uuid()::text)`, [uid, tipo, status, ambiente, emissor]),
    funcoes: async () => Object.fromEntries((await linhas(`SELECT p.oid::regprocedure::text AS k, p.proname AS nome, pg_get_functiondef(p.oid) AS def, p.proacl::text AS acl
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prokind = 'f'`)).map((f) => [f.k, f])),
  };
}
