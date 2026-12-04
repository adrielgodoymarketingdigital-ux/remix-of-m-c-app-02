// Teste da migration 20261204120000 (compatibilidade de películas/vidros por
// loja) num Postgres 17 local (PGlite, WebAssembly). NÃO toca em produção:
// réplica mínima (auth.users, papéis, is_funcionario_of igual ao de produção,
// tabelas oficiais pelas migrations do repositório) + o _zerar_catalogo() lido
// da produção em 2026-11-30. Cada papel roda numa transação com ROLLBACK.
//
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/compatibilidade-por-loja/teste-pglite.mjs
//
// Lojas: A (donoA + funcA ativa + funcInativaA) e B (donoB); semVinculo; anon.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = ler("supabase/migrations/20261204120000_compatibilidade_por_loja.sql");
const APLICAR = ler("scripts/compatibilidade-por-loja/2-aplicar.sql");
const DIAGNOSTICO = ler("scripts/compatibilidade-por-loja/1-diagnostico-antes.sql");
const VERIFICACAO = ler("scripts/compatibilidade-por-loja/3-verificacao.sql");
const ROLLBACK = ler("scripts/compatibilidade-por-loja/4-rollback.sql");
const OFICIAL_1 = ler("supabase/migrations/20260811010933_compatibilidade_pelicula.sql");
const OFICIAL_2 = ler("supabase/migrations/20261005150000_compatibilidade_tipo_vidro.sql");
const CATALOGO_PROD = ler("scripts/catalogo-dispositivos-ocultar/catalogo-producao-2026-11-30.sql");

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
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
-- igual ao Supabase: tudo novo nasce com GRANT para anon/authenticated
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
-- só para as policies das tabelas oficiais (ninguém aqui é admin)
CREATE FUNCTION public.has_role(_user_id uuid, _role text) RETURNS boolean
  LANGUAGE sql STABLE AS $$ select false $$;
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
const md5 = (s) => createHash("md5").update(s).digest("hex");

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
const okColunas = (linha) => Object.entries(linha).filter(([k]) => k.startsWith("ok_"));
const todosOk = (linha) => okColunas(linha).length > 0 && okColunas(linha).every(([, v]) => v === true);
const falsos = (linha) => okColunas(linha).filter(([, v]) => v !== true).map(([k]) => k);

const G = "public.compatibilidade_grupos_loja";
const M = "public.compatibilidade_modelos_loja";
const nGrupos = async (tx) => Number((await tx.query(`SELECT count(*)::int AS n FROM ${G}`)).rows[0].n);
const nModelos = async (tx) => Number((await tx.query(`SELECT count(*)::int AS n FROM ${M}`)).rows[0].n);
const defZerar = async () => (await um("SELECT pg_get_functiondef('public._zerar_catalogo()'::regprocedure) AS d")).d;

console.log("\n== Montagem ==");
await db.exec(BASE);
ok(!(await aplicar(OFICIAL_1)) && !(await aplicar(OFICIAL_2)), "tabelas oficiais criadas pelas migrations do repositório");
await db.exec(CATALOGO_PROD);
await db.exec("REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated;");
const zerarAntes = await defZerar();
const linhasZerarAntes = Number((await um("SELECT count(*)::int AS n FROM public._zerar_catalogo()")).n);

const novo = async (email) => (await um("INSERT INTO auth.users (email) VALUES ($1) RETURNING id", [email])).id;
const donoA = await novo("donoA@x.test");
const funcA = await novo("funcA@x.test");
const funcInativaA = await novo("func-inativa-A@x.test");
const donoB = await novo("donoB@x.test");
const semVinculo = await novo("sem-vinculo@x.test");
await db.query("INSERT INTO public.loja_funcionarios (loja_user_id, funcionario_user_id, ativo) VALUES ($1, $2, true), ($1, $3, false)",
  [donoA, funcA, funcInativaA]);
// um grupo oficial, para provar que nada dele muda
const oficial = (await um("INSERT INTO public.grupos_compatibilidade_pelicula (nome, tipo) VALUES ('Oficial 6.1', 'pelicula') RETURNING id")).id;
await db.query("INSERT INTO public.grupo_compatibilidade_modelos (grupo_id, marca, modelo) VALUES ($1, 'Apple', 'iPhone 12'), ($1, 'Apple', 'iPhone 12 Pro')", [oficial]);

console.log("\n== 1-diagnostico-antes.sql (antes de aplicar) ==");
const diag = await um(DIAGNOSTICO);
ok(todosOk(diag), "todas as colunas ok_* = true", falsos(diag));
ok(Number(diag.grupos_oficiais) === 1 && Number(diag.modelos_oficiais) === 2, "contagens das oficiais", diag);

console.log("\n== Aplicar ==");
ok(md5(APLICAR) === md5(MIGRATION), "2-aplicar.sql é idêntico à migration");
ok((await aplicar(MIGRATION)) === null, "migration aplica sem erro");
const zerarDepois = await defZerar();
ok((await aplicar(MIGRATION)) === null, "migration roda de novo sem erro (idempotente)");
ok((await defZerar()) === zerarDepois, "2ª execução não mexe de novo no _zerar_catalogo()");
const catalogo = (await db.query("SELECT ordem, lista, tabela, filtro FROM public._zerar_catalogo() WHERE ordem IN (1600, 1610) ORDER BY ordem")).rows;
ok(catalogo.length === 2
  && catalogo[0].tabela === "public.compatibilidade_grupos_loja" && catalogo[0].lista === "MANTER"
  && catalogo[1].tabela === "public.compatibilidade_modelos_loja" && catalogo[1].lista === "MANTER",
  "_zerar_catalogo() ganhou as 2 linhas MANTER (1600, 1610)", catalogo);
ok(Number((await um("SELECT count(*)::int AS n FROM public._zerar_catalogo()")).n) === linhasZerarAntes + 2,
  "_zerar_catalogo(): exatamente +2 linhas, o resto igual");
ok(!(await um("SELECT has_function_privilege('authenticated', 'public._zerar_catalogo()', 'EXECUTE') AS p")).p,
  "_zerar_catalogo() continua sem EXECUTE para authenticated");

console.log("\n== 3-verificacao.sql ==");
const verif = await um(VERIFICACAO);
ok(todosOk(verif), "todas as colunas ok_* = true", falsos(verif));
ok(Number(verif.policies_oficiais) === Number(diag.policies_oficiais), "policies das oficiais: mesmo número de antes");

// Dados fixos (gravados como superusuário; os triggers valem igual)
const grupoA = (await um(`INSERT INTO ${G} (loja_user_id, nome, tipo) VALUES ($1, 'Grupo A', 'pelicula') RETURNING id`, [donoA])).id;
const modeloA = (await um(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Apple', 'iPhone 12') RETURNING id`, [grupoA])).id;
await db.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Apple', 'iPhone 13')`, [grupoA]);
const grupoB = (await um(`INSERT INTO ${G} (loja_user_id, nome, tipo) VALUES ($1, 'Grupo B', 'vidro') RETURNING id`, [donoB])).id;
const modeloB = (await um(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Samsung', 'A10') RETURNING id`, [grupoB])).id;

console.log("\n== Dono da loja A: grava e lê ==");
await como("authenticated", donoA, async (tx) => {
  ok((await nGrupos(tx)) === 1 && (await nModelos(tx)) === 2, "lê só o grupo e os 2 modelos da própria loja");
  const g = (await tx.query(`INSERT INTO ${G} (nome, tipo) VALUES ('  Novo grupo  ', 'vidro') RETURNING id, nome, loja_user_id, criado_por`)).rows[0];
  ok(g.nome === "Novo grupo" && g.loja_user_id === donoA && g.criado_por === donoA, "cria grupo (nome com trim; loja_user_id/criado_por = ele por padrão)", g);
  const m = (await tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, ' Motorola ', ' G10 ') RETURNING marca, modelo`, [g.id])).rows[0];
  ok(m.marca === "Motorola" && m.modelo === "G10", "adiciona modelo (marca/modelo com trim)", m);
  const r = await tx.query(`UPDATE ${G} SET nome = 'Renomeado' WHERE id = $1 RETURNING nome`, [grupoA]);
  ok(r.rows[0]?.nome === "Renomeado", "renomeia o próprio grupo");
  const d = await tx.query(`DELETE FROM ${M} WHERE id = $1 RETURNING id`, [modeloA]);
  ok(d.rows.length === 1, "remove modelo do próprio grupo");
  ok((await tente(tx, () => tx.query(`INSERT INTO ${G} (loja_user_id, nome) VALUES ($1, 'Na loja B')`, [donoB]))) !== null,
    "NÃO cria grupo com loja_user_id de outra loja");
  ok((await tente(tx, () => tx.query(`UPDATE ${G} SET loja_user_id = $1 WHERE id = $2`, [donoB, grupoA]))) !== null,
    "NÃO move o próprio grupo para outra loja");
  ok((await tx.query(`SELECT 1 FROM public.grupos_compatibilidade_pelicula`)).rows.length === 1, "continua lendo os oficiais");
  ok((await tente(tx, () => tx.query(`INSERT INTO public.grupo_compatibilidade_modelos (grupo_id, marca, modelo) VALUES ($1, 'X', 'Y')`, [oficial]))) !== null,
    "NÃO grava nos oficiais");
  const upOf = await tx.query(`UPDATE public.grupos_compatibilidade_pelicula SET nome = 'x' WHERE id = $1 RETURNING id`, [oficial]);
  ok(upOf.rows.length === 0, "NÃO altera grupo oficial (0 linhas)");
});

console.log("\n== Funcionária ativa da loja A: lê, NÃO grava ==");
await como("authenticated", funcA, async (tx) => {
  ok((await nGrupos(tx)) === 1 && (await nModelos(tx)) === 2, "lê o grupo e os 2 modelos da loja A (e nada da B)");
  ok((await tente(tx, () => tx.query(`INSERT INTO ${G} (loja_user_id, nome) VALUES ($1, 'func')`, [donoA]))) !== null, "NÃO cria grupo para a loja A");
  ok((await tente(tx, () => tx.query(`INSERT INTO ${G} (nome) VALUES ('func própria')`))) === null,
    "(só cria grupo com loja_user_id = ela mesma: vira 'loja' dela, invisível para A)");
  ok((await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'X', 'Y')`, [grupoA]))) !== null, "NÃO adiciona modelo no grupo da loja A");
  ok((await tx.query(`UPDATE ${G} SET nome = 'x' WHERE id = $1 RETURNING id`, [grupoA])).rows.length === 0, "NÃO renomeia grupo da loja A (0 linhas)");
  ok((await tx.query(`UPDATE ${M} SET modelo = 'x' WHERE id = $1 RETURNING id`, [modeloA])).rows.length === 0, "NÃO altera modelo da loja A (0 linhas)");
  ok((await tx.query(`DELETE FROM ${M} WHERE id = $1 RETURNING id`, [modeloA])).rows.length === 0, "NÃO remove modelo da loja A (0 linhas)");
  ok((await tx.query(`DELETE FROM ${G} WHERE id = $1 RETURNING id`, [grupoA])).rows.length === 0, "NÃO exclui grupo da loja A (0 linhas)");
});
const funcaoCheckaFuncionario = await como("authenticated", funcA, async (tx) =>
  (await tx.query("SELECT public.compat_loja_pode_ler_grupo($1) AS l, public.compat_loja_pode_gravar_grupo($1) AS g", [grupoA])).rows[0]);
ok(funcaoCheckaFuncionario.l === true && funcaoCheckaFuncionario.g === false, "funções: funcionária pode ler e não pode gravar o grupo A");

console.log("\n== Funcionária INATIVA da loja A ==");
await como("authenticated", funcInativaA, async (tx) => {
  ok((await nGrupos(tx)) === 0 && (await nModelos(tx)) === 0, "não lê nada");
});

console.log("\n== Dono da loja B: não vê nem mexe na A ==");
await como("authenticated", donoB, async (tx) => {
  const grupos = (await tx.query(`SELECT id FROM ${G}`)).rows.map((r) => r.id);
  ok(grupos.length === 1 && grupos[0] === grupoB, "lê só o grupo da loja B");
  const modelos = (await tx.query(`SELECT id FROM ${M}`)).rows.map((r) => r.id);
  ok(modelos.length === 1 && modelos[0] === modeloB, "lê só o modelo da loja B");
  ok((await tx.query(`SELECT 1 FROM ${M} WHERE grupo_id = $1`, [grupoA])).rows.length === 0, "filtrando pelo id do grupo A: nada");
  ok((await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'X', 'Y')`, [grupoA]))) !== null, "NÃO adiciona modelo no grupo A");
  ok((await tx.query(`UPDATE ${M} SET modelo = 'hack' WHERE id = $1 RETURNING id`, [modeloA])).rows.length === 0, "NÃO altera modelo da A (0 linhas)");
  ok((await tx.query(`DELETE FROM ${M} WHERE id = $1 RETURNING id`, [modeloA])).rows.length === 0, "NÃO remove modelo da A (0 linhas)");
  ok((await tx.query(`DELETE FROM ${G} WHERE id = $1 RETURNING id`, [grupoA])).rows.length === 0, "NÃO exclui grupo da A (0 linhas)");
  ok((await tente(tx, () => tx.query(`UPDATE ${M} SET grupo_id = $1 WHERE id = $2`, [grupoA, modeloB]))) !== null, "NÃO move o próprio modelo para o grupo A");
  const f = (await tx.query("SELECT public.compat_loja_pode_ler_grupo($1) AS l, public.compat_loja_pode_gravar_grupo($1) AS g", [grupoA])).rows[0];
  ok(f.l === false && f.g === false, "funções devolvem false para o grupo A");
});
ok(Number((await um(`SELECT count(*)::int AS n FROM ${M} WHERE grupo_id = $1`, [grupoA])).n) === 2, "depois de tudo, os 2 modelos da A seguem intactos");

console.log("\n== Usuário sem vínculo ==");
await como("authenticated", semVinculo, async (tx) => {
  ok((await nGrupos(tx)) === 0 && (await nModelos(tx)) === 0, "não lê nada");
});

console.log("\n== anon ==");
await como("anon", null, async (tx) => {
  ok((await tente(tx, () => tx.query(`SELECT 1 FROM ${G}`))) !== null, "SELECT nos grupos: permissão negada");
  ok((await tente(tx, () => tx.query(`SELECT 1 FROM ${M}`))) !== null, "SELECT nos modelos: permissão negada");
  ok((await tente(tx, () => tx.query(`INSERT INTO ${G} (loja_user_id, nome) VALUES ($1, 'x')`, [donoA]))) !== null, "INSERT: permissão negada");
  ok((await tente(tx, () => tx.query("SELECT public.compat_loja_pode_ler_grupo($1)", [grupoA]))) !== null, "EXECUTE compat_loja_pode_ler_grupo: negado");
  ok((await tente(tx, () => tx.query("SELECT public.compat_loja_pode_gravar_grupo($1)", [grupoA]))) !== null, "EXECUTE compat_loja_pode_gravar_grupo: negado");
});

console.log("\n== Textos (trigger + CHECK) ==");
await como("authenticated", donoA, async (tx) => {
  const vazio = await tente(tx, () => tx.query(`INSERT INTO ${G} (nome) VALUES ('   ')`));
  ok(/não pode ficar vazio/.test(vazio ?? ""), "nome só com espaços: barrado com mensagem em português", vazio);
  ok((await tente(tx, () => tx.query(`INSERT INTO ${G} (nome) VALUES ($1)`, ["x".repeat(80)]))) === null, "nome com 80 caracteres: aceito");
  const longo = await tente(tx, () => tx.query(`INSERT INTO ${G} (nome) VALUES ($1)`, ["x".repeat(81)]));
  ok(/no máximo 80/.test(longo ?? ""), "nome com 81: barrado", longo);
  const renVazio = await tente(tx, () => tx.query(`UPDATE ${G} SET nome = '' WHERE id = $1`, [grupoA]));
  ok(/não pode ficar vazio/.test(renVazio ?? ""), "renomear para vazio: barrado", renVazio);
  ok((await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, $2, $3)`, [grupoA, "m".repeat(60), "n".repeat(60)]))) === null,
    "marca/modelo com 60: aceito");
  const m61 = await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, $2, 'x')`, [grupoA, "m".repeat(61)]));
  ok(/no máximo 60/.test(m61 ?? ""), "marca com 61: barrado", m61);
  const mv = await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Apple', '  ')`, [grupoA]));
  ok(/não podem ficar vazios/.test(mv ?? ""), "modelo vazio: barrado", mv);
  const tipo = await tente(tx, () => tx.query(`INSERT INTO ${G} (nome, tipo) VALUES ('x', 'capinha')`));
  ok(tipo !== null, "tipo fora de pelicula/vidro: barrado");
});

console.log("\n== UNIQUE (grupo, marca, modelo) ==");
await como("authenticated", donoA, async (tx) => {
  const dup = await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Apple', 'iPhone 12')`, [grupoA]));
  ok(/unique|duplicate|duplicad/i.test(dup ?? ""), "mesmo modelo 2x no grupo: barrado", dup);
  const dupTrim = await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, ' Apple', 'iPhone 12 ')`, [grupoA]));
  ok(dupTrim !== null, "mesmo modelo com espaços nas pontas: barrado (trim antes do UNIQUE)");
  const g2 = (await tx.query(`INSERT INTO ${G} (nome) VALUES ('Outro') RETURNING id`)).rows[0].id;
  ok((await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Apple', 'iPhone 12')`, [g2]))) === null,
    "o mesmo modelo em OUTRO grupo da loja: aceito");
});

console.log("\n== Limites: 200 grupos por loja, 50 modelos por grupo ==");
await como("authenticated", donoA, async (tx) => {
  // já tem 1 (Grupo A): cria mais 199 = 200
  await tx.query(`INSERT INTO ${G} (nome) SELECT 'G' || i FROM generate_series(1, 199) i`);
  ok((await nGrupos(tx)) === 200, "chega a 200 grupos");
  const e201 = await tente(tx, () => tx.query(`INSERT INTO ${G} (nome) VALUES ('G201')`));
  ok(/Limite de 200 grupos/.test(e201 ?? ""), "201º grupo: barrado com 'Limite de 200 grupos'", e201);
  const e201vidro = await tente(tx, () => tx.query(`INSERT INTO ${G} (nome, tipo) VALUES ('G201', 'vidro')`));
  ok(/Limite de 200 grupos/.test(e201vidro ?? ""), "o limite vale para Películas e Vidros juntos");
});
await como("authenticated", donoB, async (tx) => {
  ok((await tente(tx, () => tx.query(`INSERT INTO ${G} (nome) VALUES ('B2')`))) === null, "o limite é por loja: a B continua criando");
});
await como("authenticated", donoA, async (tx) => {
  // grupo A já tem 2: mais 48 = 50
  await tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) SELECT $1, 'Marca', 'M' || i FROM generate_series(1, 48) i`, [grupoA]);
  ok(Number((await tx.query(`SELECT count(*)::int AS n FROM ${M} WHERE grupo_id = $1`, [grupoA])).rows[0].n) === 50, "chega a 50 modelos no grupo");
  const e51 = await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Marca', 'M51')`, [grupoA]));
  ok(/Limite de 50 modelos por grupo/.test(e51 ?? ""), "51º modelo: barrado com 'Limite de 50 modelos por grupo'", e51);
  const g2 = (await tx.query(`INSERT INTO ${G} (nome) VALUES ('Outro') RETURNING id`)).rows[0].id;
  const m = (await tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Marca', 'Z') RETURNING id`, [g2])).rows[0].id;
  ok((await tente(tx, () => tx.query(`INSERT INTO ${M} (grupo_id, marca, modelo) VALUES ($1, 'Marca', 'Z2')`, [g2]))) === null, "outro grupo tem limite próprio");
  const mover = await tente(tx, () => tx.query(`UPDATE ${M} SET grupo_id = $1 WHERE id = $2`, [grupoA, m]));
  ok(/Limite de 50 modelos por grupo/.test(mover ?? ""), "mover modelo para grupo cheio: barrado", mover);
});

console.log("\n== Excluir grupo apaga os modelos (CASCADE) ==");
await como("authenticated", donoA, async (tx) => {
  const d = await tx.query(`DELETE FROM ${G} WHERE id = $1 RETURNING id`, [grupoA]);
  ok(d.rows.length === 1, "dono exclui o grupo");
  ok(Number((await tx.query(`SELECT count(*)::int AS n FROM ${M} WHERE grupo_id = $1`, [grupoA])).rows[0].n) === 0, "os modelos do grupo sumiram junto");
});
ok(Number((await um(`SELECT count(*)::int AS n FROM ${M} WHERE grupo_id = $1`, [grupoB])).n) === 1, "loja B intacta");
ok(Number((await um("SELECT count(*)::int AS n FROM public.grupo_compatibilidade_modelos")).n) === 2
  && (await um("SELECT nome FROM public.grupos_compatibilidade_pelicula WHERE id = $1", [oficial])).nome === "Oficial 6.1",
  "oficiais intactos depois de todos os testes");

console.log("\n== 4-rollback.sql ==");
ok(ROLLBACK.trimStart().startsWith("-- NÃO RODE, só em emergência"), "começa com o aviso 'NÃO RODE, só em emergência'");
ok((await aplicar(ROLLBACK)) === null, "rollback roda sem erro");
ok((await um(`SELECT to_regclass('${G}') IS NULL AND to_regclass('${M}') IS NULL AS f`)).f, "tabelas novas removidas");
ok((await um(`SELECT count(*)::int AS n FROM pg_proc WHERE proname LIKE 'compat_loja_%'`)).n === 0, "funções removidas");
ok((await defZerar()) === zerarAntes, "_zerar_catalogo() volta EXATAMENTE ao de antes (md5 igual)");
ok(!(await um("SELECT has_function_privilege('authenticated', 'public._zerar_catalogo()', 'EXECUTE') AS p")).p,
  "_zerar_catalogo() sem EXECUTE para authenticated");
ok((await aplicar(ROLLBACK)) === null, "rollback roda de novo sem erro (idempotente)");
ok(Number((await um("SELECT count(*)::int AS n FROM public.grupo_compatibilidade_modelos")).n) === 2, "oficiais intactos depois do rollback");
ok((await aplicar(MIGRATION)) === null && todosOk(await um(VERIFICACAO)), "reaplicar depois do rollback: verificação toda ok");

console.log(`\n${total - falhas}/${total} ok${falhas ? `, ${falhas} FALHA(S)` : ""}`);
process.exit(falhas ? 1 : 0);
