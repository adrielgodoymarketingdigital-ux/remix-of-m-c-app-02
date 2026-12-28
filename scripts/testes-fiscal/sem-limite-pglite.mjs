// Teste da migration "sem limite" (20270101120000) em PGlite, sobre a CADEIA
// COMPLETA das migrations fiscais, na ordem: da etapa 1 (tabelas) até a franquia
// da D3B. Só dados fictícios; nenhum acesso ao Supabase.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/sem-limite-pglite.mjs
//
// Dois bancos iguais: ANTES (cadeia sem a migration nova) e DEPOIS (com ela). A
// comparação prova que só as 4 funções trocadas mudaram e que as mudanças das
// migrations anteriores (D3 e D3B) continuam valendo.
import assert from "node:assert/strict";
import { A, ADMIN, B, BASE, C, criarRunner, FUNC, GER, lerMigration, novoBanco } from "./baseFiscalPglite.mjs";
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
];
const NOVA = "20270101120000_fiscal_sem_limite.sql";
const TROCADAS = ["fiscal_admin_definir_limite", "fiscal_admin_definir_limite_padrao", "fiscal_liberacao_registrar_evento", "fiscal_limite_da_loja"];
const NOVAS = [
  "fiscal_admin_definir_sem_limite", "fiscal_admin_definir_sem_limite_padrao", "fiscal_admin_estado_v2", "fiscal_admin_lojas_v2",
  "fiscal_admin_uso_mes_v2", "fiscal_loja_sem_limite", "fiscal_meu_uso_v2", "fiscal_uso_e_limite_v2",
];

// O que as migrations fiscais usam e não criam (o resto do banco do MecApp, no mínimo).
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
const DADOS = `
INSERT INTO public.fiscal_config (id, user_id, spedy_company_id, ambiente) VALUES
  ('${CFG[ADMIN]}', '${ADMIN}', 'titular', 'producao'), ('${CFG[A]}', '${A}', 'teste-a', 'homologacao'),
  ('${CFG[B]}', '${B}', 'teste-b', 'homologacao'), ('${CFG[C]}', '${C}', 'teste-c', 'homologacao');
INSERT INTO public.fiscal_segredos (config_id, api_key_cifrada) VALUES ('${CFG[ADMIN]}', 'titular:v1'), ('${CFG[A]}', 'v1:ficticia');
`;
// notas_fiscais aqui é a REAL (etapa 1 + fase 4), não a réplica da base.
const baseSemNotas = () => {
  const ini = BASE.indexOf("CREATE TABLE public.notas_fiscais (");
  const marca = "REVOKE ALL ON public.notas_fiscais FROM anon, authenticated;";
  const fimNotas = BASE.indexOf(marca) + marca.length;
  assert.ok(ini > 0 && fimNotas > ini);
  return BASE.slice(0, ini) + BASE.slice(fimNotas);
};

async function banco() {
  const db = novoBanco();
  await db.exec(baseSemNotas());
  await db.exec(FORA_DO_FISCAL);
  await db.exec(CADASTRO);
  for (const m of CADEIA) {
    try {
      await db.exec(lerMigration(m));
    } catch (err) {
      throw new Error(`${m}: ${err.message}`);
    }
  }
  await db.exec(DADOS);
  return db;
}

const linhasDe = (db) => async (sql, p = []) => (await db.query(sql, p)).rows;
const funcoes = async (db) =>
  Object.fromEntries((await linhasDe(db)(`
    SELECT p.oid::regprocedure::text AS assinatura, p.proname AS nome, pg_get_functiondef(p.oid) AS def, p.proacl::text AS acl
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prokind = 'f'`)).map((f) => [f.assinatura, f]));
const checks = (db) => linhasDe(db)("SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype = 'c' ORDER BY 1, 2");
const politicas = (db) => linhasDe(db)("SELECT schemaname, tablename, policyname, cmd, roles::text, qual, with_check FROM pg_policies ORDER BY 1,2,3");
const gatilhos = (db) => linhasDe(db)("SELECT tgrelid::regclass::text AS t, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2");

const db0 = await banco();
const db = await banco();
const { teste, como, recusa, fim } = criarRunner(db);
const linhas = linhasDe(db);
const adm = (sql, p = [], gravar = true) => como("authenticated", ADMIN, sql, p, gravar);
const srv = (sql, p = [], gravar = false) => como("service_role", null, sql, p, gravar);
const semLimite = async (u) => (await srv("SELECT public.fiscal_loja_sem_limite($1) AS r", [u]))[0].r;
const legado = async (u) => (await srv("SELECT usadas, limite FROM public.fiscal_uso_e_limite($1)", [u]))[0];
const v2 = async (u) => (await srv("SELECT usadas, limite, sem_limite FROM public.fiscal_uso_e_limite_v2($1)", [u]))[0];
const historico = (n) => adm(`SELECT tipo, assunto, nome_loja, limite, detalhe, feito_por_email FROM public.fiscal_admin_historico_v2() LIMIT ${n}`);
const nEventos = async () => (await linhas("SELECT count(*)::int AS n FROM public.fiscal_liberacao_eventos"))[0].n;
const nota = (u, status = "autorizada", ambiente = "producao") =>
  db.query("INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente) VALUES ($1,'nfse','os',gen_random_uuid(),gen_random_uuid()::text,$2,$3)", [u, status, ambiente]);

await teste("regras do arquivo: BEGIN/COMMIT, sem DROP, DELETE ou TRUNCATE", () => {
  const sql = lerMigration(NOVA).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(sql, /^\s*BEGIN;/);
  assert.match(sql, /COMMIT;\s*$/);
  assert.doesNotMatch(sql, /\b(DROP|DELETE|TRUNCATE)\b/i);
});

const TABELAS = ["fiscal_liberacao_global", "fiscal_lojas_liberadas", "fiscal_liberacao_eventos", "fiscal_config", "fiscal_segredos", "notas_fiscais", "fiscal_empresas_producao"];
await teste("aplica DUAS vezes; inerte: dados iguais, padrão 50, ninguém sem limite, nenhum evento", async () => {
  await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [A]);
  await adm("SELECT public.fiscal_admin_definir_limite($1, 7)", [B]);
  const retrato = async () => Object.fromEntries(await Promise.all(TABELAS.map(async (t) => [t, (await linhas(`SELECT * FROM public.${t} ORDER BY 1`)).map(({ sem_limite, sem_limite_padrao, ...r }) => r)])));
  const antes = await retrato();
  await db.exec(lerMigration(NOVA));
  await db.exec(lerMigration(NOVA));
  assert.deepEqual(await retrato(), antes);
  assert.deepEqual(await linhas("SELECT limite_padrao_notas_mes, sem_limite_padrao FROM public.fiscal_liberacao_global"), [{ limite_padrao_notas_mes: 50, sem_limite_padrao: false }]);
  assert.deepEqual(await linhas("SELECT DISTINCT sem_limite FROM public.fiscal_lojas_liberadas"), [{ sem_limite: false }]);
  for (const [u, n] of [[ADMIN, 50], [A, 50], [B, 7], [C, 50]]) {
    assert.deepEqual(await v2(u), { usadas: 0, limite: n, sem_limite: false });
    assert.deepEqual(await legado(u), { usadas: 0, limite: n });
  }
});

await teste("CADEIA: só as 4 funções trocadas mudaram, só as 8 novas nasceram; permissões, CHECKs, políticas e gatilhos anteriores idênticos", async () => {
  const [f0, f1] = [await funcoes(db0), await funcoes(db)];
  const mudou = Object.keys(f0).filter((k) => f1[k]?.def !== f0[k].def).map((k) => f0[k].nome).sort();
  assert.deepEqual(mudou, TROCADAS);
  assert.deepEqual(Object.keys(f1).filter((k) => !f0[k]).map((k) => f1[k].nome).sort(), NOVAS);
  for (const k of Object.keys(f0)) assert.equal(f1[k].acl, f0[k].acl, `permissão de ${k}`);
  assert.deepEqual((await checks(db)).filter((c) => c.conname !== "fiscal_lojas_liberadas_sem_limite_check"), await checks(db0));
  assert.deepEqual(await politicas(db), await politicas(db0));
  assert.deepEqual(await gatilhos(db), await gatilhos(db0));
});

await teste("CADEIA: a mesma sequência de ações do painel dá o MESMO histórico antes e depois (chave, loja, limites, produção, CNPJ, vagas)", async () => {
  const rodar = async (banco1) => {
    const r = criarRunner(banco1);
    const l = linhasDe(banco1);
    const [{ n }] = await l("SELECT coalesce(max(id), 0) AS n FROM public.fiscal_liberacao_eventos");
    const a = (sql, p = []) => r.como("authenticated", ADMIN, sql, p, true);
    await a("SELECT public.fiscal_admin_definir_global(true)");
    await a("SELECT public.fiscal_admin_definir_global(false)");
    await a("SELECT public.fiscal_admin_definir_limite_padrao(30)");
    await a("SELECT public.fiscal_admin_definir_limite_padrao(50)");
    await a("SELECT public.fiscal_admin_definir_limite($1, 10)", [C]);
    await a("SELECT public.fiscal_admin_definir_limite($1, 0)", [C]);
    await a("SELECT public.fiscal_admin_definir_limite($1, NULL)", [C]);
    await a("SELECT public.fiscal_admin_liberar_loja($1, true, 'x')", [C]);
    await a("SELECT public.fiscal_admin_liberar_loja($1, true, 'x')", [C]);
    for (const d of ["liberada", "bloqueada", "nao_decidida"]) await a("SELECT public.fiscal_admin_definir_producao_loja($1, $2)", [C, d]);
    await a("SELECT public.fiscal_admin_definir_producao_automatica(true, 'LIGAR')");
    await a("SELECT public.fiscal_admin_definir_producao_automatica(false)");
    await a("SELECT public.fiscal_admin_definir_vagas(40, 2)");
    await a("SELECT public.fiscal_admin_definir_vagas(30, 1)");
    return l("SELECT tipo, assunto, loja_id, ligada, limite, detalhe, observacao, feito_por FROM public.fiscal_liberacao_eventos WHERE id > $1 ORDER BY id", [n]);
  };
  const [h0, h1] = [await rodar(db0), await rodar(db)];
  assert.ok(h0.length >= 16, `só ${h0.length} eventos`);
  assert.deepEqual(h1, h0);
});

await teste("CADEIA (D3B): liberar congela o CNPJ; CNPJ trocado recusa; devolver vaga grava histórico", async () => {
  await adm("SELECT public.fiscal_admin_definir_producao_loja($1,'liberada')", [A]);
  const congelado = async () => (await linhas("SELECT producao_cnpj FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [A]))[0].producao_cnpj;
  assert.equal(await congelado(), CNPJ[A]);
  // Marcar e desmarcar sem limite não mexe no CNPJ, na liberação nem na decisão.
  const antes = (await linhas("SELECT liberada, observacao, producao_decisao, producao_cnpj FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [A]))[0];
  await adm("SELECT public.fiscal_admin_definir_sem_limite($1)", [A]);
  await adm("SELECT public.fiscal_admin_definir_limite($1, NULL)", [A]);
  assert.deepEqual((await linhas("SELECT liberada, observacao, producao_decisao, producao_cnpj FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [A]))[0], antes);
  const iniciar = async (cnpj) => (await srv("SELECT * FROM public.fiscal_producao_iniciar($1,$2,$3)", [A, CFG[A], cnpj], true))[0];
  assert.equal((await iniciar("12345678000195")).resultado, "cnpj_diferente");
  const r = await iniciar(CNPJ[A]);
  assert.equal(r.resultado, "criar");
  await recusa(adm("SELECT public.fiscal_admin_devolver_vaga($1,'DEVOLVER')", [r.empresa_id]), /em andamento/);
  await db.query("UPDATE public.fiscal_empresas_producao SET tentativa_ate = now() - interval '1 second'");
  assert.equal((await adm("SELECT public.fiscal_admin_devolver_vaga($1,'DEVOLVER') AS r", [r.empresa_id]))[0].r, true);
  assert.deepEqual(await historico(1), [{ tipo: "loja", assunto: "producao_vagas", nome_loja: "João Celulares", limite: null, detalhe: "vaga devolvida (estava reservada)", feito_por_email: "adriel@mecapp.test" }]);
});

await teste("CADEIA (franquia D3B): rejeitada não conta; teste não conta; vale nas leituras antigas e nas v2", async () => {
  for (const s of ["autorizada", "cancelada", "processando", "rejeitada", "erro"]) await nota(A, s);
  await nota(A, "autorizada", "homologacao");
  assert.equal((await legado(A)).usadas, 3);
  assert.equal((await v2(A)).usadas, 3);
});

await teste("ORDEM das regras: loja sem limite > número da loja (inclusive 0) > padrão sem limite > número padrão", async () => {
  await adm("SELECT public.fiscal_admin_definir_sem_limite_padrao()");
  assert.deepEqual(await v2(A), { usadas: 3, limite: null, sem_limite: true });
  assert.deepEqual(await v2(ADMIN), { usadas: 0, limite: null, sem_limite: true }, "fora da tabela: segue o padrão");
  assert.deepEqual(await v2(B), { usadas: 0, limite: 7, sem_limite: false }, "número próprio VENCE");
  await adm("SELECT public.fiscal_admin_definir_limite($1, 0)", [C]);
  assert.deepEqual(await v2(C), { usadas: 0, limite: 0, sem_limite: false }, "0 = nenhuma nota");
  await adm("SELECT public.fiscal_admin_definir_limite_padrao(50)");
  assert.deepEqual(await v2(A), { usadas: 3, limite: 50, sem_limite: false });
  await adm("SELECT public.fiscal_admin_definir_sem_limite($1)", [C]);
  assert.deepEqual([await semLimite(C), await semLimite(A), await semLimite(B)], [true, false, false]);
  assert.equal(await semLimite(null), false);
  assert.deepEqual(await linhas("SELECT liberada, limite_notas_mes, sem_limite FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [C]), [{ liberada: true, limite_notas_mes: null, sem_limite: true }]);
});

await teste("código antigo com loja sem limite: recebe 100000 (não bloqueia, não vira 0)", async () => {
  assert.deepEqual(await legado(C), { usadas: 0, limite: 100000 });
  assert.equal((await adm("SELECT limite_efetivo FROM public.fiscal_admin_lojas() WHERE user_id = $1", [C]))[0].limite_efetivo, 100000);
});

await teste("histórico: um evento por mudança, com 'sem limite', quem fez, e a volta ao mesmo número; repetir não grava", async () => {
  await adm("SELECT public.fiscal_admin_definir_limite($1, 7)", [C]);
  let n = await nEventos();
  const passo = async (sql, p, esperado) => {
    await adm(sql, p);
    assert.equal(await nEventos(), ++n, sql);
    const [e] = await historico(1);
    assert.deepEqual([e.tipo, e.assunto, e.limite, e.detalhe, e.feito_por_email], [...esperado, "adriel@mecapp.test"]);
  };
  await passo("SELECT public.fiscal_admin_definir_sem_limite_padrao()", [], ["limite_padrao", "homologacao", null, "sem limite"]);
  await adm("SELECT public.fiscal_admin_definir_sem_limite_padrao()");
  assert.equal(await nEventos(), n);
  await passo("SELECT public.fiscal_admin_definir_limite_padrao(50)", [], ["limite_padrao", "homologacao", 50, null]);
  await passo("SELECT public.fiscal_admin_definir_sem_limite($1)", [C], ["limite_loja", "homologacao", null, "sem limite"]);
  await adm("SELECT public.fiscal_admin_definir_sem_limite($1)", [C]);
  assert.equal(await nEventos(), n);
  await passo("SELECT public.fiscal_admin_definir_limite($1, NULL)", [C], ["limite_loja", "homologacao", null, null]);
  // Loja nova na tabela: entra NÃO liberada, com o evento da loja e o do limite.
  await adm("SELECT public.fiscal_admin_definir_sem_limite($1)", [ADMIN]);
  assert.equal(await nEventos(), n + 2);
  assert.deepEqual(await linhas("SELECT liberada, sem_limite FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [ADMIN]), [{ liberada: false, sem_limite: true }]);
});

await teste("CHECK: sem limite e número próprio nunca juntos; faixa 0 a 100000 e loja inexistente continuam recusadas", async () => {
  await recusa(db.query("UPDATE public.fiscal_lojas_liberadas SET sem_limite = true, limite_notas_mes = 5 WHERE user_id = $1", [C]), /sem_limite_check/);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite($1, 100001)", [C]), /intervalo/);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite_padrao(NULL)"), /intervalo/);
  await recusa(adm("SELECT public.fiscal_admin_definir_sem_limite(NULL)"), /Informe/);
  await recusa(adm("SELECT public.fiscal_admin_definir_sem_limite('00000000-0000-0000-0000-000000009999')"), /não encontrado/);
});

await teste("permissões: gravação e painel só admin; leitura do servidor fechada ao navegador; dono só lê o próprio uso", async () => {
  for (const sql of ["SELECT * FROM public.fiscal_admin_estado_v2()", "SELECT * FROM public.fiscal_admin_lojas_v2()", "SELECT * FROM public.fiscal_admin_uso_mes_v2(NULL)",
    `SELECT public.fiscal_admin_definir_sem_limite('${B}')`, "SELECT public.fiscal_admin_definir_sem_limite_padrao()"]) {
    for (const uid of [A, FUNC, GER, null]) await recusa(como("authenticated", uid, sql), /Acesso negado/);
    await recusa(como("anon", null, sql), /permission denied/);
  }
  for (const sql of [`SELECT public.fiscal_loja_sem_limite('${B}')`, `SELECT * FROM public.fiscal_uso_e_limite_v2('${B}')`]) {
    for (const [papel, uid] of [["anon", null], ["authenticated", A], ["authenticated", ADMIN]]) await recusa(como(papel, uid, sql), /permission denied/);
  }
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_meu_uso_v2()"), /permission denied/);
  assert.deepEqual(await como("authenticated", null, "SELECT * FROM public.fiscal_meu_uso_v2()"), []);
  const meu = async (u) => (await como("authenticated", u, "SELECT usadas, limite, sem_limite FROM public.fiscal_meu_uso_v2()"))[0];
  assert.deepEqual(await meu(A), { usadas: 3, limite: 50, sem_limite: false });
  assert.deepEqual(await meu(ADMIN), { usadas: 0, limite: null, sem_limite: true });
});

await teste("painel v2: estado, lojas e uso com sem limite próprio e herdado do padrão; o total de notas não muda", async () => {
  await adm("SELECT public.fiscal_admin_definir_sem_limite_padrao()");
  assert.deepEqual(await adm("SELECT ligada, limite_padrao, sem_limite_padrao FROM public.fiscal_admin_estado_v2()"), [{ ligada: false, limite_padrao: 50, sem_limite_padrao: true }]);
  const lojas = Object.fromEntries((await adm("SELECT user_id, limite_notas_mes, sem_limite, limite_efetivo, sem_limite_efetivo, usadas_mes FROM public.fiscal_admin_lojas_v2()")).map(({ user_id, ...r }) => [user_id, Object.values(r)]));
  assert.deepEqual(lojas, { [ADMIN]: [null, true, null, true, 0], [A]: [null, false, null, true, 3], [B]: [7, false, 7, false, 0], [C]: [null, false, null, true, 0] });
  const [u1, u2] = [await adm("SELECT user_id, usadas FROM public.fiscal_admin_uso_mes(NULL)"), await adm("SELECT user_id, usadas, limite, sem_limite FROM public.fiscal_admin_uso_mes_v2(NULL)")];
  assert.deepEqual(u2.map(({ user_id, usadas }) => ({ user_id, usadas })), u1);
  assert.deepEqual(u2[0], { user_id: A, usadas: 3, limite: null, sem_limite: true });
});

await teste("voltar atrás pelo SQL do cabeçalho: tudo volta ao padrão 50", async () => {
  await db.exec("UPDATE public.fiscal_liberacao_global SET sem_limite_padrao = false WHERE id; UPDATE public.fiscal_lojas_liberadas SET sem_limite = false WHERE sem_limite;");
  for (const [u, n] of [[ADMIN, 50], [A, 50], [B, 7], [C, 50]]) assert.equal((await v2(u)).limite, n);
});

await db0.close();
fim();
