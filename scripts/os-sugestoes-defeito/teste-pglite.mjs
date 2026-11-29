// Teste da migration 20261129120000 (sugestões de defeito da OS) num Postgres 17
// local (PGlite, WebAssembly). Não toca em produção: réplica mínima do que a
// migration usa (mesma do teste do estoque baixo) + o _zerar_catalogo() de
// PRODUÇÃO de 2026-11-29. Testa trava, idempotência, CHECKs, RLS por papel,
// catálogo, blocos do SQL Editor, conferência e rollback.
//
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/os-sugestoes-defeito/teste-pglite.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = ler("supabase/migrations/20261129120000_os_defeitos_sugeridos.sql");
const BLOCOS = ler("scripts/os-sugestoes-defeito/blocos-sql-editor.sql");
const ROLLBACK = ler("scripts/os-sugestoes-defeito/rollback.sql");
const VERIFICACAO = ler("scripts/os-sugestoes-defeito/verificacao.sql");
const CATALOGO_PROD = ler("scripts/os-sugestoes-defeito/catalogo-producao-2026-11-29.sql");
const MD5_PROD = "21524118a2b4e79e976a8dc2d2ad779c";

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
CREATE OR REPLACE FUNCTION public.is_funcionario_of(owner_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.loja_funcionarios
    WHERE funcionario_user_id = auth.uid() AND loja_user_id = owner_user_id AND ativo = true
  )
$$;

CREATE TABLE public.empresa_usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid, proprietario_id uuid, gerente_id uuid, ativa boolean DEFAULT true
);
ALTER TABLE public.empresa_usuarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY "proprietario pode ver empresa_usuarios" ON public.empresa_usuarios
  FOR SELECT USING (proprietario_id = auth.uid());
CREATE POLICY "gerente pode ler sua propria linha" ON public.empresa_usuarios
  FOR SELECT USING (gerente_id = auth.uid());

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
`;

let falhas = 0;
const ok = (cond, msg, extra) => {
  if (cond) console.log("  ✓", msg);
  else { falhas++; console.log("  ✗", msg, extra === undefined ? "" : JSON.stringify(extra)); }
};
const db = new PGlite();
const um = async (sql, p) => (await db.query(sql, p)).rows[0];

async function como(papel, uid, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${papel}`);
    await tx.query("SELECT set_config('request.jwt.claims', $1, true)",
      [JSON.stringify(uid ? { sub: uid, role: papel } : { role: papel })]);
    return fn(tx);
  });
}
async function erro(promessa) {
  try { await promessa; return null; } catch (e) {
    if (process.env.MOSTRAR_ERROS) console.log("      erro esperado:", e.message);
    return e.message;
  }
}
async function aplicar(sql) {
  try { await db.exec(sql); return null; } catch (e) { await db.exec("ROLLBACK").catch(() => {}); return e.message; }
}
const T = "public.os_defeitos_sugeridos";
const catalogo = async () => (await db.query("SELECT * FROM public._zerar_catalogo() ORDER BY ordem")).rows;
const md5Catalogo = async () => (await um("SELECT md5(pg_get_functiondef('public._zerar_catalogo()'::regprocedure)) AS h")).h;
const inserir = (uid, dono, campos) => como("authenticated", uid, (tx) => tx.query(
  `INSERT INTO ${T} (user_id, texto, padrao_chave) VALUES ($1, $2, $3) RETURNING id`, [dono, campos.texto ?? null, campos.chave ?? null]));
const lerDe = (uid, dono) => como("authenticated", uid, async (tx) =>
  (await tx.query(`SELECT id, texto, padrao_chave FROM ${T} WHERE user_id = $1 ORDER BY created_at`, [dono])).rows);
const apagar = (uid, filtro, p) => como("authenticated", uid, async (tx) => (await tx.query(`DELETE FROM ${T} WHERE ${filtro}`, p)).affectedRows);
const atualizar = (uid, id, texto) => como("authenticated", uid, async (tx) => (await tx.query(`UPDATE ${T} SET texto = $2 WHERE id = $1`, [id, texto])).affectedRows);

async function montar() {
  const d = db;
  await d.exec(BASE);
  await d.exec(CATALOGO_PROD);
  await d.exec("REVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated;");
}

console.log("\n== Montagem ==");
await montar();
const catalogoAntes = await catalogo();
ok(catalogoAntes.length === 115, `catálogo de produção com 115 linhas (${catalogoAntes.length})`);
ok((await md5Catalogo()) === MD5_PROD, "md5 da réplica = md5 lido em produção (a trava vai reconhecer)", await md5Catalogo());

const novoUsuario = async (email) => (await um("INSERT INTO auth.users (email) VALUES ($1) RETURNING id", [email])).id;
const dono = await novoUsuario("dono@x.test");
const outroDono = await novoUsuario("outro@x.test");
const func = await novoUsuario("func@x.test");
const funcInativo = await novoUsuario("func2@x.test");
const gerente = await novoUsuario("gerente@x.test");
const gerenteOutro = await novoUsuario("gerente2@x.test");
const estranho = await novoUsuario("estranho@x.test");
await db.query("INSERT INTO public.loja_funcionarios (loja_user_id, funcionario_user_id, ativo) VALUES ($1, $2, true), ($1, $3, false)", [dono, func, funcInativo]);
await db.query("INSERT INTO public.empresa_usuarios (empresa_id, proprietario_id, gerente_id) VALUES (gen_random_uuid(), $1, $2), (gen_random_uuid(), $3, $4)", [dono, gerente, outroDono, gerenteOutro]);

console.log("\n== Trava: catálogo mudado desde 2026-11-29 ==");
await db.exec(CATALOGO_PROD.replace("'public.os_metas',", "'public.os_metas' ,"));
ok((await md5Catalogo()) !== MD5_PROD, "réplica alterada tem outro md5");
const eTrava = await aplicar(MIGRATION);
ok(eTrava !== null && eTrava.includes("mudou desde"), "migration para com erro", eTrava);
ok((await um(`SELECT to_regclass('${T}') AS t`)).t === null, "... e não deixa a tabela criada");
await db.exec(CATALOGO_PROD);
ok((await md5Catalogo()) === MD5_PROD, "catálogo de produção de volta");

console.log("\n== Migration falha inteira se faltar dependência ==");
await db.exec("ALTER FUNCTION public.update_updated_at_column() RENAME TO update_updated_at_column_x");
const eFalta = await aplicar(MIGRATION);
ok(eFalta !== null, "sem update_updated_at_column dá erro", eFalta);
ok((await um(`SELECT to_regclass('${T}') AS t`)).t === null, "... e não deixa a tabela criada");
ok((await md5Catalogo()) === MD5_PROD, "... e não muda o catálogo");
await db.exec("ALTER FUNCTION public.update_updated_at_column_x() RENAME TO update_updated_at_column");

console.log("\n== Migration (duas vezes: idempotente) ==");
ok((await aplicar(MIGRATION)) === null, "aplica sem erro");
ok((await aplicar(MIGRATION)) === null, "aplica de novo sem erro");

console.log("\n== Catálogo do Começar do zero ==");
const catalogoDepois = await catalogo();
ok(catalogoDepois.length === 116, `116 linhas (${catalogoDepois.length})`);
const novas = catalogoDepois.filter((d) => !catalogoAntes.some((a) => JSON.stringify(a) === JSON.stringify(d)));
const sumidas = catalogoAntes.filter((a) => !catalogoDepois.some((d) => JSON.stringify(a) === JSON.stringify(d)));
ok(sumidas.length === 0, "nenhuma linha de produção mudou ou sumiu", sumidas);
ok(novas.length === 1 && novas[0].tabela === T && novas[0].lista === "MANTER" && novas[0].filtro === "user_id = $1" && novas[0].ordem === 1580,
  "só entrou os_defeitos_sugeridos como MANTER (1580)", novas);
ok(await erro(como("authenticated", dono, (tx) => tx.query("SELECT * FROM public._zerar_catalogo()"))) !== null, "authenticated não executa _zerar_catalogo");

console.log("\n== Dono ==");
ok((await lerDe(dono, dono)).length === 0, "sem linha: lê vazio (app mostra só as padrão)");
const idFace = (await inserir(dono, dono, { texto: "Face ID não funciona" })).rows[0]?.id;
ok(!!idFace, "insere sugestão própria");
ok((await inserir(dono, dono, { chave: "nao_liga" })).rows.length === 1, "oculta uma padrão (padrao_chave)");
ok((await lerDe(dono, dono)).length === 2, "lê as 2 linhas");
const antes = await um(`SELECT created_at, updated_at FROM ${T} WHERE id = $1`, [idFace]);
ok((await atualizar(dono, idFace, "Face ID com falha")) === 1, "edita a própria");
const depois = await um(`SELECT created_at, updated_at, texto FROM ${T} WHERE id = $1`, [idFace]);
ok(depois.texto === "Face ID com falha" && depois.updated_at > antes.updated_at && depois.created_at.getTime() === antes.created_at.getTime(), "updated_at anda, created_at fica");
ok((await apagar(dono, "user_id = $1 AND padrao_chave = $2", [dono, "nao_liga"])) === 1, "mostra de novo a padrão (DELETE da ocultação)");
ok(await erro(inserir(dono, outroDono, { texto: "Invasão" })) !== null, "não grava no id de outro dono");
ok(await erro(como("authenticated", dono, (tx) => tx.query(`UPDATE ${T} SET user_id = $2 WHERE id = $1`, [idFace, outroDono]))) !== null, "não muda o dono da linha");

console.log("\n== CHECKs e unicidade ==");
const recusa = async (campos, msg) => ok(await erro(inserir(dono, dono, campos)) !== null, msg);
await recusa({}, "texto e chave nulos");
await recusa({ texto: "Tela", chave: "troca_tela" }, "texto e chave juntos");
await recusa({ texto: "ab" }, "texto com 2 caracteres");
await recusa({ texto: "   ab   " }, "texto com 2 caracteres e espaços");
await recusa({ texto: "x".repeat(81) }, "texto com 81 caracteres");
await recusa({ texto: "Tela, bateria" }, "texto com vírgula");
await recusa({ texto: "Tela; bateria" }, "texto com ponto e vírgula");
await recusa({ texto: "Tela\nbateria" }, "texto com quebra de linha");
await recusa({ chave: "Troca Tela" }, "chave fora do formato");
await recusa({ chave: "x".repeat(61) }, "chave com 61 caracteres");
ok((await inserir(dono, dono, { texto: "x".repeat(80) })).rows.length === 1, "aceita 80 caracteres");
ok((await inserir(dono, dono, { chave: "troca_tela" })).rows.length === 1, "oculta troca_tela");
await recusa({ chave: "troca_tela" }, "ocultar a mesma padrão duas vezes");
await recusa({ texto: "  FACE ID COM FALHA " }, "texto repetido (maiúscula/espaços) na mesma loja");
ok((await inserir(outroDono, outroDono, { texto: "Face ID com falha" })).rows.length === 1, "outra loja pode ter o mesmo texto");
ok((await inserir(outroDono, outroDono, { chave: "troca_tela" })).rows.length === 1, "outra loja pode ocultar a mesma padrão");

console.log("\n== Funcionário ==");
ok((await lerDe(func, dono)).length === 3, "funcionário ativo lê as do dono");
ok(await erro(inserir(func, dono, { texto: "Do funcionário" })) !== null, "funcionário não insere");
ok((await atualizar(func, idFace, "Mudado")) === 0, "funcionário não edita");
ok((await apagar(func, "user_id = $1", [dono])) === 0, "funcionário não apaga");
ok((await lerDe(funcInativo, dono)).length === 0, "funcionário inativo não lê");

console.log("\n== Gerente de filial ==");
ok((await lerDe(gerente, dono)).length === 3, "gerente lê as do proprietário");
ok(await erro(inserir(gerente, dono, { texto: "Do gerente" })) !== null, "gerente não insere");
ok((await atualizar(gerente, idFace, "Mudado")) === 0, "gerente não edita");
ok((await apagar(gerente, "user_id = $1", [dono])) === 0, "gerente não apaga");
ok((await lerDe(gerenteOutro, dono)).length === 0, "gerente de outro proprietário não lê");

console.log("\n== Outro usuário e anon ==");
ok((await lerDe(estranho, dono)).length === 0, "outro usuário não lê");
ok((await apagar(estranho, "true", [])) === 0, "outro usuário não apaga nada");
ok((await lerDe(outroDono, dono)).length === 0, "outro dono não lê as desta loja");
ok(await erro(como("anon", null, (tx) => tx.query(`SELECT * FROM ${T}`))) !== null, "anon não lê (sem privilégio)");
ok(await erro(como("anon", null, (tx) => tx.query(`INSERT INTO ${T} (user_id, texto) VALUES ($1, 'Anônimo')`, [dono]))) !== null, "anon não insere");

console.log("\n== Restaurar padrão (app: DELETE das ocultações) ==");
ok((await apagar(dono, "user_id = $1 AND padrao_chave IS NOT NULL", [dono])) === 1, "apaga só as ocultações");
ok((await lerDe(dono, dono)).every((l) => l.texto !== null), "próprias ficam");

console.log("\n== Conferência ==");
const conf = (await db.query(VERIFICACAO)).rows;
const contar = (item) => conf.filter((r) => r.item === item).length;
ok(contar("coluna") === 6, `6 colunas (${contar("coluna")})`);
ok(contar("check") === 4, `4 CHECKs (${contar("check")})`);
ok(contar("indice") === 4, `4 índices (${contar("indice")})`);
ok(conf.some((r) => r.item === "rls" && r.detalhe === "true"), "RLS ligada");
ok(contar("policy") === 6, `6 policies (${contar("policy")})`);
ok(!conf.some((r) => r.item === "grant" && r.detalhe.startsWith("anon")), "anon sem grant");
ok(contar("trigger") === 1 && contar("catalogo") === 1, "trigger e linha do catálogo");

console.log("\n== Rollback ==");
ok((await aplicar(ROLLBACK)) === null, "rollback roda");
ok((await um(`SELECT to_regclass('${T}') AS t`)).t === null, "tabela sumiu");
ok((await md5Catalogo()) === MD5_PROD, "catálogo volta ao md5 de produção");
ok((await aplicar(ROLLBACK)) === null, "rollback de novo não dá erro");

console.log("\n== Blocos do SQL Editor, um por vez (= migration) ==");
const blocos = BLOCOS.split(/\n(?=-- BLOCO )/).filter((b) => b.startsWith("-- BLOCO "));
ok(blocos.length === 10, `10 blocos (1, 2, 3a-3f, 4, 5) (${blocos.length})`);
for (const b of blocos) {
  const nome = b.split("\n")[0];
  const e = await aplicar(b);
  ok(e === null, `roda: ${nome}`, e);
}
const conf2 = (await db.query(VERIFICACAO)).rows;
ok(JSON.stringify(conf2) === JSON.stringify(conf), "conferência dos blocos = conferência da migration");
ok((await catalogo()).length === 116, "catálogo com 116 linhas");

console.log(falhas === 0 ? "\nTUDO OK" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
