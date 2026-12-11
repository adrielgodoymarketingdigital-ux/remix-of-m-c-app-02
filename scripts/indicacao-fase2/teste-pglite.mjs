// Teste da migração da fase 2 do programa de indicação num Postgres 17 local
// (PGlite, WebAssembly). NÃO toca em produção: monta uma réplica mínima das
// tabelas lidas, os papéis do Supabase (anon, authenticated, service_role) e
// os privilégios padrão do schema public (que dão EXECUTE/ALL a esses papéis
// em tudo que é criado — é isso que os REVOKE precisam desfazer).
//
// Ordem: fase 1 → fase 2 → fase 2 DE NOVO (reexecução) → casos → rollback
// (duas vezes) → fase 2 de novo.
//
// Rodar (o PGlite não é dependência do projeto; 0.3.4 quebra em RAISE):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/indicacao-fase2/teste-pglite.mjs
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

const FASE1 = ler("supabase/migrations/20261210120000_indicacao_fase1_base.sql");
const FASE2 = ler("supabase/migrations/20261211130000_indicacao_fase2_desconto_pix.sql");
const ROLLBACK = ler("scripts/indicacao-fase2/rollback.sql");
const VERIFICACAO = ler("scripts/indicacao-fase2/verificacao.sql");
const DIAGNOSTICO = ler("scripts/indicacao-fase2/diagnostico-faixas.sql");

const BASE = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, created_at timestamptz DEFAULT now());
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin','user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TYPE public.plano_tipo AS ENUM ('demonstracao','trial','basico_mensal','intermediario_mensal','profissional_mensal','basico_anual','intermediario_anual','profissional_anual','admin','free','profissional_ultra_mensal','profissional_ultra_anual');
CREATE TYPE public.status_assinatura AS ENUM ('active','canceled','incomplete','incomplete_expired','past_due','trialing','unpaid');
CREATE TABLE public.assinaturas (user_id uuid PRIMARY KEY, plano_tipo public.plano_tipo, status public.status_assinatura,
  data_inicio timestamptz, data_fim timestamptz, bloqueado_admin boolean, liberacao_temp_id uuid,
  payment_provider text, pagarme_subscription_id text, stripe_subscription_id text);
CREATE TABLE public.pagamentos_pix (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  plano_tipo text NOT NULL, valor_centavos integer NOT NULL, status text NOT NULL DEFAULT 'pending',
  pagarme_order_id text, paid_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.pagamentos_pix ENABLE ROW LEVEL SECURITY;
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
async function erroDe(db, sql, params = []) {
  try { if (params.length) await db.query(sql, params); else await db.exec(sql); return null; }
  catch (e) { return e.message; }
}

// Bloco "CREATE OR REPLACE FUNCTION <nome>( ... $$;" de um arquivo SQL.
function blocoFuncao(sql, nome) {
  const ini = sql.indexOf(`CREATE OR REPLACE FUNCTION ${nome}(`);
  assert.ok(ini >= 0, `função ${nome} não encontrada`);
  const fim = sql.indexOf("\n$$;", ini);
  return sql.slice(ini, fim + 4);
}
const TRAVA_CPF = `
      AND NOT EXISTS (
        SELECT 1 FROM public.indicacoes i
        WHERE i.indicado_id = a.user_id
          AND public.indicacao_mesmo_cpf(i.indicado_id, i.indicador_id))`;
const FAIXA_FASE1 = `CASE WHEN v_ativos >= 3 THEN 20
         WHEN v_ativos = 2  THEN 15
         WHEN v_ativos = 1  THEN 10
         ELSE 0 END,`;

// ---------- textual: corpo da fase 1 preservado ---------------------------
const ativoF1 = blocoFuncao(FASE1, "public.indicacao_indicado_ativo");
const ativoF2 = blocoFuncao(FASE2, "public.indicacao_indicado_ativo");
const resumoF1 = blocoFuncao(FASE1, "public.indicacao_meu_resumo");
const resumoF2 = blocoFuncao(FASE2, "public.indicacao_meu_resumo");
caso("indicado_ativo da fase 2 = fase 1 + só a trava de CPF", () => {
  assert.ok(ativoF2.includes(TRAVA_CPF), "trava de CPF ausente ou alterada");
  assert.equal(ativoF2.replace(TRAVA_CPF, ""), ativoF1);
});
caso("meu_resumo da fase 2 = fase 1 + só indicacao_faixa", () => {
  assert.equal(resumoF2.replace("public.indicacao_faixa(v_ativos),", FAIXA_FASE1), resumoF1);
});
caso("rollback traz o texto exato da fase 1 das 2 funções", () => {
  assert.equal(blocoFuncao(ROLLBACK, "public.indicacao_indicado_ativo"), ativoF1);
  assert.equal(blocoFuncao(ROLLBACK, "public.indicacao_meu_resumo"), resumoF1);
});

// ---------- banco ---------------------------------------------------------
const db = new PGlite();
await db.exec(BASE);
await db.exec(FASE1);

const ASSINATURAS = `SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
  pg_get_function_result(p.oid) AS res, p.prosrc, p.prosecdef, p.proconfig
  FROM pg_proc p WHERE p.proname IN ('indicacao_indicado_ativo', 'indicacao_meu_resumo') ORDER BY p.proname`;
const fotoFase1 = (await db.query(ASSINATURAS)).rows;

// pagamentos antigos (antes da fase 2), inclusive um de valor baixo
const velho = (await db.query(`INSERT INTO auth.users (email) VALUES ('velho@x.com') RETURNING id`)).rows[0].id;
await db.query(`INSERT INTO public.pagamentos_pix (user_id, plano_tipo, valor_centavos, status, pagarme_order_id)
  VALUES ($1, 'basico_mensal', 1990, 'paid', 'or_V1'), ($1, 'basico_mensal', 50, 'pending', 'or_V2')`, [velho]);

const e1 = await erroDe(db, FASE2);
caso("fase 2 aplica sobre a fase 1 (com pagamentos antigos)", () => assert.equal(e1, null));
const e2 = await erroDe(db, FASE2);
caso("fase 2 roda DE NOVO sem erro (reexecutável)", () => assert.equal(e2, null));

const fotoFase2 = (await db.query(ASSINATURAS)).rows;
caso("indicado_ativo e meu_resumo: mesma assinatura, retorno, SECURITY DEFINER e search_path", () => {
  for (const i of [0, 1]) {
    assert.equal(fotoFase2[i].args, fotoFase1[i].args);
    assert.equal(fotoFase2[i].res, fotoFase1[i].res);
    assert.equal(fotoFase2[i].prosecdef, fotoFase1[i].prosecdef);
    assert.deepEqual(fotoFase2[i].proconfig, fotoFase1[i].proconfig);
  }
});
const antigas = await db.query(`SELECT count(*)::int AS n FROM public.pagamentos_pix
  WHERE valor_original_centavos IS NULL AND desconto_origem IS NULL
    AND desconto_indicacao_percent IS NULL AND desconto_indicacao_centavos IS NULL`);
caso("pagamentos antigos intactos e com as colunas novas NULL", () => assert.equal(antigas.rows[0].n, 2));

// ---------- usuários e assinaturas ----------------------------------------
const u = {};
for (const n of ["A", "B1", "B2", "B3", "B4", "B5", "TRIAL", "Z", "FUNC", "F1", "F2", "F3", "LOJA"]) {
  u[n] = (await db.query(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [`${n.toLowerCase()}@x.com`])).rows[0].id;
}
async function pagante(id) {
  await db.query(`INSERT INTO public.assinaturas (user_id, plano_tipo, status, data_inicio, data_fim, payment_provider, pagarme_subscription_id)
    VALUES ($1, 'basico_mensal', 'active', now() - interval '1 day', now() + interval '20 days', 'pagarme', 'sub_x')`, [id]);
}
for (const n of ["B1", "B2", "B3", "B4", "B5", "Z", "F1", "F2", "F3"]) await pagante(u[n]);
await db.query(`INSERT INTO public.assinaturas (user_id, plano_tipo, status, data_fim) VALUES ($1, 'trial', 'trialing', now() + interval '5 days')`, [u.TRIAL]);
await db.query(`INSERT INTO public.loja_funcionarios VALUES ($1, $2, false)`, [u.LOJA, u.FUNC]);

const vincula = (indicador, indicado) => db.query(
  `INSERT INTO public.indicacoes (indicador_id, indicado_id, codigo) VALUES ($1, $2, 'ABCDEF')`, [u[indicador], u[indicado]]);
const pct = async (n) => (await db.query(`SELECT public.indicacao_desconto_percentual($1) AS p`, [u[n]])).rows[0].p;
async function como(id, sql, params = []) {
  await db.exec(`BEGIN; SET LOCAL role authenticated; SET LOCAL "request.jwt.claims" = '{"sub":"${id}","role":"authenticated"}';`);
  try { const r = await db.query(sql, params); await db.exec("COMMIT"); return r.rows; }
  catch (e) { await db.exec("ROLLBACK"); return { erro: e.message }; }
}
async function comoPapel(papel, sql, params = []) {
  await db.exec(`BEGIN; SET LOCAL role ${papel};`);
  try { const r = await db.query(sql, params); await db.exec("COMMIT"); return r.rows; }
  catch (e) { await db.exec("ROLLBACK"); return { erro: e.message }; }
}
const faixaResumo = async (n) => (await como(u[n], `SELECT faixa_percentual FROM public.indicacao_meu_resumo()`))[0].faixa_percentual;

// ---------- faixas 0/1/2/3/5 -----------------------------------------------
const faixas = (await db.query(`SELECT array_agg(public.indicacao_faixa(x) ORDER BY o) AS f
  FROM unnest(ARRAY[0,1,2,3,4,5,-1]) WITH ORDINALITY AS t(x, o)`)).rows[0].f;
caso("indicacao_faixa(0,1,2,3,4,5,-1) = 0,10,15,20,20,20,0", () => assert.deepEqual(faixas, [0, 10, 15, 20, 20, 20, 0]));

const p0 = await pct("A");
caso("A sem indicados: desconto 0", () => assert.equal(p0, 0));
await vincula("A", "TRIAL");
const pTrial = await pct("A");
caso("indicado em trial não conta (0%)", () => assert.equal(pTrial, 0));
const esperado = { 1: 10, 2: 15, 3: 20, 5: 20 };
const ordem = ["B1", "B2", "B3", "B4", "B5"];
for (let k = 1; k <= 5; k++) {
  await vincula("A", ordem[k - 1]);
  if (!esperado[k]) continue;
  const p = await pct("A");
  const r = await faixaResumo("A");
  caso(`${k} ativo(s) → ${esperado[k]}% (desconto_percentual)`, () => assert.equal(p, esperado[k]));
  caso(`${k} ativo(s) → meu_resumo dá a mesma faixa`, () => assert.equal(r, esperado[k]));
}

// ---------- ser indicado não dá desconto; indicar dá --------------------------
const pB1 = await pct("B1");
caso("B1 (indicado de A, sem indicados) → 0% (ser indicado não dá desconto)", () => assert.equal(pB1, 0));
await vincula("B1", "Z");
const pB1b = await pct("B1");
caso("B1 indica Z ativo → 10% (indicado que indica ganha pelos próprios)", () => assert.equal(pB1b, 10));
const pA5 = await pct("A");
caso("indicar não muda a faixa de A (continua 20%)", () => assert.equal(pA5, 20));

// ---------- funcionário ----------------------------------------------------
for (const n of ["F1", "F2", "F3"]) await vincula("FUNC", n);
const pFunc = await pct("FUNC");
caso("funcionário com 3 indicados ativos → 0%", () => assert.equal(pFunc, 0));
const rFunc = await faixaResumo("FUNC");
caso("funcionário: meu_resumo faixa 0", () => assert.equal(rFunc, 0));
const pNull = (await db.query(`SELECT public.indicacao_desconto_percentual(NULL) AS p`)).rows[0].p;
caso("user_id NULL → 0%", () => assert.equal(pNull, 0));

// ---------- trava de CPF ---------------------------------------------------
const H = (c) => c.repeat(64);
const reg = (n, h, origem, pedido = null) =>
  db.query(`SELECT public.indicacao_registrar_cpf($1, $2, $3, $4)`, [u[n], h, origem, pedido]);
const ativo = async (n) => (await db.query(`SELECT public.indicacao_indicado_ativo($1) AS a`, [u[n]])).rows[0].a;
const mesmo = async (a, b) => (await db.query(`SELECT public.indicacao_mesmo_cpf($1, $2) AS m`, [u[a], u[b]])).rows[0].m;

// A tem 5 ativos (B1..B5). Reduz para 3 para enxergar a queda de faixa.
await db.query(`DELETE FROM public.indicacoes WHERE indicado_id IN ($1, $2)`, [u.B4, u.B5]);
const p3 = await pct("A");
caso("base da trava: A com 3 ativos = 20%", () => assert.equal(p3, 20));

await reg("B2", H("b"), "pix");
const semCpfA = await ativo("B2");
caso("indicado com CPF e indicador SEM CPF → não bloqueia", () => assert.equal(semCpfA, true));

await reg("A", H("a"), "pix");
await reg("B1", H("a"), "pix");
const b1 = await ativo("B1");
const m1 = await mesmo("B1", "A");
caso("mesmo CPF (pix) entre indicado e indicador → indicado NÃO conta", () => { assert.equal(b1, false); assert.equal(m1, true); });
const pCort = await pct("A");
const rCort = await faixaResumo("A");
caso("A cai para 15% e meu_resumo acompanha", () => { assert.equal(pCort, 15); assert.equal(rCort, 15); });
const b2 = await ativo("B2");
caso("CPF diferente → continua contando", () => assert.equal(b2, true));
const pZ = await pct("B1");
caso("trava é só no par indicado→indicador: Z de B1 segue contando", () => assert.equal(pZ, 10));

// CPF via cartão também vale
await reg("B2", H("a"), "cartao");
const b2c = await ativo("B2");
caso("CPF em comum com origem cartao → bloqueia", () => assert.equal(b2c, false));
await db.query(`DELETE FROM public.indicacao_cpf WHERE user_id = $1 AND origem = 'cartao'`, [u.B2]);

// renovação: só vale depois de pago pela MESMA conta
await reg("B3", H("a"), "pix_renovacao", "or_R1");
await db.query(`INSERT INTO public.pagamentos_pix (user_id, plano_tipo, valor_centavos, status, pagarme_order_id)
  VALUES ($1, 'basico_mensal', 1990, 'pending', 'or_R1')`, [u.B3]);
const b3pend = await ativo("B3");
caso("CPF de renovação com PIX pendente → NÃO é confiável (B3 conta)", () => assert.equal(b3pend, true));
await reg("B3", H("c"), "pix_renovacao", "or_R2");
await db.query(`INSERT INTO public.pagamentos_pix (user_id, plano_tipo, valor_centavos, status, pagarme_order_id)
  VALUES ($1, 'basico_mensal', 1990, 'paid', 'or_R2')`, [u.A]); // pedido pago, mas por OUTRA conta
await reg("A", H("c"), "pix");
const b3outra = await ativo("B3");
caso("pedido de renovação pago por OUTRA conta não torna o CPF confiável", () => assert.equal(b3outra, true));
await db.query(`UPDATE public.pagamentos_pix SET status = 'paid', paid_at = now() WHERE pagarme_order_id = 'or_R1'`);
const b3pago = await ativo("B3");
caso("CPF de renovação depois de PAGO → B3 não conta mais", () => assert.equal(b3pago, false));
const pRen = await pct("A");
caso("A cai para 10% (só B2 ativo)", () => assert.equal(pRen, 10));

// registrar_cpf: promoção e não-rebaixamento
await reg("B5", H("d"), "pix_renovacao", "or_X");
await reg("B5", H("d"), "pix");
await reg("B5", H("d"), "pix_renovacao", "or_Y");
const linB5 = (await db.query(`SELECT origem, pagarme_order_id FROM public.indicacao_cpf WHERE user_id = $1`, [u.B5])).rows;
caso("pix_renovacao → pix promove; pix nunca é rebaixado", () => {
  assert.equal(linB5.length, 1); assert.equal(linB5[0].origem, "pix"); assert.equal(linB5[0].pagarme_order_id, null);
});
await db.query(`INSERT INTO public.pagamentos_pix (user_id, plano_tipo, valor_centavos, status, pagarme_order_id)
  VALUES ($1, 'basico_mensal', 1990, 'paid', 'or_P1')`, [u.B4]);
await reg("B4", H("e"), "pix_renovacao", "or_P1");
await reg("B4", H("e"), "pix_renovacao", "or_P2");
const linB4 = (await db.query(`SELECT pagarme_order_id FROM public.indicacao_cpf WHERE user_id = $1`, [u.B4])).rows;
caso("entre duas renovações, o pedido já pago é preservado", () => assert.equal(linB4[0].pagarme_order_id, "or_P1"));
await reg("Z", H("f"), "pix_renovacao", "or_Q1");
await reg("Z", H("f"), "pix_renovacao", "or_Q2");
const linZ = (await db.query(`SELECT pagarme_order_id FROM public.indicacao_cpf WHERE user_id = $1`, [u.Z])).rows;
caso("entre duas renovações não pagas, vale a mais recente", () => assert.equal(linZ[0].pagarme_order_id, "or_Q2"));

// entradas inválidas
const inval = {
  "HMAC maiúsculo": await erroDe(db, `SELECT public.indicacao_registrar_cpf($1, $2, 'pix', NULL)`, [u.A, "A".repeat(64)]),
  "HMAC curto": await erroDe(db, `SELECT public.indicacao_registrar_cpf($1, $2, 'pix', NULL)`, [u.A, "a".repeat(63)]),
  "CPF em texto": await erroDe(db, `SELECT public.indicacao_registrar_cpf($1, '52998224725', 'pix', NULL)`, [u.A]),
  "origem inválida": await erroDe(db, `SELECT public.indicacao_registrar_cpf($1, $2, 'boleto', NULL)`, [u.A, H("9")]),
  "renovação sem pedido": await erroDe(db, `SELECT public.indicacao_registrar_cpf($1, $2, 'pix_renovacao', NULL)`, [u.A, H("8")]),
  "user_id NULL": await erroDe(db, `SELECT public.indicacao_registrar_cpf(NULL, $1, 'pix', NULL)`, [H("7")]),
};
for (const [nome, e] of Object.entries(inval)) caso(`registrar_cpf recusa ${nome}`, () => assert.notEqual(e, null));

// ---------- CHECKs de pagamentos_pix --------------------------------------------
const insPix = (cols) => erroDe(db, `INSERT INTO public.pagamentos_pix (user_id, plano_tipo, valor_centavos, valor_original_centavos,
  desconto_origem, desconto_indicacao_percent, desconto_indicacao_centavos) VALUES ($1, 'basico_mensal', $2, $3, $4, $5, $6)`,
  [u.A, cols.v, cols.o ?? null, cols.origem ?? null, cols.pct ?? null, cols.cent ?? null]);
const checks = {
  "desconto_origem inválida": await insPix({ v: 1592, o: 1990, origem: "bonus" }),
  "percent 12": await insPix({ v: 1592, o: 1990, origem: "indicacao", pct: 12 }),
  "percent 25": await insPix({ v: 1592, o: 1990, origem: "indicacao", pct: 25 }),
  "centavos negativos": await insPix({ v: 1592, o: 1990, origem: "indicacao", pct: 20, cent: -1 }),
  "final maior que o original": await insPix({ v: 2000, o: 1990, origem: "nenhum", pct: 0, cent: 0 }),
  "final abaixo de 100": await insPix({ v: 99, o: 1990, origem: "cupom", pct: 0, cent: 0 }),
};
for (const [nome, e] of Object.entries(checks)) caso(`CHECK recusa ${nome}`, () => assert.match(e ?? "", /check constraint/));
const okIns = {
  "linha da fase 2 coerente (1990 → 1592, indicação 20%)": await insPix({ v: 1592, o: 1990, origem: "indicacao", pct: 20, cent: 398 }),
  "mínimo exato (100 de 110)": await insPix({ v: 100, o: 110, origem: "indicacao", pct: 20, cent: 10 }),
  "sem desconto (igual ao original)": await insPix({ v: 1990, o: 1990, origem: "nenhum", pct: 0, cent: 0 }),
  "linha antiga (colunas novas NULL, valor 50)": await insPix({ v: 50 }),
};
for (const [nome, e] of Object.entries(okIns)) caso(`CHECK aceita ${nome}`, () => assert.equal(e, null));

// ---------- permissões ----------------------------------------------------------
const negado = (r) => assert.match(r.erro ?? "", /permission denied/);
const perm = {
  "authenticated: desconto_percentual": await como(u.A, `SELECT public.indicacao_desconto_percentual($1)`, [u.A]),
  "anon: desconto_percentual": await comoPapel("anon", `SELECT public.indicacao_desconto_percentual(NULL)`),
  "authenticated: registrar_cpf": await como(u.A, `SELECT public.indicacao_registrar_cpf($1, $2, 'pix', NULL)`, [u.A, H("1")]),
  "anon: registrar_cpf": await comoPapel("anon", `SELECT public.indicacao_registrar_cpf(NULL, NULL, NULL, NULL)`),
  "authenticated: mesmo_cpf": await como(u.A, `SELECT public.indicacao_mesmo_cpf($1, $1)`, [u.A]),
  "authenticated: faixa": await como(u.A, `SELECT public.indicacao_faixa(3)`),
  "anon: faixa": await comoPapel("anon", `SELECT public.indicacao_faixa(3)`),
  "authenticated: indicado_ativo": await como(u.A, `SELECT public.indicacao_indicado_ativo($1)`, [u.B2]),
  "authenticated: SELECT indicacao_cpf": await como(u.A, `SELECT * FROM public.indicacao_cpf`),
  "anon: SELECT indicacao_cpf": await comoPapel("anon", `SELECT * FROM public.indicacao_cpf`),
  "authenticated: INSERT indicacao_cpf": await como(u.A, `INSERT INTO public.indicacao_cpf (user_id, cpf_hmac, origem) VALUES ($1, $2, 'pix')`, [u.A, H("2")]),
  "anon: meu_resumo": await comoPapel("anon", `SELECT * FROM public.indicacao_meu_resumo()`),
};
for (const [nome, r] of Object.entries(perm)) caso(`sem permissão — ${nome}`, () => negado(r));
const srv = await comoPapel("service_role", `SELECT public.indicacao_desconto_percentual($1) AS p`, [u.A]);
caso("service_role executa desconto_percentual", () => assert.equal(srv[0]?.p, 10));
const srvReg = await comoPapel("service_role", `SELECT public.indicacao_registrar_cpf($1, $2, 'pix', NULL)`, [u.TRIAL, H("3")]);
caso("service_role executa registrar_cpf", () => assert.ok(Array.isArray(srvReg), srvReg.erro));
const resumoOk = await como(u.A, `SELECT * FROM public.indicacao_meu_resumo()`);
caso("authenticated segue chamando meu_resumo (mesmas colunas)", () =>
  assert.deepEqual(Object.keys(resumoOk[0]).sort(), ["ativos", "codigo", "faixa_percentual", "indicados", "total"]));

// ---------- verificação e diagnóstico ------------------------------------------
const verif = (await db.query(VERIFICACAO)).rows;
caso("verificacao.sql: 14 itens", () => assert.equal(verif.length, 14));
for (const l of verif) caso(`verificacao.sql: ${l.item}`, () => assert.equal(l.ok, true));
const diag = (await db.query(DIAGNOSTICO)).rows;
const d = Object.fromEntries(diag.map((r) => [r.categoria, r.quantidade]));
caso("diagnóstico: só colunas categoria/quantidade", () => assert.deepEqual(Object.keys(diag[0]).sort(), ["categoria", "quantidade"]));
// universo = A, B1, FUNC (indicadores; só A e FUNC chamaram o resumo, e FUNC não ganha código)
caso("diagnóstico: A com 1 ativo (B1 e B3 cortados), B1 com 1, FUNC 3 mas faixa 0", () => {
  assert.equal(d.contas_no_universo, 3);
  assert.equal(d.com_0_indicados_ativos, 0);
  assert.equal(d.com_1_indicado_ativo, 2); assert.equal(d.com_2_indicados_ativos, 0); assert.equal(d.com_3_ou_mais_indicados_ativos, 1);
  assert.equal(d.faixa_0, 1); assert.equal(d.faixa_10, 2); assert.equal(d.faixa_15, 0); assert.equal(d.faixa_20, 0);
  assert.equal(d.vinculos_cortados_pela_trava_de_cpf, 2);
  assert.equal(d.cpfs_de_renovacao_ainda_nao_pagos, 2); // B3 or_R2 (pago por outra conta) e Z or_Q2
});

// ---------- rollback ------------------------------------------------------------------
const nPix = (await db.query(`SELECT count(*)::int AS n FROM public.pagamentos_pix`)).rows[0].n;
const r1 = await erroDe(db, ROLLBACK);
const r2 = await erroDe(db, ROLLBACK);
caso("rollback roda duas vezes sem erro", () => { assert.equal(r1, null); assert.equal(r2, null); });
const fotoRb = (await db.query(ASSINATURAS)).rows;
caso("rollback restaura indicado_ativo e meu_resumo idênticos aos da fase 1", () => assert.deepEqual(fotoRb, fotoFase1));
const sobra = (await db.query(`SELECT
  (SELECT count(*) FROM pg_proc WHERE proname IN ('indicacao_faixa','indicacao_mesmo_cpf','indicacao_registrar_cpf','indicacao_desconto_percentual'))::int AS funcoes,
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename = 'indicacao_cpf')::int AS tabela,
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'pagamentos_pix'
     AND column_name IN ('valor_original_centavos','desconto_origem','desconto_indicacao_percent','desconto_indicacao_centavos'))::int AS colunas,
  (SELECT count(*) FROM public.pagamentos_pix)::int AS pix,
  (SELECT count(*) FROM public.indicacoes)::int AS vinculos`)).rows[0];
caso("rollback remove funções, tabela e colunas novas", () => {
  assert.equal(sobra.funcoes, 0); assert.equal(sobra.tabela, 0); assert.equal(sobra.colunas, 0);
});
caso("rollback não apaga pagamentos nem vínculos da fase 1", () => { assert.equal(sobra.pix, nPix); assert.ok(sobra.vinculos > 0); });
const resumoPosRb = await como(u.A, `SELECT faixa_percentual FROM public.indicacao_meu_resumo()`);
caso("meu_resumo da fase 1 funciona depois do rollback (sem trava: B1, B2, B3 ativos = 20%)", () => assert.equal(resumoPosRb[0]?.faixa_percentual, 20));
const e3 = await erroDe(db, FASE2);
caso("fase 2 reaplica depois do rollback", () => assert.equal(e3, null));

console.log(`\n${total - falhas}/${total} casos ok`);
process.exit(falhas ? 1 : 0);
