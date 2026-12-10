// Teste da migration do programa de indicação (fase 1) num Postgres 17 local
// (PGlite, WebAssembly). NÃO toca em produção: monta uma réplica mínima das
// tabelas que a migration lê (assinaturas, pagamentos_pix, profiles,
// configuracoes_loja, loja_funcionarios, historico_bloqueios, user_roles,
// auth.users) e os papéis do Supabase.
//
// Rodar (o PGlite não é dependência do projeto; 0.3.4 quebra em RAISE):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/indicacao-fase1/teste-pglite.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = ler("supabase/migrations/20261210120000_indicacao_fase1_base.sql");
const ROLLBACK = ler("scripts/indicacao-fase1/rollback.sql");
const DIAGNOSTICO = ler("scripts/indicacao-fase1/diagnostico-ativos.sql");
const VERIFICACAO = ler("scripts/indicacao-fase1/verificacao.sql");

const BASE = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, created_at timestamptz DEFAULT now());
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('admin','user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TYPE public.plano_tipo AS ENUM ('demonstracao','trial','basico_mensal','intermediario_mensal','profissional_mensal','basico_anual','intermediario_anual','profissional_anual','admin','free','profissional_ultra_mensal','profissional_ultra_anual');
CREATE TYPE public.status_assinatura AS ENUM ('active','canceled','incomplete','incomplete_expired','past_due','trialing','unpaid');
CREATE TABLE public.assinaturas (user_id uuid PRIMARY KEY, plano_tipo public.plano_tipo, status public.status_assinatura,
  data_inicio timestamptz, data_fim timestamptz, bloqueado_admin boolean, liberacao_temp_id uuid,
  payment_provider text, pagarme_subscription_id text, stripe_subscription_id text);
GRANT SELECT ON public.assinaturas TO authenticated;
CREATE TABLE public.pagamentos_pix (user_id uuid, status text, paid_at timestamptz, plano_tipo text);
CREATE TABLE public.profiles (user_id uuid, celular text);
CREATE TABLE public.configuracoes_loja (user_id uuid, cnpj text);
CREATE TABLE public.loja_funcionarios (loja_user_id uuid, funcionario_user_id uuid, eh_dono boolean);
CREATE TABLE public.historico_bloqueios (user_id uuid, acao text, motivo text, created_at timestamptz);
`;

let falhas = 0;
let total = 0;
function caso(nome, fn) {
  total += 1;
  try { fn(); console.log("  ok  " + nome); }
  catch (e) { falhas += 1; console.log("  FALHOU " + nome + "\n        " + e.message); }
}

const db = new PGlite();
await db.exec(BASE);

// Diagnóstico ANTES da migration (coluna concedido_admin_em ainda não existe).
const diagAntes = await db.query(DIAGNOSTICO);
caso("diagnóstico roda antes da migration", () => assert.ok(Array.isArray(diagAntes.rows)));

await db.exec(MIGRATION);
await db.exec(MIGRATION); // reexecutável
caso("migration roda duas vezes sem erro", () => assert.ok(true));

const u = {};
const nomes = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "FUNC", "VELHO", "ALIAS", "CEL", "CNPJ", "TENT"];
for (const n of nomes) {
  const email = n === "ALIAS" ? "a.l.f.a+promo@gmail.com" : `${n.toLowerCase()}@x.com`;
  const r = await db.query(
    `INSERT INTO auth.users (email, created_at) VALUES ($1, now() - ($2 || ' days')::interval) RETURNING id`,
    [email, n === "VELHO" ? "30" : "0"]);
  u[n] = r.rows[0].id;
}
await db.query(`UPDATE auth.users SET email = 'alfa@gmail.com' WHERE id = $1`, [u.A]);
await db.query(`INSERT INTO public.profiles VALUES ($1, '(11) 99999-0000'), ($2, '+55 11 99999-0000')`, [u.A, u.CEL]);
await db.query(`INSERT INTO public.configuracoes_loja VALUES ($1, '12.345.678/0001-90'), ($2, '12345678000190')`, [u.A, u.CNPJ]);
await db.query(`INSERT INTO public.loja_funcionarios VALUES ($1, $2, false), ($1, $1, true)`, [u.A, u.FUNC]);

async function como(id, sql, params = []) {
  await db.exec(`BEGIN; SET LOCAL role authenticated; SET LOCAL "request.jwt.claims" = '{"sub":"${id}","role":"authenticated"}';`);
  try { const r = await db.query(sql, params); await db.exec("COMMIT"); return r.rows; }
  catch (e) { await db.exec("ROLLBACK"); return { erro: e.message }; }
}
async function comoAnon(sql) {
  await db.exec(`BEGIN; SET LOCAL role anon;`);
  try { const r = await db.query(sql); await db.exec("COMMIT"); return r.rows; }
  catch (e) { await db.exec("ROLLBACK"); return { erro: e.message }; }
}
const vincular = async (quem, codigo) => (await como(u[quem], `SELECT public.indicacao_vincular($1) AS v`, [codigo]))[0].v;

// ---- código do dono A
const r0 = (await como(u.A, `SELECT * FROM public.indicacao_meu_resumo()`))[0];
caso("resumo cria código de 6 caracteres sem 0/O/1/I/L", () => assert.match(r0.codigo, /^[2-9A-HJKMNP-Z]{6}$/));
caso("resumo vazio: 0 total, faixa 0", () => { assert.equal(r0.total, 0); assert.equal(r0.faixa_percentual, 0); });
const r0b = (await como(u.A, `SELECT * FROM public.indicacao_meu_resumo()`))[0];
caso("código é estável entre chamadas", () => assert.equal(r0b.codigo, r0.codigo));
const cod = r0.codigo;

// ---- vínculos
for (const n of ["B", "C", "D", "E", "F", "G", "H", "I", "J", "K"]) {
  const v = await vincular(n, cod.toLowerCase()); // minúsculo também vale
  caso(`vincula ${n}`, () => assert.equal(v, "ok"));
}
const bDeNovo = await vincular("B", cod);
caso("mesma conta não vincula de novo (ja_vinculado)", () => assert.equal(bDeNovo, "ja_vinculado"));

const recusas = {
  "próprio dono (A)": await vincular("A", cod),
  "funcionário": await vincular("FUNC", cod),
  "conta com 30 dias": await vincular("VELHO", cod),
  "alias do Gmail": await vincular("ALIAS", cod),
  "mesmo celular": await vincular("CEL", cod),
  "mesmo CNPJ": await vincular("CNPJ", cod),
};
for (const [nome, v] of Object.entries(recusas)) caso(`recusa ${nome} com 'nao_vinculado'`, () => assert.equal(v, "nao_vinculado"));

// código inexistente responde IGUAL a código válido recusado
const inexistente = await vincular("TENT", "ZZZZZZ");
caso("código inexistente = 'nao_vinculado' (igual às recusas)", () => assert.equal(inexistente, "nao_vinculado"));
// limite de tentativas: TENT já usou 1; mais 9 = 10; a 11ª com código VÁLIDO é recusada
for (let i = 0; i < 9; i++) await vincular("TENT", "ZZZZZZ");
const depoisDoLimite = await vincular("TENT", cod);
caso("11ª tentativa recusada mesmo com código válido", () => assert.equal(depoisDoLimite, "nao_vinculado"));
const nTent = await db.query(`SELECT tentativas FROM public.indicacao_tentativas WHERE user_id = $1`, [u.TENT]);
caso("contador de tentativas = 11", () => assert.equal(nTent.rows[0].tentativas, 11));

// ---- assinaturas dos indicados
async function ass(id, plano, status, fimDias, x = {}) {
  await db.query(
    `INSERT INTO public.assinaturas (user_id, plano_tipo, status, data_inicio, data_fim, bloqueado_admin, liberacao_temp_id, payment_provider, pagarme_subscription_id, stripe_subscription_id, concedido_admin_em)
     VALUES ($1, $2, $3, now() - ($10 || ' minutes')::interval, now() + ($4 || ' days')::interval, $5, $6, $7, $8, $9, $11)`,
    [id, plano, status, String(fimDias), x.bloq ?? false, x.lib ?? null, x.prov ?? null, x.sub ?? null, x.stripe ?? null, String(x.inicioMinAtras ?? 0), x.concedido ?? null]);
}
// ATIVOS (3): B cartão, C PIX, H Ticto em carência
await ass(u.B, "profissional_mensal", "active", 20, { prov: "pagarme", sub: "sub_1" });
await ass(u.C, "basico_mensal", "active", 20, { prov: "pagarme" });
await db.query(`INSERT INTO public.pagamentos_pix VALUES ($1, 'paid', now() - interval '10 days', 'basico_mensal')`, [u.C]);
await ass(u.H, "intermediario_mensal", "active", -1, { prov: "ticto" });
// INATIVOS
await ass(u.D, "trial", "trialing", 10);                                                    // trial
await ass(u.E, "profissional_mensal", "active", 20);                                        // sem prova (manual)
await ass(u.F, "profissional_mensal", "past_due", 1, { prov: "pagarme", sub: "s" });        // atrasado
// G: concessão MARCADA sobre ex-cliente de cartão (sub antigo ficou gravado)
await db.query(`INSERT INTO public.assinaturas (user_id, plano_tipo, status, data_inicio, data_fim, payment_provider, pagarme_subscription_id, concedido_admin_em)
  VALUES ($1, 'profissional_mensal', 'active', now(), now() + interval '30 days', 'pagarme', 'sub_velho', now())`, [u.G]);
// I: cancelado dentro do prazo pago
await ass(u.I, "profissional_mensal", "canceled", 15, { prov: "pagarme", sub: "s" });
// J: concessão LEGADA (sem marca): desbloqueio da admin-grant-access no instante de data_inicio
await ass(u.J, "profissional_mensal", "active", 20, { prov: "pagarme", sub: "s" });
await db.query(`INSERT INTO public.historico_bloqueios VALUES ($1, 'desbloqueio', 'Acesso concedido: profissional_mensal por 30 dias', now())`, [u.J]);
// K: pagante PIX que o admin DESBLOQUEOU (admin-block-user) logo depois de pagar → continua ATIVO
await ass(u.K, "basico_mensal", "active", 30, { prov: "pagarme" });
await db.query(`INSERT INTO public.pagamentos_pix VALUES ($1, 'paid', now(), 'basico_mensal')`, [u.K]);
await db.query(`INSERT INTO public.historico_bloqueios VALUES ($1, 'desbloqueio', 'Desbloqueado pelo administrador', now())`, [u.K]);

const r1 = (await como(u.A, `SELECT * FROM public.indicacao_meu_resumo()`))[0];
const mapa = r1.indicados.map((i) => i.ativo);
// ordem de vínculo: B C D E F G H I J K
caso("ativos = B(cartão), C(PIX), H(Ticto carência), K(PIX + desbloqueio puro)",
  () => assert.deepEqual(mapa, [true, true, false, false, false, false, true, false, false, true]));
caso("total 10, ativos 4, faixa 20%", () => { assert.equal(r1.total, 10); assert.equal(r1.ativos, 4); assert.equal(r1.faixa_percentual, 20); });
caso("lista só tem {ordem, ativo}", () => assert.deepEqual(Object.keys(r1.indicados[0]).sort(), ["ativo", "ordem"]));

// G paga PIX depois da cortesia: o pagamento reescreve data_inicio → volta a contar
await db.query(`UPDATE public.assinaturas SET data_inicio = now() + interval '2 minutes' WHERE user_id = $1`, [u.G]);
await db.query(`INSERT INTO public.pagamentos_pix VALUES ($1, 'paid', now(), 'profissional_mensal')`, [u.G]);
const r2 = (await como(u.A, `SELECT * FROM public.indicacao_meu_resumo()`))[0];
caso("cortesia que depois pagou PIX conta como ativo", () => assert.equal(r2.indicados[5].ativo, true));

// faixas
await db.query(`DELETE FROM public.indicacoes WHERE indicado_id NOT IN ($1)`, [u.B]);
const f1 = (await como(u.A, `SELECT * FROM public.indicacao_meu_resumo()`))[0].faixa_percentual;
caso("1 ativo = 10%", () => assert.equal(f1, 10));
await db.query(`INSERT INTO public.indicacoes (indicador_id, indicado_id, codigo) VALUES ($1, $2, $3)`, [u.A, u.C, cod]);
const f2 = (await como(u.A, `SELECT * FROM public.indicacao_meu_resumo()`))[0].faixa_percentual;
caso("2 ativos = 15%", () => assert.equal(f2, 15));

// ---- acesso
const leIndicado = await como(u.A, `SELECT indicado_id FROM public.indicacoes`);
caso("indicador NÃO lê indicado_id", () => assert.match(leIndicado.erro ?? "", /permission denied/));
const leProprias = await como(u.A, `SELECT id, criada_em FROM public.indicacoes`);
caso("indicador lê as próprias linhas (sem indicado_id)", () => assert.equal(leProprias.length, 2));
const leAlheias = await como(u.B, `SELECT id FROM public.indicacoes`);
caso("outro usuário não vê linhas de A", () => assert.equal(leAlheias.length, 0));
const insere = await como(u.B, `INSERT INTO public.indicacoes (indicador_id, indicado_id, codigo) VALUES ($1, $2, 'X')`, [u.B, u.C]);
caso("cliente não grava em indicacoes", () => assert.match(insere.erro ?? "", /permission denied/));
const codAlheio = await como(u.B, `SELECT codigo FROM public.indicacao_codigos`);
caso("B não vê o código de A", () => assert.equal(codAlheio.length, 0));
const tent = await como(u.TENT, `SELECT * FROM public.indicacao_tentativas`);
caso("tentativas invisíveis ao cliente", () => assert.match(tent.erro ?? "", /permission denied/));
const interna = await como(u.A, `SELECT public.indicacao_indicado_ativo($1)`, [u.B]);
caso("função interna sem EXECUTE para authenticated", () => assert.match(interna.erro ?? "", /permission denied/));
const anonResumo = await comoAnon(`SELECT * FROM public.indicacao_meu_resumo()`);
caso("anon não chama o resumo", () => assert.match(anonResumo.erro ?? "", /permission denied/));
const anonVinc = await comoAnon(`SELECT public.indicacao_vincular('ABCDEF')`);
caso("anon não chama o vínculo", () => assert.match(anonVinc.erro ?? "", /permission denied/));
const func = (await como(u.FUNC, `SELECT * FROM public.indicacao_meu_resumo()`))[0];
caso("funcionário: resumo sem código", () => { assert.equal(func.codigo, null); assert.equal(func.total, 0); });

// ---- verificação e diagnóstico depois da migration
const verif = await db.query(VERIFICACAO);
for (const linha of verif.rows) caso(`verificacao.sql: ${linha.item}`, () => assert.equal(linha.ok, true));
const diag = await db.query(DIAGNOSTICO);
const d = Object.fromEntries(diag.rows.map((r) => [r.categoria, r.quantidade]));
caso("diagnóstico: só colunas categoria/quantidade", () => assert.deepEqual(Object.keys(diag.rows[0]).sort(), ["categoria", "quantidade"]));
caso("diagnóstico: 3 PIX (C, G, K), 1 cartão (B), 1 Ticto (H)", () => {
  assert.equal(d.ativo_pix, 3); assert.equal(d.ativo_cartao_pagarme, 1); assert.equal(d.ativo_ticto_hotmart, 1);
});
caso("diagnóstico: 1 cortesia (J), 1 sem prova (E), 1 em carência (H)", () => {
  assert.equal(d.descartado_cortesia, 1); assert.equal(d.descartado_sem_prova_de_pagamento, 1);
  assert.equal(d["ativos_em_carencia (data_fim passou, < 3 dias)"], 1);
});
caso("diagnóstico: cancelado no prazo (I) e atrasado (F) fora", () => {
  assert.equal(d["nao_conta: cancelado_dentro_do_prazo"], 1); assert.equal(d["nao_conta: atrasado_past_due_unpaid"], 1);
});

// ---- rollback (só aqui no PGlite) e reaplicação
await db.exec(ROLLBACK);
await db.exec(ROLLBACK); // reexecutável
const sobra = await db.query(`SELECT
  (SELECT count(*) FROM pg_proc WHERE proname LIKE 'indicacao\\_%')::int AS funcoes,
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'indica%')::int AS tabelas,
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'assinaturas' AND column_name = 'concedido_admin_em')::int AS coluna,
  (SELECT count(*) FROM public.assinaturas)::int AS assinaturas`);
caso("rollback remove funções, tabelas e coluna", () => {
  assert.equal(sobra.rows[0].funcoes, 0); assert.equal(sobra.rows[0].tabelas, 0); assert.equal(sobra.rows[0].coluna, 0);
});
caso("rollback não apaga assinaturas", () => assert.equal(sobra.rows[0].assinaturas, 10));
await db.exec(MIGRATION);
caso("migration reaplica depois do rollback", () => assert.ok(true));

console.log(`\n${total - falhas}/${total} casos ok`);
process.exit(falhas ? 1 : 0);
