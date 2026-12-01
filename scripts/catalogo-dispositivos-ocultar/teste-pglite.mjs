// Teste da migration 20261130120000 (itens ocultos do catálogo de dispositivos)
// num Postgres 17 local (PGlite, WebAssembly). NÃO toca em produção: réplica
// mínima (auth.users, papéis, is_funcionario_of igual ao de produção,
// empresa_usuarios, empresas) + o _zerar_catalogo() lido da produção em
// 2026-11-30. Cada papel roda numa transação com ROLLBACK no fim (nada fica).
//
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/catalogo-dispositivos-ocultar/teste-pglite.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = ler("supabase/migrations/20261130120000_catalogo_dispositivos_ocultos.sql");
const ROLLBACK = ler("scripts/catalogo-dispositivos-ocultar/rollback.sql");
const VERIFICACAO = ler("scripts/catalogo-dispositivos-ocultar/verificacao.sql");
const CATALOGO_PROD = ler("scripts/catalogo-dispositivos-ocultar/catalogo-producao-2026-11-30.sql");
const ZERAR_MANTER = ler("scripts/catalogo-dispositivos-ocultar/zerar-catalogo-manter.sql");
const MD5_PROD = "4ebedf6ac1884ce2a59c6c2384c95092";

const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.loja_funcionarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loja_user_id uuid NOT NULL, funcionario_user_id uuid, ativo boolean DEFAULT true
);
ALTER TABLE public.loja_funcionarios ENABLE ROW LEVEL SECURITY;
-- igual ao de produção (pg_get_functiondef em 2026-11-30)
CREATE OR REPLACE FUNCTION public.is_funcionario_of(owner_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.loja_funcionarios
    WHERE funcionario_user_id = auth.uid() AND loja_user_id = owner_user_id AND ativo = true
  )
$$;

CREATE TABLE public.empresas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome text NOT NULL DEFAULT 'x',
  proprietario_id uuid, tipo text NOT NULL DEFAULT 'filial'
);
ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "dono ve as proprias empresas" ON public.empresas FOR SELECT USING (proprietario_id = auth.uid());

CREATE TABLE public.empresa_usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid, proprietario_id uuid, gerente_id uuid, ativa boolean DEFAULT true
);
ALTER TABLE public.empresa_usuarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "proprietario pode ver empresa_usuarios" ON public.empresa_usuarios
  FOR SELECT USING (proprietario_id = auth.uid());
CREATE POLICY "gerente pode ler sua propria linha" ON public.empresa_usuarios
  FOR SELECT USING (gerente_id = auth.uid());
`;

let falhas = 0;
let total = 0;
const ok = (cond, msg, extra) => {
  total++;
  if (cond) console.log("  ✓", msg);
  else { falhas++; console.log("  ✗", msg, extra === undefined ? "" : JSON.stringify(extra)); }
};
const db = new PGlite();
const um = async (sql, p) => (await db.query(sql, p)).rows[0];

class Desfazer extends Error {}
/** Roda fn como o papel/usuário numa transação e SEMPRE desfaz (ROLLBACK). */
async function como(papel, uid, fn) {
  let resultado;
  try {
    await db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${papel}`);
      await tx.query("SELECT set_config('request.jwt.claims', $1, true)",
        [JSON.stringify(uid ? { sub: uid, role: papel } : { role: papel })]);
      resultado = await fn(tx);
      throw new Desfazer();
    });
  } catch (e) {
    if (!(e instanceof Desfazer)) throw e;
  }
  return resultado;
}
async function erro(fn) {
  try { await fn(); return null; } catch (e) {
    if (process.env.MOSTRAR_ERROS) console.log("      erro esperado:", e.message);
    return e.message;
  }
}
/** Erro esperado DENTRO de uma transação: SAVEPOINT para não abortar o resto. */
let sp = 0;
async function tente(tx, fn) {
  const nome = `sp${++sp}`;
  await tx.exec(`SAVEPOINT ${nome}`);
  try { await fn(); await tx.exec(`RELEASE SAVEPOINT ${nome}`); return null; } catch (e) {
    await tx.exec(`ROLLBACK TO SAVEPOINT ${nome}`);
    if (process.env.MOSTRAR_ERROS) console.log("      erro esperado:", e.message);
    return e.message;
  }
}
async function aplicar(sql) {
  try { await db.exec(sql); return null; } catch (e) { await db.exec("ROLLBACK").catch(() => {}); return e.message; }
}
const T = "public.catalogo_dispositivos_ocultos";
const contar = async () => Number((await um(`SELECT count(*)::int AS n FROM ${T}`)).n);
const ins = (tx, v) => tx.query(
  `INSERT INTO ${T} (user_id, empresa_id, nivel, nome, tipo_valor, marca_nome) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
  [v.user_id, v.empresa_id ?? null, v.nivel, v.nome, v.tipo_valor ?? null, v.marca_nome ?? null]);

console.log("\n== Montagem ==");
await db.exec(BASE);
await db.exec(CATALOGO_PROD);
await db.exec("REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated;");
ok((await um("SELECT md5(pg_get_functiondef('public._zerar_catalogo()'::regprocedure)) AS h")).h === MD5_PROD,
  "réplica do _zerar_catalogo() com o md5 lido em produção");

const novo = async (email) => (await um("INSERT INTO auth.users (email) VALUES ($1) RETURNING id", [email])).id;
const dono = await novo("dono@x.test");
const outroDono = await novo("outro@x.test");
const func = await novo("func@x.test");
const funcInativo = await novo("func-inativo@x.test");
const gerente = await novo("gerente@x.test");
const matriz = (await um("INSERT INTO public.empresas (proprietario_id, tipo) VALUES ($1, 'matriz') RETURNING id", [dono])).id;
const filial = (await um("INSERT INTO public.empresas (proprietario_id) VALUES ($1) RETURNING id", [dono])).id;
const filialOutro = (await um("INSERT INTO public.empresas (proprietario_id) VALUES ($1) RETURNING id", [outroDono])).id;
await db.query("INSERT INTO public.loja_funcionarios (loja_user_id, funcionario_user_id) VALUES ($1, $2)", [dono, func]);
await db.query("INSERT INTO public.loja_funcionarios (loja_user_id, funcionario_user_id, ativo) VALUES ($1, $2, false)", [dono, funcInativo]);
await db.query("INSERT INTO public.empresa_usuarios (empresa_id, proprietario_id, gerente_id) VALUES ($1, $2, $3)", [filial, dono, gerente]);

console.log("\n== Migration ==");
ok((await aplicar(MIGRATION)) === null, "aplica sem erro");
ok((await aplicar(MIGRATION)) === null, "idempotente (roda 2x)");

console.log("\n== Conferência (verificacao.sql) ==");
const conf = (await db.query(VERIFICACAO)).rows;
const itens = (k) => conf.filter((r) => r.item === k);
ok(itens("coluna").length === 8, "8 colunas", itens("coluna").length);
ok(itens("constraint c").length === 4, "4 CHECKs", itens("constraint c").map((r) => r.detalhe));
ok(itens("constraint f").length === 1 && /ON DELETE CASCADE/.test(itens("constraint f")[0].detalhe), "FK user_id → auth.users ON DELETE CASCADE");
ok(itens("indice").length === 3, "3 índices (pkey, lookup, unico)", itens("indice").map((r) => r.detalhe.split(":")[0]));
ok(itens("rls")[0]?.detalhe === "true", "RLS ligada");
const pols = itens("policy").map((r) => r.detalhe);
ok(pols.length === 5 && pols.filter((p) => p.includes("| SELECT |")).length === 3 && pols.some((p) => p.includes("| INSERT |")) && pols.some((p) => p.includes("| DELETE |")),
  "5 policies: 3 SELECT, 1 INSERT, 1 DELETE", pols);
ok(pols.every((p) => p.endsWith("{authenticated}")), "todas só para authenticated");
const grants = Object.fromEntries(itens("grant").map((r) => r.detalhe.split(" ")));
ok(grants.authenticated === "DELETE,INSERT,SELECT", "authenticated: só SELECT, INSERT, DELETE", grants);
ok(!("anon" in grants), "anon sem nenhum grant", grants);
ok(itens("catalogo").length === 0, "sem linha no _zerar_catalogo (a migration não mexe nele)");

console.log("\n== CHECKs e UNIQUE (como dono, desfeito no fim) ==");
const base = { user_id: dono, empresa_id: matriz };
ok(await erro(() => como("authenticated", dono, (tx) => ins(tx, { ...base, nivel: "tipo", nome: "Celular", tipo_valor: "x" }))) !== null, "tipo com tipo_valor → recusado (hierarquia)");
ok(await erro(() => como("authenticated", dono, (tx) => ins(tx, { ...base, nivel: "marca", nome: "Apple" }))) !== null, "marca sem tipo_valor → recusado");
ok(await erro(() => como("authenticated", dono, (tx) => ins(tx, { ...base, nivel: "modelo", nome: "iPhone", tipo_valor: "Celular" }))) !== null, "modelo sem marca_nome → recusado");
ok(await erro(() => como("authenticated", dono, (tx) => ins(tx, { ...base, nivel: "serie", nome: "X" }))) !== null, "nivel desconhecido → recusado");
ok(await erro(() => como("authenticated", dono, (tx) => ins(tx, { ...base, nivel: "marca", nome: "Outra (digitar manualmente)", tipo_valor: "Celular" }))) !== null, "opção manual → recusada");
ok(await erro(() => como("authenticated", dono, (tx) => ins(tx, { ...base, nivel: "tipo", nome: "   " }))) !== null, "nome vazio → recusado");
ok(await erro(() => como("authenticated", dono, async (tx) => {
  await ins(tx, { ...base, nivel: "marca", nome: "Samsung", tipo_valor: "Celular" });
  await ins(tx, { ...base, nivel: "marca", nome: " samsung", tipo_valor: "CELULAR " });
})) !== null, "mesma marca com outra caixa/espaço → UNIQUE recusa");
ok(await erro(() => como("authenticated", dono, async (tx) => {
  await ins(tx, { ...base, nivel: "marca", nome: "Samsung", tipo_valor: "Celular" });
  await ins(tx, { ...base, empresa_id: filial, nivel: "marca", nome: "Samsung", tipo_valor: "Celular" });
  await ins(tx, { ...base, empresa_id: null, nivel: "marca", nome: "Samsung", tipo_valor: "Celular" });
  await ins(tx, { ...base, nivel: "modelo", nome: "Samsung", tipo_valor: "Celular", marca_nome: "X" });
})) === null, "mesmo nome em outra empresa / sem empresa / outro nível → aceito");

console.log("\n== RLS por papel (cada um em BEGIN … ROLLBACK) ==");
// Dados de fundo para os papéis lerem: gravados como superusuário e apagados no fim.
await db.query(`INSERT INTO ${T} (user_id, empresa_id, nivel, nome, tipo_valor) VALUES
  ($1, $2, 'marca', 'Apple', 'Celular'), ($1, $3, 'marca', 'LG', 'Celular'), ($1, NULL, 'tipo', 'Drone', NULL),
  ($4, $5, 'marca', 'Nokia', 'Celular')`, [dono, matriz, filial, outroDono, filialOutro]);
const antes = await contar();

// DONO
const rDono = await como("authenticated", dono, async (tx) => ({
  le: (await tx.query(`SELECT nome FROM ${T} ORDER BY nome`)).rows.map((r) => r.nome),
  ins: await tente(tx, () => ins(tx, { user_id: dono, empresa_id: filial, nivel: "cor", nome: "Preto", tipo_valor: "Celular", marca_nome: "Apple" })),
  insSemEmpresa: await tente(tx, () => ins(tx, { user_id: dono, nivel: "tipo", nome: "Tablet" })),
  del: (await tx.query(`DELETE FROM ${T} WHERE nome = 'Apple'`)).affectedRows,
  insOutraLoja: await tente(tx, () => ins(tx, { user_id: outroDono, nivel: "tipo", nome: "Tablet" })),
  insEmpresaAlheia: await tente(tx, () => ins(tx, { user_id: dono, empresa_id: filialOutro, nivel: "tipo", nome: "Notebook" })),
  delAlheio: (await tx.query(`DELETE FROM ${T} WHERE nome = 'Nokia'`)).affectedRows,
}));
ok(JSON.stringify(rDono.le) === JSON.stringify(["Apple", "Drone", "LG"]), "dono lê as 3 da loja dele (matriz, filial e sem empresa), não a da outra loja", rDono.le);
ok(rDono.ins === null && rDono.insSemEmpresa === null, "dono oculta (na filial dele e sem empresa)");
ok(rDono.del === 1, "dono mostra de novo (DELETE)");
ok(rDono.insOutraLoja !== null, "dono NÃO grava em nome de outra loja");
ok(rDono.insEmpresaAlheia !== null, "dono NÃO grava com empresa de outro dono");
ok(rDono.delAlheio === 0, "dono NÃO apaga a ocultação de outra loja");
ok(await erro(() => como("authenticated", dono, (tx) => tx.query(`UPDATE ${T} SET nome = 'X'`))) !== null, "UPDATE sem grant (nem o dono): mostrar = apagar");

// FUNCIONÁRIO
const rFunc = await como("authenticated", func, async (tx) => ({
  le: (await tx.query(`SELECT nome FROM ${T} ORDER BY nome`)).rows.map((r) => r.nome),
  ins: await tente(tx, () => ins(tx, { user_id: dono, empresa_id: matriz, nivel: "tipo", nome: "Tablet" })),
  del: (await tx.query(`DELETE FROM ${T} WHERE user_id = $1`, [dono])).affectedRows,
  insProprio: await tente(tx, () => ins(tx, { user_id: func, nivel: "tipo", nome: "Tablet" })),
}));
ok(JSON.stringify(rFunc.le) === JSON.stringify(["Apple", "Drone", "LG"]), "funcionário lê as da loja (para aplicar na OS)", rFunc.le);
ok(rFunc.ins !== null, "funcionário NÃO oculta pela loja");
ok(rFunc.del === 0, "funcionário NÃO apaga (não reexibe)");
// insProprio: a policy de INSERT aceita user_id = auth.uid(); a linha seria do próprio funcionário (não afeta a loja).
ok(rFunc.insProprio === null, "funcionário só consegue gravar linha em nome dele mesmo (não tem efeito na loja; o app nem tenta)");

const rInativo = await como("authenticated", funcInativo, async (tx) => (await tx.query(`SELECT nome FROM ${T}`)).rows.length);
ok(rInativo === 0, "funcionário INATIVO não lê nada");

// GERENTE DE FILIAL
const rGer = await como("authenticated", gerente, async (tx) => ({
  le: (await tx.query(`SELECT nome FROM ${T} ORDER BY nome`)).rows.map((r) => r.nome),
  ins: await tente(tx, () => ins(tx, { user_id: dono, empresa_id: filial, nivel: "tipo", nome: "Tablet" })),
  del: (await tx.query(`DELETE FROM ${T}`)).affectedRows,
}));
ok(JSON.stringify(rGer.le) === JSON.stringify(["Drone", "LG"]), "gerente lê a filial dele + as sem empresa (não a da matriz)", rGer.le);
ok(rGer.ins !== null, "gerente NÃO oculta");
ok(rGer.del === 0, "gerente NÃO apaga");

// ANON
ok(await erro(() => como("anon", null, (tx) => tx.query(`SELECT 1 FROM ${T}`))) !== null, "anon: permissão negada");

ok((await contar()) === antes, "nada ficou gravado pelos papéis (todas as transações desfeitas)", await contar());
await db.query(`DELETE FROM ${T}`);

console.log("\n== Começar do zero (_zerar_catalogo) ==");
const naoClassificada = async () => (await db.query(`
  SELECT k.oid::regclass::text AS t FROM pg_class k
  JOIN pg_attribute a ON a.attrelid = k.oid AND NOT a.attisdropped
  WHERE k.relnamespace = 'public'::regnamespace AND k.relkind IN ('r','p') AND a.attname = 'user_id'
    AND NOT EXISTS (SELECT 1 FROM public._zerar_catalogo() c WHERE to_regclass(c.tabela) = k.oid)`)).rows.map((r) => r.t);
ok((await naoClassificada()).includes("catalogo_dispositivos_ocultos"), "sem o script opcional: a tabela fica NÃO classificada (o recurso recusaria a loja com item oculto)");
ok((await aplicar(ZERAR_MANTER)) === null, "zerar-catalogo-manter.sql aplica (trava reconhece o md5 de produção)");
ok((await aplicar(ZERAR_MANTER)) === null, "zerar-catalogo-manter.sql idempotente");
ok(!(await naoClassificada()).includes("catalogo_dispositivos_ocultos"), "com o script: classificada");
const linha = await um("SELECT ordem, lista FROM public._zerar_catalogo() WHERE tabela = 'public.catalogo_dispositivos_ocultos'");
ok(linha?.ordem === 1590 && linha?.lista === "MANTER", "linha 1590 MANTER", linha);
const n = Number((await um("SELECT count(*)::int AS n FROM public._zerar_catalogo()")).n);
await db.exec(CATALOGO_PROD);
ok(Number((await um("SELECT count(*)::int AS n FROM public._zerar_catalogo()")).n) === n - 1, "desfazer (catalogo-producao-2026-11-30.sql) volta ao de antes");
// trava: catálogo diferente → para
await db.exec(CATALOGO_PROD.replace("(1580, 'MANTER'", "(1581, 'MANTER'"));
ok((await aplicar(ZERAR_MANTER)) !== null, "trava: catálogo mudou → o script para e nada muda");
await db.exec(CATALOGO_PROD);

console.log("\n== Rollback ==");
ok((await aplicar(ROLLBACK)) === null, "rollback aplica");
ok((await um("SELECT to_regclass('public.catalogo_dispositivos_ocultos') AS r")).r === null, "tabela removida");
ok((await aplicar(MIGRATION)) === null, "migration de novo depois do rollback");

console.log(`\n${total - falhas}/${total} ok`);
process.exit(falhas ? 1 : 0);
