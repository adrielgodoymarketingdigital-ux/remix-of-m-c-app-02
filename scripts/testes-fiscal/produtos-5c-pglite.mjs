// Migration da 5c (20270102120000) em PGlite, sobre a CADEIA COMPLETA das
// migrations fiscais. Só dados fictícios; nenhum acesso ao Supabase.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/produtos-5c-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, BASE, criarRunner, lerMigration, novoBanco } from "./baseFiscalPglite.mjs";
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
];
const NOVA = "20270102120000_fiscal_produtos_5c.sql";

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
const baseSemNotas = () => {
  const ini = BASE.indexOf("CREATE TABLE public.notas_fiscais (");
  const marca = "REVOKE ALL ON public.notas_fiscais FROM anon, authenticated;";
  const fimNotas = BASE.indexOf(marca) + marca.length;
  assert.ok(ini > 0 && fimNotas > ini);
  return BASE.slice(0, ini) + BASE.slice(fimNotas);
};

const db = novoBanco();
await db.exec(baseSemNotas());
await db.exec(FORA_DO_FISCAL);
await db.exec(CADASTRO);
for (const m of CADEIA) await db.exec(lerMigration(m)).catch((e) => { throw new Error(`${m}: ${e.message}`); });
await db.exec(`
INSERT INTO public.fiscal_config (id, user_id, spedy_company_id, ambiente) VALUES ('${CFG[A]}', '${A}', 'teste-a', 'homologacao');
INSERT INTO public.fiscal_segredos (config_id, api_key_cifrada, csc_id, csc_token_cifrado) VALUES ('${CFG[A]}', 'v1:ficticia', '1', 'v1:csc');
INSERT INTO public.fiscal_perfis_tributarios (nome, tipo_item, cfop, csosn_cst, validado_por, validado_em)
  VALUES ('Perfil antigo', 'produto', '5102', '102', 'Contador', '2026-12-01');
`);
const { teste, como, recusa, fim } = criarRunner(db);
const linhas = async (sql, p = []) => (await db.query(sql, p)).rows;
const perfis = () => linhas("SELECT * FROM public.fiscal_perfis_tributarios ORDER BY nome");
const OS = "aaaaaaaa-0000-4000-8000-000000000001";
const OS2 = "aaaaaaaa-0000-4000-8000-000000000002";
const nota = (tipo, status, os = OS) =>
  db.query("INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente) VALUES ($1,$2,'os',$3,gen_random_uuid()::text,$4,'homologacao')", [A, tipo, os, status]);

await teste("regras do arquivo: BEGIN/COMMIT, sem DROP, DELETE, UPDATE ou TRUNCATE", () => {
  const sql = lerMigration(NOVA).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(sql.trim(), /^BEGIN;[\s\S]*COMMIT;$/);
  assert.doesNotMatch(sql, /\b(DROP|DELETE|UPDATE|TRUNCATE)\b/i);
});

const antes = await perfis();
await db.exec(lerMigration(NOVA));
const primeira = await perfis();

await teste("cria exatamente os 4 perfis do contador, SEM validação, e não toca no que existia", () => {
  const novos = primeira.filter((p) => !antes.some((a) => a.id === p.id));
  assert.deepEqual(novos.map((p) => [p.nome, p.cfop, p.csosn_cst]).sort(), [
    ["Peça — ST já retida, dentro do estado", "5405", "500"],
    ["Peça — ST, fora do estado (recolher ST)", "6403", "500"],
    ["Peça — venda normal, dentro do estado", "5102", "102"],
    ["Peça — venda normal, fora do estado", "6102", "102"],
  ].sort());
  for (const p of novos) {
    assert.deepEqual([p.validado_em, p.validado_por, p.origem, p.pis_cofins], [null, null, null, null], p.nome);
    assert.deepEqual([p.regime_tributario, p.uf, p.tipo_item, p.ativo, p.versao], ["simples_nacional", "SP", "produto", true, 1], p.nome);
  }
  assert.deepEqual(primeira.filter((p) => antes.some((a) => a.id === p.id)), antes);
});

await teste("rodar de novo não duplica nem altera; perfil já validado continua validado", async () => {
  await db.exec("UPDATE public.fiscal_perfis_tributarios SET validado_em = '2027-01-10', validado_por = 'Contador', origem = '0' WHERE cfop = '5102' AND nome LIKE 'Peça%'");
  const meio = await perfis();
  await db.exec(lerMigration(NOVA));
  assert.deepEqual(await perfis(), meio);
  assert.equal(meio.length, 5);
  await db.exec("UPDATE public.fiscal_perfis_tributarios SET validado_em = NULL, validado_por = NULL WHERE nome LIKE 'Peça%'");
});

await teste("o que a tela oferece (ativo + validado_em) não inclui nenhum dos 4", async () => {
  const r = await como("authenticated", A, "SELECT nome FROM public.fiscal_perfis_tributarios WHERE ativo AND validado_em IS NOT NULL");
  assert.deepEqual(r.map((x) => x.nome), ["Perfil antigo"]);
});

await teste("csc_enviado_em: existe, começa NULL, e segue invisível para o usuário", async () => {
  assert.equal((await linhas("SELECT csc_enviado_em FROM public.fiscal_segredos"))[0].csc_enviado_em, null);
  for (const papel of ["anon", "authenticated"]) await recusa(como(papel, A, "SELECT csc_enviado_em FROM public.fiscal_segredos"), /permission denied/);
});

await teste("índice: segunda nota de produtos ativa da mesma OS é barrada, mesmo de outro modelo", async () => {
  await nota("nfce", "processando");
  await recusa(nota("nfce", "processando"), /uq_notas_fiscais_produtos_os_ativa/);
  await recusa(nota("nfe", "autorizada"), /uq_notas_fiscais_produtos_os_ativa/);
});
await teste("índice: NFS-e da mesma OS convive; rejeitada/erro/cancelada e outra OS não contam", async () => {
  await nota("nfse", "processando");
  for (const s of ["rejeitada", "erro", "cancelada"]) await nota("nfe", s);
  await nota("nfe", "processando", OS2);
  await db.exec("UPDATE public.notas_fiscais SET status = 'rejeitada' WHERE tipo = 'nfce'");
  await nota("nfe", "processando");
});

await teste("nota de PRODUTOS de teste não libera a produção da NFS-e (fiscal_tem_nota_teste_autorizada)", async () => {
  const tem = async () => (await como("service_role", null, "SELECT public.fiscal_tem_nota_teste_autorizada($1) AS r", [B]))[0].r;
  const ins = (tipo) => db.query(`INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente, ambiente_emissor, emitida_em)
    VALUES ($1,$2,'os',gen_random_uuid(),gen_random_uuid()::text,'autorizada','homologacao','development',now())`, [B, tipo]);
  await ins("nfce");
  await ins("nfe");
  assert.equal(await tem(), false);
  await ins("nfse");
  assert.equal(await tem(), true);
});
void ADMIN;
fim();
