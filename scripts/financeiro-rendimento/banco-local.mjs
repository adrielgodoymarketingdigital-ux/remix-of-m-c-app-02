// Postgres local (PGlite) com as tabelas que o Extrato le, as policies reais de
// extrato_lancamentos_manuais e a funcao de antes da migration. Dados ficticios.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const ler = (p) => readFileSync(join(raiz, p), "utf8");
const entre = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`trecho ausente: ${a}`); return s.slice(i, j + b.length); };
export const MIGRATION = ler("supabase/migrations/20270108120000_financeiro_rendimento.sql");
export const FN_ANTES = entre(ler("supabase/migrations/20261208120000_os_pagamento_duplo_base.sql"), "CREATE OR REPLACE FUNCTION public.fn_extrato_eventos_raw", "$function$;");
const M1 = ler("supabase/migrations/20261001150000_extrato_lancamentos_manuais.sql");
const M2 = ler("supabase/migrations/20261001170000_extrato_lancamentos_editar_excluir.sql");
/** Dono, funcionario ativo, gerente (sem acesso ao Extrato) e outro dono. */
export const D = "11111111-1111-4111-8111-111111111111", F = "22222222-2222-4222-8222-222222222222";
export const G = "33333333-3333-4333-8333-333333333333", O = "44444444-4444-4444-8444-444444444444";
export const MATRIZ = "aaaaaaaa-0000-4000-8000-000000000001", FILIAL = "aaaaaaaa-0000-4000-8000-000000000002";

const BASE = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
INSERT INTO auth.users VALUES ('${D}','loja@exemplo.test'),('${F}','func@exemplo.test'),('${G}','ger@exemplo.test'),('${O}','outra@exemplo.test');
CREATE TABLE loja_funcionarios (funcionario_user_id uuid, loja_user_id uuid, ativo boolean);
INSERT INTO loja_funcionarios VALUES ('${F}','${D}',true),('${G}','${D}',false);
CREATE FUNCTION is_funcionario_of(owner_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM public.loja_funcionarios WHERE funcionario_user_id = auth.uid() AND loja_user_id = owner_user_id AND ativo = true) $$;
CREATE TYPE forma_pagamento AS ENUM ('dinheiro','pix','debito','credito','credito_parcelado','a_receber','a_prazo','outro');
CREATE TYPE status_conta AS ENUM ('pendente','pago','recebido');
CREATE TYPE tipo_conta AS ENUM ('pagar','receber');
CREATE TABLE empresas (id uuid PRIMARY KEY);
INSERT INTO empresas VALUES ('${MATRIZ}'),('${FILIAL}');
CREATE TABLE vendas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid, data timestamptz, total numeric, valor_desconto_manual numeric,
  valor_desconto_cupom numeric, valor_troca numeric, forma_pagamento forma_pagamento, segunda_forma_pagamento text, valor_segunda_forma numeric, observacoes text,
  deleted_at timestamptz, cancelada boolean, recebido boolean, parcela_numero int, peca_id uuid, grupo_venda uuid);
CREATE TABLE vendas_avulsas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, created_at timestamptz, valor numeric, descricao text, deleted_at timestamptz);
CREATE TABLE servicos_avulsos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid, created_at timestamptz, preco numeric, nome text, status text);
CREATE TABLE ordens_servico (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid, numero_os text, total numeric, forma_pagamento forma_pagamento,
  segunda_forma_pagamento forma_pagamento, valor_segunda_forma numeric, avarias jsonb, status text, data_caixa date, deleted_at timestamptz);
CREATE TABLE contas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid, os_numero text, tipo tipo_conta, status status_conta,
  data_pagamento date, valor numeric, valor_pago numeric, nome text, descricao text);
CREATE TABLE caixas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), proprietario_id uuid, user_id uuid, empresa_id uuid);
CREATE TABLE caixa_movimentacoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), caixa_id uuid, tipo text, valor numeric, motivo text, created_at timestamptz);
CREATE TABLE vendas_trocas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid, grupo_venda uuid, cancelada boolean, valor_devolvido numeric, forma_devolucao text);
`;

/** 400 registros por tabela, com nulos, cancelados, excluidos, filiais e dois donos. */
const MASSA = `
SELECT setseed(0.42);
CREATE FUNCTION pick(VARIADIC a text[]) RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT a[1 + floor(random() * array_length(a, 1))::int] $$;
CREATE FUNCTION din() RETURNS numeric LANGUAGE sql VOLATILE AS $$ SELECT round((random() * 900)::numeric, 2) $$;
CREATE FUNCTION inst() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT timestamptz '2026-10-01 00:00-03' + random() * interval '90 days' $$;
CREATE FUNCTION dono() RETURNS uuid LANGUAGE sql VOLATILE AS $$ SELECT pick('${D}','${D}','${D}','${O}')::uuid $$;
CREATE FUNCTION emp() RETURNS uuid LANGUAGE sql VOLATILE AS $$ SELECT pick('${MATRIZ}','${FILIAL}',NULL)::uuid $$;
CREATE FUNCTION chance(p float8) RETURNS boolean LANGUAGE sql VOLATILE AS $$ SELECT random() < p $$;
INSERT INTO vendas SELECT gen_random_uuid(), dono(), emp(), inst(), din()+100, CASE WHEN chance(.3) THEN 10 END, CASE WHEN chance(.2) THEN 5 END, CASE WHEN chance(.1) THEN 50 END,
  pick('dinheiro','pix','debito','credito_parcelado','a_receber','a_prazo')::forma_pagamento, pick('a_receber','pix',NULL,NULL), CASE WHEN chance(.5) THEN 30 END,
  pick(NULL,'','Obs','pagamento_duplo_secundario','utilizado na OS 9'), CASE WHEN chance(.05) THEN now() END, chance(.1), chance(.6), pick('1','2',NULL)::int,
  CASE WHEN chance(.05) THEN gen_random_uuid() END, gen_random_uuid() FROM generate_series(1,400);
INSERT INTO vendas_avulsas SELECT gen_random_uuid(), dono(), inst(), din(), pick('Capa','',NULL), CASE WHEN chance(.1) THEN now() END FROM generate_series(1,400);
INSERT INTO servicos_avulsos SELECT gen_random_uuid(), dono(), emp(), inst(), din(), 'Limpeza', pick('entregue','finalizado','garantia','aberto') FROM generate_series(1,400);
INSERT INTO ordens_servico SELECT gen_random_uuid(), CASE WHEN g % 4 = 0 THEN '${O}' ELSE '${D}' END::uuid, emp(), g::text, din()+100, pick('dinheiro','pix','a_prazo')::forma_pagamento,
  CASE WHEN g % 5 = 0 THEN 'credito'::forma_pagamento END, CASE WHEN g % 5 = 0 THEN 40 END,
  CASE WHEN g % 7 > 0 THEN jsonb_build_object('dados_pagamento', jsonb_build_object('forma', pick('dinheiro','a_prazo','pix'), 'entrada', pick('0','60')::int, 'saldo_cancelado', chance(.1))) END,
  pick('entregue','entregue','finalizado','garantia','aberto'), CASE WHEN chance(.95) THEN inst()::date END, CASE WHEN chance(.05) THEN now() END FROM generate_series(1,400) g;
INSERT INTO contas SELECT gen_random_uuid(), CASE WHEN g % 4 = 0 THEN '${O}' ELSE '${D}' END::uuid, emp(), g::text, 'receber', pick('pendente','recebido')::status_conta, inst()::date, 100, 0, 'OS', NULL FROM generate_series(1,250) g;
INSERT INTO contas SELECT gen_random_uuid(), dono(), emp(), NULL, t.t::tipo_conta, (CASE WHEN chance(.3) THEN 'pendente' WHEN t.t = 'pagar' THEN 'pago' ELSE 'recebido' END)::status_conta,
  CASE WHEN chance(.9) THEN inst()::date END, din(), pick('0','20',NULL)::numeric, pick('Luz','',NULL), pick('venda_id:1','x',NULL) FROM generate_series(1,200), (VALUES ('pagar'),('receber')) t(t);
INSERT INTO caixas SELECT gen_random_uuid(), CASE WHEN chance(.8) THEN d END, d, emp() FROM (SELECT dono() d FROM generate_series(1,40)) x;
INSERT INTO caixa_movimentacoes SELECT gen_random_uuid(), id, pick('sangria','suprimento'), din(), pick('troco',NULL,' '), inst() FROM caixas, generate_series(1,10);
INSERT INTO vendas_trocas SELECT gen_random_uuid(), user_id, empresa_id, grupo_venda, chance(.1), pick('0','25.5')::numeric, pick('pix','dinheiro') FROM vendas LIMIT 200;
INSERT INTO extrato_lancamentos_manuais (user_id, empresa_id, tipo, valor, motivo, data, categoria, conta_no_saldo)
  SELECT dono(), emp(), pick('entrada','saida'), din()+1, pick('aporte do socio','Rendimento de Pix: dezembro','  ','',NULL), inst()::date, pick('manual','balanco'), chance(.6) FROM generate_series(1,400);
`;

export async function criarBanco({ massa = true } = {}) {
  const { PGlite } = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"))("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(entre(M1, "CREATE TABLE IF NOT EXISTS public.extrato_lancamentos_manuais", 'CREATE POLICY "dono exclui lancamentos manuais"') + M1.split('CREATE POLICY "dono exclui lancamentos manuais"')[1].split(";")[0] + ";");
  await db.exec("ALTER TABLE extrato_lancamentos_manuais ADD COLUMN conta_no_saldo boolean NOT NULL DEFAULT true");
  await db.exec(FN_ANTES);
  await db.exec(entre(M2, "CREATE OR REPLACE FUNCTION public.fn_extrato_resumo(", "$$;"));
  await db.exec(entre(M2, "CREATE FUNCTION public.fn_extrato_lista(", "$function$;"));
  if (massa) await db.exec(MASSA);
  await db.exec(`GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
    REVOKE EXECUTE ON FUNCTION fn_extrato_eventos_raw(uuid,uuid,boolean,date,date), fn_extrato_resumo(uuid,uuid,boolean,date,date) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION fn_extrato_eventos_raw(uuid,uuid,boolean,date,date), fn_extrato_resumo(uuid,uuid,boolean,date,date) TO authenticated;`);
  /** Roda como o usuario logado (RLS ligada); null = anon. */
  const como = (uid, sql, p) => db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${uid ? "authenticated" : "anon"}; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', true);`);
    return (await tx.query(sql, p)).rows;
  });
  return { db, como };
}
