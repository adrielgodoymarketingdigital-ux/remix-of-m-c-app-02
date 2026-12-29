// Fase 6 (20270103120000): perfis fiscais da loja, RLS, confirmação, modelos,
// ICMS-ST no item e "Começar do zero", sobre a CADEIA COMPLETA das migrations
// fiscais em PGlite. Só dados fictícios; nenhum acesso ao Supabase.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/perfis-loja-6-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, BASE, C, criarRunner, FUNC, GER, lerMigration, novoBanco } from "./baseFiscalPglite.mjs";
import { CADASTRO } from "./baseProducaoD3.mjs";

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
];
const NOVA = "20270103120000_fiscal_perfis_loja.sql";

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
INSERT INTO public.fiscal_perfis_tributarios (nome, tipo_item, regime_tributario, cfop, csosn_cst, validado_por, validado_em)
  VALUES ('Perfil antigo validado', 'produto', 'lucro_presumido', '5102', '00', 'Contador', '2026-12-01');
INSERT INTO public.fiscal_lojas_liberadas (user_id, liberada) VALUES ('${A}', true), ('${B}', true)
  ON CONFLICT (user_id) DO UPDATE SET liberada = true;
ALTER TABLE public.ordens_servico ENABLE ROW LEVEL SECURITY;
CREATE POLICY os_t ON public.ordens_servico TO authenticated USING (user_id = auth.uid() OR public.is_funcionario_of(user_id));
`);
const { teste, como, recusa, fim } = criarRunner(db);
const linhas = async (sql, p = []) => (await db.query(sql, p)).rows;
const todos = () => linhas("SELECT * FROM public.fiscal_perfis_tributarios ORDER BY id");
const catalogo = () => linhas("SELECT * FROM public._zerar_catalogo() ORDER BY ordem");
const antes = await todos();
const catAntes = await catalogo();
await db.exec(lerMigration(NOVA));
const depois = await todos();
const defs = () => linhas(`SELECT p.proname, pg_get_functiondef(p.oid) AS d, p.proacl::text AS acl FROM pg_proc p
  WHERE p.proname IN ('os_item_avulso_dados_fiscais', 'os_item_icms_st', '_zerar_catalogo', 'fiscal_perfil_loja_confirmacao') ORDER BY 1`);
const politicas = () => linhas("SELECT * FROM pg_policies WHERE tablename = 'fiscal_perfis_tributarios' ORDER BY policyname");

const PRONTO = { nome: "Peça nacional", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", aliquota_credito_sn: null, ativo: true };
const criar = async (uid, extra = {}, confirmar = true, gravar = true, dono = uid) => {
  const l = { ...PRONTO, ...extra };
  return (await como("authenticated", uid, `INSERT INTO public.fiscal_perfis_tributarios
    (user_id, nome, cfop, csosn_cst, origem, pis_cofins, aliquota_credito_sn, tipo_item, ativo, confirmado_em)
    VALUES ($1,$2,$3,$4,$5,$6,$7,'produto',$8,$9) RETURNING id, confirmado_em, confirmado_por`,
    [dono, l.nome, l.cfop, l.csosn_cst, l.origem, l.pis_cofins, l.aliquota_credito_sn, l.ativo, confirmar ? "2001-01-01T00:00:00Z" : null], gravar))[0];
};
const mudar = (uid, id, set, gravar = true) =>
  como("authenticated", uid, `UPDATE public.fiscal_perfis_tributarios SET ${set} WHERE id = '${id}' RETURNING *`, [], gravar);
const ver = (uid) => como("authenticated", uid, "SELECT id, user_id FROM public.fiscal_perfis_tributarios");

await teste("arquivo: BEGIN/COMMIT, sem DROP, DELETE nem TRUNCATE", () => {
  const sql = lerMigration(NOVA).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").replace("ON DELETE CASCADE", "");
  assert.match(sql.trim(), /^BEGIN;[\s\S]*COMMIT;$/);
  assert.doesNotMatch(sql, /\b(DROP|DELETE|TRUNCATE)\b/i);
});

await teste("modelos: PIS/COFINS 49 em todos, origem vazia, 6403 vira 202, entra o 101; nenhum validado", () => {
  const m = depois.filter((p) => p.nome.startsWith("Peça"));
  assert.deepEqual(m.map((p) => `${p.cfop}/${p.csosn_cst}`).sort(), ["5102/101", "5102/102", "5405/500", "6102/102", "6403/202"]);
  for (const p of m) assert.deepEqual([p.pis_cofins, p.origem, p.validado_em, p.user_id, p.aliquota_credito_sn], ["49", null, null, null, null], p.nome);
  const velho = (l) => { const { user_id: _a, confirmado_em: _b, confirmado_por: _c, aliquota_credito_sn: _d, ...r } = l.find((p) => p.nome === "Perfil antigo validado"); return r; };
  assert.deepEqual(velho(depois), velho(antes));
});

await teste("rodar de novo não muda nada (linhas, funções, privilégios, policies, catálogo)", async () => {
  const foto = async () => JSON.stringify([await todos(), await defs(), await politicas(), await catalogo()]);
  const x = await foto();
  await db.exec(lerMigration(NOVA));
  assert.equal(await foto(), x);
});

await teste("modelo que o Adriel já validou não é alterado ao rodar de novo", async () => {
  const w = "nome = 'Peça — ST, fora do estado (recolher ST)'";
  await db.exec(`UPDATE public.fiscal_perfis_tributarios SET validado_em = '2027-01-10', csosn_cst = '500', pis_cofins = NULL WHERE ${w}`);
  await db.exec(lerMigration(NOVA));
  assert.deepEqual(await linhas(`SELECT csosn_cst, pis_cofins FROM public.fiscal_perfis_tributarios WHERE ${w}`), [{ csosn_cst: "500", pis_cofins: null }]);
  await db.exec(`UPDATE public.fiscal_perfis_tributarios SET validado_em = NULL, csosn_cst = '202', pis_cofins = '49' WHERE ${w}`);
});

const a = await criar(A);
const b = await criar(B, { nome: "Da loja B" });
await teste("confirmação: data e autor são do servidor, não do navegador", () => {
  assert.equal(a.confirmado_por, A);
  assert.ok(new Date(a.confirmado_em).getFullYear() > 2001);
});

await teste("RLS: dono A não vê o perfil do dono B; todos veem os modelos globais ativos; anônimo nada", async () => {
  const de = async (uid) => [...new Set((await ver(uid)).map((l) => l.user_id))].filter(Boolean);
  assert.deepEqual(await de(A), [A]);
  assert.deepEqual(await de(B), [B]);
  assert.deepEqual(await de(C), []);
  assert.deepEqual(await de(GER), []);
  assert.deepEqual((await de(ADMIN)).sort(), [A, B].sort());
  assert.equal((await ver(C)).length, 6);
  await recusa(como("anon", null, "SELECT id FROM public.fiscal_perfis_tributarios"), /permission denied/);
});

await teste("funcionário lê os do dono e não escreve (nem para o dono, nem para si); gerente e loja não liberada também não", async () => {
  assert.ok((await ver(FUNC)).some((l) => l.id === a.id));
  assert.ok(!(await ver(FUNC)).some((l) => l.id === b.id));
  await recusa(criar(FUNC, {}, true, false, A), /row-level security/);
  await recusa(criar(FUNC, {}, true, false), /row-level security/);
  await recusa(criar(GER, {}, true, false), /row-level security/);
  await recusa(criar(C, {}, true, false), /row-level security/);
  assert.equal((await mudar(FUNC, a.id, "nome = 'x'", false)).length, 0);
});

await teste("dono não grava para outro, não altera o de outro, nem o modelo global, nem troca o dono; ninguém apaga", async () => {
  await recusa(criar(A, {}, true, false, B), /row-level security/);
  await recusa(criar(A, {}, true, false, null), /row-level security/);
  assert.equal((await mudar(A, b.id, "nome = 'x'", false)).length, 0);
  assert.equal((await mudar(A, depois.find((p) => p.cfop === "6403").id, "nome = 'x'", false)).length, 0);
  assert.equal((await mudar(ADMIN, b.id, "nome = 'x'", false)).length, 0);
  for (const s of [`user_id = '${B}'`, "validado_em = now()", `confirmado_por = '${B}'`, "regime_tributario = 'mei'"]) await recusa(mudar(A, a.id, s, false), /permission denied/);
  await recusa(como("authenticated", A, `DELETE FROM public.fiscal_perfis_tributarios WHERE id = '${a.id}'`), /permission denied/);
  await recusa(db.query(`UPDATE public.fiscal_perfis_tributarios SET user_id = '${B}' WHERE id = '${a.id}'`), /não pode ser trocado/);
});

await teste("admin do MecApp cria e altera os perfis da própria loja", async () => {
  assert.equal((await criar(ADMIN, {}, true, false)).confirmado_por, ADMIN);
});

await teste("perfil alterado depois da confirmação volta a pendente; ativar/desativar não mexe; reconfirmar vale", async () => {
  assert.ok((await mudar(A, a.id, "ativo = false"))[0].confirmado_em);
  assert.ok((await mudar(A, a.id, "ativo = true"))[0].confirmado_em);
  for (const s of ["origem = '1'", "nome = 'Outro nome'", "cfop = '6102'", "pis_cofins = '99'", "csosn_cst = '103'"]) {
    await mudar(A, a.id, "confirmado_em = now() + interval '1 day'");
    const r = (await mudar(A, a.id, s))[0];
    assert.deepEqual([r.confirmado_em, r.confirmado_por], [null, null], s);
  }
  // Mandar a data antiga junto com a mudança não engana o gatilho.
  await mudar(A, a.id, "confirmado_em = now() + interval '1 day'");
  assert.equal((await mudar(A, a.id, "origem = '2', confirmado_em = confirmado_em"))[0].confirmado_em, null);
  const r = (await mudar(A, a.id, "origem = '0', cfop = '5102', csosn_cst = '102', pis_cofins = '49', confirmado_em = '2001-01-01'"))[0];
  assert.equal(r.confirmado_por, A);
  assert.ok(new Date(r.confirmado_em).getFullYear() > 2001);
});

await teste("CHECKs: formato sempre; completo só para confirmar; alíquota obrigatória no 101 e no 201", async () => {
  for (const x of [{ cfop: "51" }, { cfop: "51O2" }, { csosn_cst: "104" }, { csosn_cst: "00" }, { origem: "9" }, { pis_cofins: "4" }]) await recusa(criar(A, x, false, false), /fiscal_perfis_loja_formato/);
  for (const x of [{ aliquota_credito_sn: 0 }, { aliquota_credito_sn: -1 }, { aliquota_credito_sn: 100.5 }]) await recusa(criar(A, { csosn_cst: "101", ...x }, false, false), /fiscal_perfis_aliquota_credito/);
  for (const x of [{ cfop: null }, { csosn_cst: null }, { origem: null }, { pis_cofins: null }, { csosn_cst: "101" }, { csosn_cst: "201" }]) {
    await criar(A, x, false, false); // rascunho pode
    await recusa(criar(A, x, true, false), /fiscal_perfis_loja_confirmado_completo/);
  }
  await criar(A, { csosn_cst: "101", aliquota_credito_sn: 1.25 }, true, false);
  await criar(A, { csosn_cst: "202", cfop: "6403" }, true, false);
});

const OS = "aaaaaaaa-0000-4000-8000-000000000001";
const AV = { servicos_realizados: [{ id: "s", preco: 10 }], produtos_utilizados: [{ id: "avulso-1", nome: "Tela", avulso: true, preco_total: 100 }, { id: "prod-1", nome: "Capa", preco_total: 20 }] };
await db.query("INSERT INTO public.ordens_servico (id, user_id, avarias) VALUES ($1,$2,$3)", [OS, A, AV]);
const rpc = (nome, uid, item, dados, gravar = false) => como("authenticated", uid, `SELECT public.${nome}($1,$2,$3) AS r`, [OS, item, dados], gravar);
await teste("Informar dados fiscais: aceita o perfil da própria loja; recusa pendente, desativado, de outra loja e modelo", async () => {
  const linha = (perfil) => rpc("os_item_avulso_dados_fiscais", A, "avulso-1", { modo: "linha", ncm: "85171300", unidade: "UN", perfil_tributario_id: perfil });
  assert.deepEqual((await linha(a.id))[0].r, { ok: true });
  assert.deepEqual((await linha(depois.find((p) => p.nome === "Perfil antigo validado").id))[0].r, { ok: true });
  const pendente = await criar(A, { nome: "Pendente" }, false);
  const desativado = await criar(A, { nome: "Desativado", ativo: false });
  for (const id of [pendente.id, desativado.id, b.id, depois.find((p) => p.cfop === "6403").id]) await recusa(linha(id), /perfil_invalido/);
});

const ST = { modalidade: 4, base: 150, aliquota: 18, valor: 27 };
await teste("ICMS-ST no item: grava só a linha pedida (avulsa ou de estoque), limpa com NULL", async () => {
  const av = async () => (await linhas("SELECT avarias FROM public.ordens_servico WHERE id = $1", [OS]))[0].avarias;
  await rpc("os_item_icms_st", A, "prod-1", ST, true);
  assert.deepEqual(await av(), { ...AV, produtos_utilizados: [AV.produtos_utilizados[0], { ...AV.produtos_utilizados[1], icms_st: ST }] });
  await rpc("os_item_icms_st", A, "avulso-1", { ...ST, valor: 27.05 }, true);
  for (const valor of [0.01, 12.5, 26.94, 27, 27.05]) assert.deepEqual((await rpc("os_item_icms_st", A, "prod-1", { ...ST, valor }))[0].r, { ok: true }, String(valor));
  // Teto sem arredondar, igual ao TypeScript: 10,01 × 18,56% + 0,05 = 1,907856.
  await rpc("os_item_icms_st", A, "prod-1", { modalidade: 4, base: 10.01, aliquota: 18.56, valor: 1.9 });
  await recusa(rpc("os_item_icms_st", A, "prod-1", { modalidade: 4, base: 10.01, aliquota: 18.56, valor: 1.91 }), /st_invalido/);
  await rpc("os_item_icms_st", A, "avulso-1", null, true);
  await rpc("os_item_icms_st", A, "prod-1", null, true);
  assert.deepEqual(await av(), AV);
});
await teste("ICMS-ST no item: recusa falta de campo, texto, valor zero, negativo ou acima do teto, outro usuário, funcionário, item inexistente e OS com nota", async () => {
  for (const x of [{ base: undefined }, { modalidade: null }, { aliquota: "18" }, { modalidade: 7 }, { modalidade: 1.5 }, { base: 0 }, { aliquota: 101 }, { valor: 0 }, { valor: -1 }, { valor: 27.06 }, { valor: 150 }, { valor: 20.001 }, { base: 150.001 }]) {
    await recusa(rpc("os_item_icms_st", A, "prod-1", { ...ST, ...x }), /st_invalido/);
  }
  await recusa(rpc("os_item_icms_st", A, "prod-1", []), /st_invalido/);
  for (const uid of [B, FUNC, ADMIN]) await recusa(rpc("os_item_icms_st", uid, "prod-1", ST), /os_nao_encontrada/);
  await recusa(rpc("os_item_icms_st", A, "nao-existe", ST), /item_nao_encontrado/);
  await recusa(como("anon", null, "SELECT public.os_item_icms_st($1,'prod-1',NULL)", [OS]), /permission denied/);
  await db.query("INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, referencia, status, ambiente) VALUES ($1,'nfe','os',$2,'r','processando','homologacao')", [A, OS]);
  await recusa(rpc("os_item_icms_st", A, "prod-1", ST), /nota_existente/);
});

await teste("Começar do zero: a tabela sai de GLOBAL e vira MANTER do dono; resto do catálogo igual; função segue fechada", async () => {
  const cat = await catalogo();
  const t = "public.fiscal_perfis_tributarios";
  assert.deepEqual(cat.filter((c) => c.tabela === t).map((c) => [c.ordem, c.lista, c.filtro]), [[1075, "MANTER", "user_id = $1"]]);
  assert.deepEqual(cat.filter((c) => c.tabela !== t), catAntes.filter((c) => c.tabela !== t));
  await recusa(como("authenticated", A, "SELECT * FROM public._zerar_catalogo()"), /permission denied/);
});

await teste("rollback do cabeçalho: REVOKE na tabela tira a escrita do lojista e mantém a leitura", async () => {
  await db.exec("BEGIN; REVOKE INSERT, UPDATE ON public.fiscal_perfis_tributarios FROM authenticated; COMMIT;");
  await recusa(criar(A, {}, true, false), /permission denied/);
  await recusa(mudar(A, a.id, "nome = 'x'", false), /permission denied/);
  assert.ok((await ver(A)).some((l) => l.id === a.id));
});
fim();
