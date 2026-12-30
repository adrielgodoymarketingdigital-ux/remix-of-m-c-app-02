// Migration 20270112120000 num Postgres local (PGlite). Não toca em produção.
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/testes-servico-peca/migration.pglite.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const { PGlite } = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"))("@electric-sql/pglite");
const MIGRATION = readFileSync(join(aqui, "../../supabase/migrations/20270112120000_servico_peca_estoque_qualidade.sql"), "utf8");
const sql = (nome) => readFileSync(join(aqui, nome), "utf8");

const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b";
const id = (n) => `10000000-0000-0000-0000-00000000000${n}`;
const BASE = `
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth, public TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.pecas (id uuid PRIMARY KEY, user_id uuid NOT NULL, nome text NOT NULL);
CREATE TABLE public.produtos (id uuid PRIMARY KEY, user_id uuid NOT NULL, nome text NOT NULL);
CREATE TABLE public.servicos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, nome text NOT NULL, preco numeric, custo numeric,
  lucro numeric GENERATED ALWAYS AS (preco - custo) STORED, peca_id uuid REFERENCES public.pecas (id));
ALTER TABLE public.servicos ENABLE ROW LEVEL SECURITY;
CREATE POLICY dono ON public.servicos USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
INSERT INTO public.pecas VALUES ('${id(1)}', '${A}', 'Tela'), ('${id(2)}', '${A}', 'Bateria');
INSERT INTO public.produtos VALUES ('${id(3)}', '${A}', 'Película');
INSERT INTO public.servicos (user_id, nome, preco, custo, peca_id) VALUES ('${A}', 'Troca antiga', 100, 40, '${id(1)}'), ('${B}', 'De outra loja', 10, 0, NULL);
`;
const db = new PGlite();
const linhas = async (q) => (await db.query(q)).rows;
let n = 0;
const ok = async (nome, fn) => { await fn(); n++; console.log(`OK   ${nome}`); };
await db.exec(BASE);
const antes = await linhas("SELECT id, user_id, nome, preco, custo, lucro, peca_id FROM public.servicos ORDER BY nome");
const politicas = await linhas("SELECT policyname, qual, with_check FROM pg_policies ORDER BY 1");
await db.exec(MIGRATION);

await ok("roda duas vezes; nenhuma linha antiga nem policy muda", async () => {
  await db.exec(MIGRATION);
  assert.deepEqual(await linhas("SELECT id, user_id, nome, preco, custo, lucro, peca_id FROM public.servicos ORDER BY nome"), antes);
  assert.deepEqual(await linhas("SELECT policyname, qual, with_check FROM pg_policies ORDER BY 1"), politicas);
  assert.equal((await linhas("SELECT 1 FROM public.servicos WHERE peca_estoque_id IS NOT NULL OR produto_estoque_id IS NOT NULL")).length, 0);
});
await ok("conferência: todos os números esperados", async () => {
  for (const l of await linhas(sql("verificacao.sql"))) assert.ok(l.esperado.startsWith(l.valor), `${l.item}: ${l.valor}`);
});
await ok("peça ou produto, nunca os dois; item inexistente é recusado", async () => {
  await db.exec(`INSERT INTO public.servicos (user_id, nome, preco, custo, peca_estoque_id) VALUES ('${A}', 'Troca nova', 80, 0, '${id(2)}')`);
  await db.exec(`INSERT INTO public.servicos (user_id, nome, preco, custo, produto_estoque_id) VALUES ('${A}', 'Aplicar película', 15, 0, '${id(3)}')`);
  await assert.rejects(db.exec(`UPDATE public.servicos SET produto_estoque_id = '${id(3)}' WHERE nome = 'Troca nova'`), /servicos_um_item_estoque_check/);
  await assert.rejects(db.exec(`UPDATE public.servicos SET peca_estoque_id = '${id(9)}' WHERE nome = 'Troca nova'`), /peca_estoque_id_fkey/);
});
await ok("apagar a peça desfaz só o vínculo novo; o antigo continua protegendo", async () => {
  await db.exec(`DELETE FROM public.pecas WHERE id = '${id(2)}'; DELETE FROM public.produtos WHERE id = '${id(3)}'`);
  assert.deepEqual(await linhas("SELECT nome, peca_estoque_id, produto_estoque_id FROM public.servicos WHERE nome IN ('Troca nova', 'Aplicar película') ORDER BY 1"),
    [{ nome: "Aplicar película", peca_estoque_id: null, produto_estoque_id: null }, { nome: "Troca nova", peca_estoque_id: null, produto_estoque_id: null }]);
  await assert.rejects(db.exec(`DELETE FROM public.pecas WHERE id = '${id(1)}'`), /servicos_peca_id_fkey/);
});
await ok("RLS: cada loja só vê e altera os próprios serviços", async () => {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${B}', false)`);
  assert.deepEqual(await linhas("SELECT nome FROM public.servicos"), [{ nome: "De outra loja" }]);
  assert.equal((await db.query(`UPDATE public.servicos SET peca_estoque_id = '${id(1)}' WHERE nome = 'Troca nova'`)).affectedRows, 0);
  await db.exec("RESET ROLE");
});
await ok("coluna já existente com outro tipo: aborta sem mudar nada", async () => {
  const outro = new PGlite();
  await outro.exec(BASE); await outro.exec("ALTER TABLE public.pecas ADD COLUMN qualidade integer");
  await assert.rejects(outro.exec(MIGRATION), /SPE001.*pecas.qualidade/);
  await outro.exec("ROLLBACK");
  assert.equal((await outro.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'servicos' AND column_name LIKE '%estoque_id'")).rows.length, 0);
});
await ok("rollback volta ao que era e a migration entra de novo", async () => {
  await db.exec(sql("rollback.sql"));
  assert.deepEqual(await linhas("SELECT * FROM public.servicos WHERE nome IN ('Troca antiga', 'De outra loja') ORDER BY nome"), antes);
  await db.exec(MIGRATION);
});
console.log(`${n} testes, 0 falhas`);
