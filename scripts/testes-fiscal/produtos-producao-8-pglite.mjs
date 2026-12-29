// Fiscal 8 (20270105120000): nota de produtos em PRODUÇÃO por loja, sobre a CADEIA
// COMPLETA das migrations fiscais em PGlite. Aplica DUAS vezes; confere o padrão
// 'nao_decidida' para todas, RLS, histórico, numeração única e o índice por OS.
// Só dados fictícios; nenhum acesso ao Supabase.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/produtos-producao-8-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, BASE, C, criarRunner, FUNC, lerMigration, novoBanco } from "./baseFiscalPglite.mjs";
import { CADASTRO, CFG, CNPJ } from "./baseProducaoD3.mjs";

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
];
const NOVA = "20270105120000_fiscal_produtos_producao.sql";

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
INSERT INTO public.fiscal_config (id, user_id, spedy_company_id, ambiente) VALUES
  ('${CFG[ADMIN]}', '${ADMIN}', 'titular', 'producao'), ('${CFG[A]}', '${A}', 'teste-a', 'homologacao'),
  ('${CFG[B]}', '${B}', 'teste-b', 'homologacao'), ('${CFG[C]}', '${C}', 'teste-c', 'homologacao');
INSERT INTO public.fiscal_segredos (config_id, api_key_cifrada, csc_id, csc_token_cifrado) VALUES
  ('${CFG[ADMIN]}', 'titular:v1', NULL, NULL), ('${CFG[A]}', 'v1:ficticia', '1', 'v1:csc-teste');
INSERT INTO public.fiscal_empresas_producao (config_id, user_id, cnpj, estado, spedy_company_id, api_key_cifrada)
  VALUES ('${CFG[A]}', '${A}', '${CNPJ[A]}', 'ativa', 'real-a', 'v2:producao:ficticia');
`);

const { teste, como, recusa, fim } = criarRunner(db);
const linhas = async (sql, p = []) => (await db.query(sql, p)).rows;
const adm = (sql, p = [], gravar = true) => como("authenticated", ADMIN, sql, p, gravar);
const srv = (sql, p = [], gravar = true) => como("service_role", null, sql, p, gravar);
await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [A]);
await adm("SELECT public.fiscal_admin_definir_producao_loja($1, 'liberada')", [A]);
await adm("SELECT public.fiscal_admin_definir_limite($1, 7)", [B]);

const TABELAS = ["fiscal_liberacao_global", "fiscal_lojas_liberadas", "fiscal_liberacao_eventos", "fiscal_config", "fiscal_segredos", "fiscal_empresas_producao", "notas_fiscais"];
const NOVAS_COLUNAS = ["produtos_producao_decisao", "csc_producao_id", "csc_producao_token_cifrado", "csc_producao_enviado_em", "numeracao_producao"];
const retrato = async () => Object.fromEntries(await Promise.all(TABELAS.map(async (t) => [t,
  (await linhas(`SELECT * FROM public.${t} ORDER BY 1`)).map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => !NOVAS_COLUNAS.includes(k))))])));
const retornos = async () => (await linhas(`SELECT p.proname AS n, pg_get_functiondef(p.oid) AS d, p.proacl::text AS a FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'public' AND p.prokind = 'f' ORDER BY p.oid::regprocedure::text`));
const politicas = () => linhas("SELECT tablename, policyname, cmd, roles::text, qual FROM pg_policies ORDER BY 1, 2");

await teste("arquivo: BEGIN/COMMIT, sem DROP, DELETE ou TRUNCATE", () => {
  const sql = lerMigration(NOVA).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(sql, /^\s*BEGIN;/);
  assert.match(sql, /COMMIT;\s*$/);
  assert.doesNotMatch(sql, /\b(DROP|DELETE|TRUNCATE)\b/i);
});

await teste("aplica DUAS vezes; inerte: dados iguais, nenhum evento, todas 'nao_decidida' (inclusive a titular)", async () => {
  const [antes, f0, p0] = [await retrato(), await retornos(), await politicas()];
  await db.exec(lerMigration(NOVA));
  await db.exec(lerMigration(NOVA));
  assert.deepEqual(await retrato(), antes);
  assert.deepEqual(await linhas("SELECT DISTINCT produtos_producao_decisao AS d FROM public.fiscal_lojas_liberadas"), [{ d: "nao_decidida" }]);
  for (const u of [ADMIN, A, B, C]) assert.equal((await srv("SELECT public.fiscal_produtos_producao_decisao($1) AS d", [u]))[0].d, "nao_decidida");
  assert.deepEqual((await adm("SELECT decisao, count(*)::int AS n FROM public.fiscal_admin_produtos_producao() GROUP BY 1")), [{ decisao: "nao_decidida", n: 3 }]);
  // Só a função do gatilho mudou; políticas iguais.
  const f1 = await retornos();
  const nomes0 = new Set(f0.map((f) => f.n));
  assert.deepEqual(f1.filter((f) => nomes0.has(f.n) && !f0.some((g) => g.n === f.n && g.d === f.d && g.a === f.a)).map((f) => f.n), ["fiscal_liberacao_registrar_evento"]);
  assert.equal(f1.filter((f) => !nomes0.has(f.n)).length, 7);
  assert.deepEqual(await politicas(), p0);
});

await teste("acesso: dono, funcionário e anônimo não decidem, não listam e não veem segredo; RPC do servidor só service_role", async () => {
  for (const [papel, uid] of [["authenticated", A], ["authenticated", FUNC], ["anon", null]]) {
    await recusa(como(papel, uid, "SELECT public.fiscal_admin_definir_produtos_producao($1, 'liberada')", [A], true));
    await recusa(como(papel, uid, "SELECT * FROM public.fiscal_admin_produtos_producao()"));
    await recusa(como(papel, uid, "SELECT csc_producao_token_cifrado FROM public.fiscal_segredos"));
    await recusa(como(papel, uid, "UPDATE public.fiscal_lojas_liberadas SET produtos_producao_decisao = 'liberada'", [], true));
    await recusa(como(papel, uid, "SELECT public.fiscal_produtos_producao_decisao($1)", [A]));
    await recusa(como(papel, uid, "SELECT public.fiscal_empresa_real($1)", [A]));
    await recusa(como(papel, uid, "SELECT * FROM public.fiscal_produtos_numeracao_iniciar($1, 'real-a', 'nfe', 'numerar')", [CFG[A]], true));
    await recusa(como(papel, uid, "SELECT public.fiscal_produtos_numeracao_encerrar($1, 'nfe', gen_random_uuid(), '1', 1)", [CFG[A]], true));
  }
  assert.deepEqual(await como("authenticated", A, "SELECT * FROM public.fiscal_lojas_liberadas"), []);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_minha_producao_produtos()"));
});

await teste("admin decide: só a coluna de produtos muda, histórico no mesmo formato, sem evento 'loja' junto; valor inválido recusado", async () => {
  const [{ n }] = await linhas("SELECT coalesce(max(id), 0) AS n FROM public.fiscal_liberacao_eventos");
  await adm("SELECT public.fiscal_admin_definir_produtos_producao($1, 'liberada')", [A]);
  await adm("SELECT public.fiscal_admin_definir_produtos_producao($1, 'bloqueada')", [A]);
  const ev = await linhas("SELECT tipo, assunto, detalhe, ligada, feito_por FROM public.fiscal_liberacao_eventos WHERE id > $1 ORDER BY id", [n]);
  assert.deepEqual(ev, [
    { tipo: "loja", assunto: "producao_loja", detalhe: "produtos: liberada", ligada: true, feito_por: ADMIN },
    { tipo: "loja", assunto: "producao_loja", detalhe: "produtos: bloqueada", ligada: false, feito_por: ADMIN },
  ]);
  assert.deepEqual(await linhas("SELECT liberada, producao_decisao, producao_cnpj FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [A]), [{ liberada: true, producao_decisao: "liberada", producao_cnpj: CNPJ[A] }]);
  await recusa(adm("SELECT public.fiscal_admin_definir_produtos_producao($1, 'talvez')", [A]), /nao_decidida/);
  await recusa(adm("SELECT public.fiscal_admin_definir_produtos_producao(gen_random_uuid(), 'liberada')"), /não encontrado/);
  await adm("SELECT public.fiscal_admin_definir_produtos_producao($1, 'liberada')", [ADMIN]);
  assert.deepEqual(await linhas("SELECT liberada, producao_decisao, produtos_producao_decisao AS p FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [ADMIN]), [{ liberada: false, producao_decisao: "nao_decidida", p: "liberada" }]);
  assert.equal((await adm("SELECT titular FROM public.fiscal_admin_produtos_producao() WHERE user_id = $1", [ADMIN]))[0].titular, true);
});

await teste("histórico anterior intacto: chave geral, loja, limite, sem limite e produção da NFS-e continuam gerando os mesmos eventos", async () => {
  const [{ n }] = await linhas("SELECT max(id) AS n FROM public.fiscal_liberacao_eventos");
  await adm("SELECT public.fiscal_admin_definir_global(true)");
  await adm("SELECT public.fiscal_admin_definir_global(false)");
  await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'x')", [C]);
  await adm("SELECT public.fiscal_admin_definir_limite($1, 9)", [C]);
  await adm("SELECT public.fiscal_admin_definir_sem_limite($1)", [C]);
  await adm("SELECT public.fiscal_admin_definir_producao_loja($1, 'bloqueada')", [C]);
  assert.deepEqual((await linhas("SELECT tipo || ':' || assunto || ':' || coalesce(detalhe, '-') AS e FROM public.fiscal_liberacao_eventos WHERE id > $1 ORDER BY id", [n])).map((l) => l.e), [
    "global:homologacao:-", "global:homologacao:-", "loja:homologacao:-", "limite_loja:homologacao:-", "limite_loja:homologacao:sem limite", "loja:producao_loja:bloqueada",
  ]);
});

const iniciar = async (modelo, op, empresa = "real-a", cfg = CFG[A]) => (await srv("SELECT resultado, token FROM public.fiscal_produtos_numeracao_iniciar($1, $2, $3, $4)", [cfg, empresa, modelo, op]))[0];
const encerrar = async (modelo, token, serie = null, proximo = null) => (await srv("SELECT public.fiscal_produtos_numeracao_encerrar($1, $2, $3, $4, $5) AS r", [CFG[A], modelo, token, serie, proximo]))[0].r;
const minha = async (u = A) => (await como("authenticated", u, "SELECT * FROM public.fiscal_minha_producao_produtos()"))[0];

await teste("numeração: uma tentativa por vez; falha libera; confirmada vale uma única vez; código velho não grava", async () => {
  assert.equal((await iniciar("nfce", "csc")).resultado, "sem_numeracao");
  const t1 = await iniciar("nfce", "numerar");
  assert.equal(t1.resultado, "ok");
  assert.equal((await iniciar("nfce", "numerar")).resultado, "em_andamento");
  assert.equal((await iniciar("nfe", "numerar")).resultado, "ok", "o outro modelo é independente");
  assert.equal(await encerrar("nfce", "00000000-0000-0000-0000-000000000001", "9", 9), false);
  assert.equal(await encerrar("nfce", t1.token), true);
  assert.equal((await minha()).nfce_serie, null);
  const t2 = await iniciar("nfce", "numerar");
  assert.equal(await encerrar("nfce", t1.token, "9", 9), false, "resposta atrasada da tentativa anterior");
  assert.equal(await encerrar("nfce", t2.token, "2", 101), true);
  assert.equal((await iniciar("nfce", "numerar")).resultado, "ja_gravada");
  const m = await minha();
  assert.deepEqual([m.nfce_serie, Number(m.nfce_proximo), m.nfe_serie], ["2", 101, null]);
  // CSC depois da numeração: abre e fecha sem mexer nela.
  const t3 = await iniciar("nfce", "csc");
  assert.equal(t3.resultado, "ok");
  assert.equal(await encerrar("nfce", t3.token, "7", 7), true);
  assert.deepEqual([(await minha()).nfce_serie, Number((await minha()).nfce_proximo)], ["2", 101]);
  await recusa(iniciar("nfse", "numerar"), /inválidos/);
});

await teste("tentativa que caiu no meio: depois de 5 minutos outra pode começar", async () => {
  await db.query("UPDATE public.fiscal_segredos SET numeracao_producao = jsonb_set(numeracao_producao, '{nfe,tentativa_ate}', to_jsonb(now() - interval '1 second')) WHERE config_id = $1", [CFG[A]]);
  const t = await iniciar("nfe", "numerar");
  assert.equal(t.resultado, "ok");
  assert.equal(await encerrar("nfe", t.token, "1", 1), true);
});

await teste("numeração é da empresa: em outra empresa do emissor começa do zero", async () => {
  await db.query("UPDATE public.fiscal_empresas_producao SET spedy_company_id = 'real-a2' WHERE user_id = $1", [A]);
  assert.equal((await minha()).nfce_serie, null);
  assert.equal((await iniciar("nfce", "csc", "real-a2")).resultado, "sem_numeracao");
  await db.query("UPDATE public.fiscal_empresas_producao SET spedy_company_id = 'real-a' WHERE user_id = $1", [A]);
  assert.equal((await minha()).nfce_serie, "2");
});

await teste("CSC de produção: a tela só sabe se existe; o de teste não é tocado e a RPC antiga não muda", async () => {
  assert.deepEqual([(await minha()).csc_salvo, (await minha()).csc_enviado], [false, false]);
  await srv("UPDATE public.fiscal_segredos SET csc_producao_id = '000001', csc_producao_token_cifrado = 'v1:segredo-real' WHERE config_id = $1", [CFG[A]]);
  const m = await minha();
  assert.deepEqual([m.csc_salvo, m.csc_enviado], [true, false]);
  assert.ok(!JSON.stringify(m).includes("segredo"));
  assert.deepEqual(await linhas("SELECT csc_id, csc_token_cifrado FROM public.fiscal_segredos WHERE config_id = $1", [CFG[A]]), [{ csc_id: "1", csc_token_cifrado: "v1:csc-teste" }]);
  assert.equal((await minha(B)).csc_salvo, false);
  assert.equal((await minha(B)).decisao, "nao_decidida");
});

await teste("índice por OS: autorizada ou processando barra outra; CANCELADA, rejeitada e erro liberam", async () => {
  const os = "00000000-0000-0000-0000-0000000000c1";
  const nota = (status, tipo = "nfce") => db.query("INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente) VALUES ($1, $2, 'os', $3, gen_random_uuid()::text, $4, 'producao') RETURNING id", [A, tipo, os, status]);
  const { rows: [{ id }] } = await nota("autorizada");
  await recusa(nota("processando", "nfe"), /uq_notas_fiscais_produtos_os_ativa/);
  await db.query("UPDATE public.notas_fiscais SET status = 'cancelada' WHERE id = $1", [id]);
  await nota("rejeitada");
  await nota("erro");
  await nota("processando", "nfe");
});

await teste("franquia: NFC-e real processando/autorizada/cancelada conta; rejeitada e de teste não", async () => {
  await db.query("TRUNCATE public.notas_fiscais CASCADE");
  const usadas = async () => (await srv("SELECT usadas FROM public.fiscal_uso_e_limite_v2($1)", [A], false))[0].usadas;
  const nota = (status, ambiente = "producao") => db.query("INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente) VALUES ($1, 'nfce', 'os', gen_random_uuid(), gen_random_uuid()::text, $2, $3)", [A, status, ambiente]);
  await nota("rejeitada");
  await nota("autorizada", "homologacao");
  await nota("erro");
  assert.equal(await usadas(), 0);
  for (const s of ["processando", "autorizada", "cancelada"]) await nota(s);
  assert.equal(await usadas(), 3);
});

await teste("'Começar do zero' não perde o fiscal: segredos e liberação não entram na lista de apagar", async () => {
  const alvo = await linhas("SELECT tabela, lista FROM public._zerar_catalogo() WHERE tabela IN ('public.fiscal_segredos', 'public.fiscal_lojas_liberadas')");
  assert.ok(alvo.every((l) => l.lista === "MANTER"), JSON.stringify(alvo));
});

fim();
