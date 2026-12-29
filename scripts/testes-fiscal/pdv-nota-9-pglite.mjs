// Fiscal 9 (20270106120000): nota de produtos na venda do PDV, sobre a CADEIA COMPLETA
// das migrations fiscais em PGlite. Aplica DUAS vezes; confere que nada muda nos dados,
// o índice por venda, o CHECK da escolha do PDV e a RLS. Só dados fictícios.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/pdv-nota-9-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, BASE, criarRunner, FUNC, lerMigration, novoBanco } from "./baseFiscalPglite.mjs";
import { CADASTRO, CFG } from "./baseProducaoD3.mjs";

const CADEIA = [
  "20261022120000_fiscal_etapa1_tabelas.sql",
  "20261023120000_fiscal_etapa2a_colunas.sql",
  "20261216120000_fiscal_fase4_nfse_os.sql",
  "20261221120000_fiscal_atividade_simples.sql",
  "20261222120000_os_separar_peca_servico.sql",
  "20261222130000_os_separar_peca_nome.sql",
  "20261223120000_fiscal_produtos_5a.sql",
  "20261227120000_fiscal_produtos_5b.sql",
  "20261228120000_fiscal_liberacao_d1.sql",
  "20261229120000_fiscal_termos_d4.sql",
  "20261229130000_fiscal_uso_d6.sql",
  "20261229140000_fiscal_admin_d7.sql",
  "20261230120000_fiscal_producao_d3.sql",
  "20261230130000_fiscal_producao_painel_d3.sql",
  "20261231120000_fiscal_producao_ativacao_d3b.sql",
  "20261231130000_fiscal_franquia_d3b.sql",
  "20270101120000_fiscal_sem_limite.sql",
  "20270102120000_fiscal_produtos_5c.sql",
  "20270103120000_fiscal_perfis_loja.sql",
  "20270104130000_fiscal_notas_arquivos.sql",
  "20270105120000_fiscal_produtos_producao.sql",
];
const NOVA = "20270106120000_fiscal_pdv_nota.sql";
// O resto do banco é o mínimo que a cadeia pede (igual ao teste do Fiscal 8).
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
`;
const marca = "REVOKE ALL ON public.notas_fiscais FROM anon, authenticated;";
const ini = BASE.indexOf("CREATE TABLE public.notas_fiscais (");
assert.ok(ini > 0 && BASE.indexOf(marca) > ini);

const db = novoBanco();
await db.exec(BASE.slice(0, ini) + BASE.slice(BASE.indexOf(marca) + marca.length));
await db.exec(FORA_DO_FISCAL);
await db.exec(CADASTRO);
for (const m of CADEIA) await db.exec(lerMigration(m)).catch((e) => { throw new Error(`${m}: ${e.message}`); });
const VENDA = "00000000-0000-0000-0000-0000000009a1";
const nota = (origem, status, { tipo = "nfce", id = VENDA, u = A } = {}) =>
  db.query("INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente) VALUES ($1, $2, $3, $4, gen_random_uuid()::text, $5, 'homologacao') RETURNING id", [u, tipo, origem, id, status]);
await db.exec(`INSERT INTO public.fiscal_config (id, user_id, ambiente) VALUES ('${CFG[A]}', '${A}', 'homologacao'), ('${CFG[B]}', '${B}', 'producao');`);
await nota("os", "autorizada");

const { teste, como, recusa, fim } = criarRunner(db);
const linhas = async (sql, p = []) => (await db.query(sql, p)).rows;
const retrato = async () => ({
  config: (await linhas("SELECT * FROM public.fiscal_config ORDER BY id")).map(({ pdv_ao_fechar: _, ...l }) => l),
  notas: await linhas("SELECT * FROM public.notas_fiscais ORDER BY id"),
  politicas: await linhas("SELECT tablename, policyname, cmd, roles::text, qual FROM pg_policies ORDER BY 1, 2"),
  funcoes: await linhas("SELECT p.oid::regprocedure::text AS n, md5(p.prosrc) AS d, p.proacl::text AS a FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'public' ORDER BY 1"),
  catalogo: await linhas("SELECT * FROM public._zerar_catalogo() ORDER BY 1"),
});

await teste("arquivo: BEGIN/COMMIT, sem DROP, DELETE, UPDATE ou TRUNCATE", () => {
  const sql = lerMigration(NOVA).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(sql, /^\s*BEGIN;/);
  assert.match(sql, /COMMIT;\s*$/);
  assert.doesNotMatch(sql, /\b(DROP|DELETE|UPDATE|TRUNCATE)\b/i);
});
await teste("aplica DUAS vezes: dados, políticas, funções e _zerar_catalogo iguais; todas as lojas em 'perguntar'", async () => {
  const antes = await retrato();
  await db.exec(lerMigration(NOVA));
  await db.exec(lerMigration(NOVA));
  assert.deepEqual(await retrato(), antes);
  assert.deepEqual(await linhas("SELECT DISTINCT pdv_ao_fechar AS p FROM public.fiscal_config"), [{ p: "perguntar" }]);
});
await teste("índice por venda: só uma ativa (NFC-e ou NF-e); cancelada, rejeitada e erro liberam; a OS de mesmo id é outra", async () => {
  const { rows: [{ id }] } = await nota("venda", "processando");
  await recusa(nota("venda", "processando", { tipo: "nfe" }), /uq_notas_fiscais_produtos_venda_ativa/);
  await db.query("UPDATE public.notas_fiscais SET status = 'autorizada' WHERE id = $1", [id]);
  await recusa(nota("venda", "autorizada"), /uq_notas_fiscais_produtos_venda_ativa/);
  await nota("venda", "rejeitada");
  await nota("venda", "erro");
  await db.query("UPDATE public.notas_fiscais SET status = 'cancelada' WHERE id = $1", [id]);
  await nota("venda", "processando", { tipo: "nfe" });
  await recusa(nota("os", "processando"), /uq_notas_fiscais_produtos_os_ativa/);
  await nota("venda", "processando", { id: "00000000-0000-0000-0000-0000000009a2" });
});
await teste("escolha do PDV: só os três valores, nunca vazia; o servidor grava", async () => {
  for (const v of ["emitir", "so_fechar", "perguntar"]) await como("service_role", null, "UPDATE public.fiscal_config SET pdv_ao_fechar = $1", [v], true);
  await recusa(db.query("UPDATE public.fiscal_config SET pdv_ao_fechar = 'sempre'"), /pdv_ao_fechar_check/);
  await recusa(db.query("UPDATE public.fiscal_config SET pdv_ao_fechar = NULL"));
});
await teste("RLS: dono e funcionário leem a própria loja; ninguém escreve pelo navegador; outra loja e anônimo não veem", async () => {
  const ler = (uid) => como("authenticated", uid, "SELECT pdv_ao_fechar FROM public.fiscal_config WHERE user_id = $1", [A]);
  assert.equal((await ler(A)).length, 1);
  assert.equal((await ler(B)).length, 0);
  assert.equal((await como("authenticated", A, "SELECT id FROM public.notas_fiscais WHERE origem = 'venda'")).length, 5);
  assert.equal((await como("authenticated", FUNC, "SELECT id FROM public.notas_fiscais WHERE origem = 'venda'")).length, 5);
  assert.equal((await como("authenticated", B, "SELECT id FROM public.notas_fiscais WHERE origem = 'venda'")).length, 0);
  assert.ok((await como("authenticated", ADMIN, "SELECT id FROM public.notas_fiscais WHERE origem = 'venda'")).length >= 5);
  for (const uid of [A, FUNC]) {
    await recusa(como("authenticated", uid, "UPDATE public.fiscal_config SET pdv_ao_fechar = 'emitir'", [], true));
    await recusa(como("authenticated", uid, "UPDATE public.notas_fiscais SET status = 'cancelada'", [], true));
  }
  await recusa(como("anon", null, "SELECT pdv_ao_fechar FROM public.fiscal_config"));
});
fim();
