// M1 (colunas mantidas só pelo servidor) num Postgres local (PGlite), com as
// policies e o handle_new_user das migrations. Não toca em produção; dados fictícios.
//   npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/dados-de-acesso/m1.pglite.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");
const M1 = ler("supabase/migrations/20270111120000_dados_acesso_m1_travas.sql");
const ROLLBACK = ler("scripts/dados-de-acesso/rollback-m1.sql");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DONO = id(1), OUTRO = id(2), FUNC = id(3), GERENTE = id(4), DONO_FILIAL = id(5), SEM_PERFIL = id(6);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (id uuid DEFAULT gen_random_uuid(), user_id uuid UNIQUE, nome text, email text, idioma text);
CREATE TABLE public.loja_funcionarios (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), loja_user_id uuid NOT NULL,
  funcionario_user_id uuid, nome text NOT NULL, email text NOT NULL, ativo boolean DEFAULT true, eh_dono boolean DEFAULT false);
CREATE TABLE public.empresa_usuarios (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, gerente_id uuid, proprietario_id uuid, permissoes jsonb);
ALTER TABLE public.empresa_usuarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY e ON public.empresa_usuarios FOR ALL TO authenticated USING (auth.uid() IN (proprietario_id, gerente_id)) WITH CHECK (auth.uid() IN (proprietario_id, gerente_id));
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.loja_funcionarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY a ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY b ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY c ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY d ON public.profiles FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Dono gerencia funcionarios" ON public.loja_funcionarios FOR ALL TO authenticated
  USING (loja_user_id = auth.uid()) WITH CHECK (loja_user_id = auth.uid());
${ler("supabase/migrations/20260602000001_gerente_pode_gerenciar_funcionarios.sql")}
INSERT INTO auth.users VALUES
  ('${DONO}','dono@ex.test','{}'), ('${OUTRO}','outro@ex.test','{}'),
  ('${FUNC}','func@ex.test','{"tipo":"funcionario","loja_user_id":"${DONO}"}'),
  ('${GERENTE}','gerente@ex.test','{}'), ('${DONO_FILIAL}','matriz@ex.test','{}'), ('${SEM_PERFIL}','novo@ex.test','{}');
INSERT INTO public.empresa_usuarios (id,empresa_id,gerente_id,proprietario_id) VALUES ('${id(200)}','${id(300)}','${GERENTE}','${DONO_FILIAL}');
INSERT INTO public.profiles (user_id,nome,email) VALUES ('${DONO}','Dono','dono@ex.test'), ('${OUTRO}','V','outro@ex.test');
INSERT INTO public.loja_funcionarios (id,loja_user_id,funcionario_user_id,nome,email) VALUES ('${id(100)}','${DONO}','${FUNC}','F','func@ex.test');
`);

/** Roda como um papel, dentro da RLS, e desfaz no fim (salvo guardar). */
async function como(papel, uid, sql, guardar = false) {
  await db.exec("BEGIN");
  try {
    await db.exec(`SET LOCAL ROLE ${papel}; SET LOCAL app.uid = '${uid ?? ""}';`);
    const r = await db.query(sql);
    await db.exec(guardar ? "COMMIT" : "ROLLBACK");
    return { linhas: r.rows, n: r.affectedRows };
  } catch (e) { await db.exec("ROLLBACK"); return { erro: e.code, msg: e.message }; }
}
let n = 0;
const ok = (nome) => { n++; console.log("ok   " + nome); };

const NOVO_VINCULO = `INSERT INTO public.loja_funcionarios (loja_user_id,funcionario_user_id,nome,email) VALUES ('${DONO}','${OUTRO}','x','x@x.test') RETURNING id`;
const TROCA_VINCULO = `UPDATE public.loja_funcionarios SET funcionario_user_id='${OUTRO}' WHERE id='${id(100)}'`;
const OUTRO_EMAIL = `UPDATE public.profiles SET email='outro@ex.test' WHERE user_id='${DONO}' RETURNING email`;

const retrato = async () => JSON.stringify([(await db.query("SELECT * FROM public.profiles ORDER BY user_id")).rows, (await db.query("SELECT * FROM public.loja_funcionarios ORDER BY id")).rows]);
const antes = await retrato();
let conferencia;
for (let i = 0; i < 2; i++) conferencia = (await db.exec(M1)).at(-1).rows;
assert.equal(await retrato(), antes); ok("aplicada 2x sem erro e sem mudar dado");
assert.deepEqual(conferencia.map((l) => l.resultado), ["OK", "OK", "OK", "OK"]); ok("conferência: 4 linhas OK");

assert.equal((await como("authenticated", DONO, NOVO_VINCULO)).erro, "42501"); ok("funcionário: dono não define o vínculo ao incluir");
assert.equal((await como("authenticated", DONO, TROCA_VINCULO)).erro, "42501"); ok("funcionário: dono não altera o vínculo");
assert.equal((await como("authenticated", GERENTE, NOVO_VINCULO.replace(DONO, DONO_FILIAL))).erro, "42501"); ok("funcionário: gerente também não");
assert.equal((await como("authenticated", GERENTE, `UPDATE public.loja_funcionarios SET loja_user_id='${GERENTE}' WHERE id='${id(100)}'`)).n, 0); ok("funcionário: gerente não alcança outra loja");
assert.equal((await como("authenticated", DONO, `UPDATE public.loja_funcionarios SET loja_user_id='${DONO_FILIAL}' WHERE id='${id(100)}'`)).erro, "42501"); ok("funcionário: ninguém move o registro de loja");
assert.equal((await como("authenticated", DONO, `UPDATE public.loja_funcionarios SET funcionario_user_id='${FUNC}', nome='N' WHERE id='${id(100)}'`)).n, 1); ok("funcionário: reenviar o mesmo vínculo não dá erro");
const EU = `UPDATE public.empresa_usuarios SET %s WHERE id='${id(200)}'`;
for (const c of [`gerente_id='${OUTRO}'`, `empresa_id='${id(301)}'`]) assert.equal((await como("authenticated", DONO_FILIAL, EU.replace("%s", c))).erro, "42501");
ok("gerente: vínculo não muda pelo app");
const NOVA_GERENCIA = `INSERT INTO public.empresa_usuarios (empresa_id,gerente_id,proprietario_id) VALUES ('${id(301)}','${OUTRO}','${DONO}') RETURNING id`;
assert.equal((await como("authenticated", DONO, NOVA_GERENCIA)).erro, "42501"); ok("gerente: vínculo não nasce pelo app");
assert.equal((await como("service_role", null, NOVA_GERENCIA)).linhas?.length, 1); ok("gerente: criar-filial (service_role) continua");
assert.equal((await como("authenticated", DONO_FILIAL, EU.replace("%s", "permissoes='{\"pdv\":true}'"))).n, 1); ok("gerente: a tela ainda salva as permissões");
assert.equal((await como("authenticated", DONO, `UPDATE public.loja_funcionarios SET nome='Novo', ativo=false, email='z@z.test' WHERE id='${id(100)}'`)).n, 1); ok("Equipe: dono ainda edita nome, ativo e demais campos");
assert.equal((await como("authenticated", DONO, `INSERT INTO public.loja_funcionarios (loja_user_id,funcionario_user_id,nome,email,eh_dono) VALUES ('${DONO}',NULL,'Dono','dono@ex.test',true) RETURNING id`)).linhas?.length, 1); ok("'Incluir meu usuário como funcionário' continua");
assert.equal((await como("authenticated", DONO, `DELETE FROM public.loja_funcionarios WHERE id='${id(100)}'`)).n, 1); ok("dono ainda exclui funcionário");
assert.equal((await como("service_role", null, NOVO_VINCULO)).linhas?.length, 1); ok("criar-funcionario (service_role) continua vinculando");

assert.equal((await como("authenticated", DONO, OUTRO_EMAIL)).linhas[0].email, "dono@ex.test"); ok("perfil: o e-mail acompanha o do login (UPDATE)");
assert.equal((await como("authenticated", SEM_PERFIL, `INSERT INTO public.profiles (user_id,nome,email) VALUES ('${SEM_PERFIL}','N','outro@ex.test') RETURNING email`)).linhas[0].email, "novo@ex.test"); ok("perfil: idem ao inserir");
assert.equal((await como("authenticated", DONO, `INSERT INTO public.profiles (user_id,email) VALUES ('${DONO}','outro@ex.test') ON CONFLICT (user_id) DO UPDATE SET email='outro@ex.test' RETURNING email`)).linhas[0].email, "dono@ex.test"); ok("perfil: idem por upsert");
assert.equal((await como("authenticated", DONO, `UPDATE public.profiles SET idioma='es' WHERE user_id='${DONO}' RETURNING email`)).linhas[0].email, "dono@ex.test"); ok("perfil: os outros campos seguem editáveis");
assert.equal((await como("service_role", null, `UPDATE public.profiles SET email='trocado@ex.test' WHERE user_id='${DONO}' RETURNING email`)).linhas[0].email, "trocado@ex.test"); ok("funções do servidor ainda sincronizam o e-mail");
for (const f of ["recusar_vinculo_pelo_app", "profiles_email_do_login"]) assert.equal((await como("authenticated", DONO, `SELECT public.${f}()`)).erro, "42501");
ok("funções não chamáveis pelo app");

// cadastro: o handle_new_user de verdade grava o e-mail do login
const I18N = ler("supabase/migrations/20261030120000_i18n_mercado_idioma_etapa1.sql");
await db.exec(`ALTER TABLE public.profiles ${["celular", "fbc", "fbp", "fbclid", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "mercado"].map((c) => `ADD COLUMN ${c} text`).join(", ")};`);
await db.exec(I18N.match(/CREATE OR REPLACE FUNCTION public\.handle_new_user\(\)[\s\S]*?\$function\$;/)[0]);
await db.exec(`CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
  INSERT INTO auth.users VALUES ('${id(7)}','cadastro@ex.test','{"nome":"C"}');`);
assert.equal((await db.query(`SELECT email FROM public.profiles WHERE user_id='${id(7)}'`)).rows[0].email, "cadastro@ex.test"); ok("cadastro novo cria o perfil com o e-mail");

await db.exec(ROLLBACK); await db.exec(ROLLBACK);
assert.equal((await como("authenticated", DONO, NOVO_VINCULO)).linhas?.length, 1); ok("rollback (2x) retira as travas");
console.log(`\n${n} verificações OK`);
