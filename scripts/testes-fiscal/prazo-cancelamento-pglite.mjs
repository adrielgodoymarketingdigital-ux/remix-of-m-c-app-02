// Migration 20270109120000 em PGlite (2 vezes): coluna, prazos, RLS, função e "Começar do zero".
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node scripts/testes-fiscal/prazo-cancelamento-pglite.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { A, ADMIN, B, bancoCom, criarRunner, lerMigration, raiz } from "./baseFiscalPglite.mjs";

const N = (n) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const db = await bancoCom();
const { teste, como, recusa, fim } = criarRunner(db);
await db.exec(`
  ALTER TABLE public.configuracoes_loja ADD COLUMN estado text;
  GRANT SELECT ON public.notas_fiscais, public.configuracoes_loja TO authenticated;
  CREATE POLICY dono ON public.notas_fiscais FOR SELECT TO authenticated USING (auth.uid() = user_id);
  UPDATE public.configuracoes_loja SET estado = ' sp ' WHERE user_id = '${A}' AND empresa_id IS NULL;
  INSERT INTO public.notas_fiscais (id, user_id, tipo, ambiente, status) VALUES
    ('${N(1)}', '${A}', 'nfce', 'producao', 'autorizada'), ('${N(2)}', '${A}', 'nfe', 'producao', 'autorizada'),
    ('${N(3)}', '${A}', 'nfse', 'producao', 'autorizada'), ('${N(4)}', '${B}', 'nfce', 'producao', 'autorizada');
`);
const linhas = async (sql) => (await db.query(sql)).rows;
const notasAntes = await linhas("SELECT * FROM public.notas_fiscais ORDER BY id");
const catalogoAntes = await linhas("SELECT * FROM public._zerar_catalogo()");
const prazo = (uid, nota, papel = "authenticated") => como(papel, uid, "SELECT * FROM public.fiscal_prazo_cancelamento($1)", [nota]);

await teste("aplica duas vezes: 3 prazos, notas intactas, catálogo com 1 linha GLOBAL a mais", async () => {
  await db.exec(lerMigration("20270109120000_fiscal_prazo_cancelamento.sql"));
  await db.query("UPDATE public.fiscal_prazos_cancelamento SET observacao = 'editado' WHERE tipo = 'nfe'");
  await db.exec(lerMigration("20270109120000_fiscal_prazo_cancelamento.sql"));
  const p = await linhas("SELECT tipo, uf, minutos, observacao FROM public.fiscal_prazos_cancelamento ORDER BY tipo");
  assert.deepEqual(p.map((x) => [x.tipo, x.uf, x.minutos]), [["nfce", null, 30], ["nfe", null, 1440], ["nfse", null, null]]);
  assert.equal(p[1].observacao, "editado", "rodar de novo não desfaz a edição");
  assert.deepEqual(await linhas("SELECT * FROM public.notas_fiscais ORDER BY id"), notasAntes.map((n) => ({ ...n, autorizada_em: null })));
  const depois = await linhas("SELECT * FROM public._zerar_catalogo()");
  assert.equal(depois.length, catalogoAntes.length + 1);
  assert.equal(depois.find((c) => c.tabela === "public.fiscal_prazos_cancelamento").lista, "GLOBAL");
});

await teste("função: prazo por tipo, hora do servidor, NULL sem hora; UF da loja tem preferência", async () => {
  const [c] = await prazo(A, N(1));
  assert.deepEqual([c.tipo, c.minutos, c.autorizada_em], ["nfce", 30, null]);
  assert.ok(Math.abs(Date.now() - new Date(c.agora).getTime()) < 60000);
  assert.equal((await prazo(A, N(2)))[0].minutos, 1440);
  assert.equal((await prazo(A, N(3)))[0].minutos, null);
  await db.query("INSERT INTO public.fiscal_prazos_cancelamento (tipo, uf, minutos, fonte) VALUES ('nfce', 'SP', 77, 'teste')");
  assert.equal((await prazo(A, N(1)))[0].minutos, 77);
  assert.equal((await prazo(B, N(4)))[0].minutos, 30, "loja sem UF usa a regra nacional");
});

await teste("função respeita a RLS: nota de outra loja não aparece; anon não executa", async () => {
  assert.equal((await prazo(B, N(1))).length, 0);
  await recusa(prazo(null, N(1), "anon"), /permission denied/);
});

await teste("RLS da tabela: logado lê e não grava; admin grava; anon nada; valores inválidos recusados", async () => {
  const inserir = "INSERT INTO public.fiscal_prazos_cancelamento (tipo, uf, minutos, fonte) VALUES ($1, $2, $3, 'teste') RETURNING id";
  assert.equal((await como("authenticated", B, "SELECT * FROM public.fiscal_prazos_cancelamento")).length, 4);
  await recusa(como("authenticated", B, inserir, ["nfe", "RJ", 60]), /row-level security/);
  assert.equal((await como("authenticated", B, "UPDATE public.fiscal_prazos_cancelamento SET minutos = 1 RETURNING id")).length, 0);
  assert.equal((await como("authenticated", B, "DELETE FROM public.fiscal_prazos_cancelamento RETURNING id")).length, 0);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_prazos_cancelamento"), /permission denied/);
  assert.equal((await como("authenticated", ADMIN, inserir, ["nfe", "RJ", 60])).length, 1);
  assert.equal((await como("authenticated", ADMIN, "UPDATE public.fiscal_prazos_cancelamento SET minutos = 40 WHERE uf = 'SP' RETURNING id")).length, 1);
  await recusa(como("authenticated", ADMIN, inserir, ["nfe", null, 60]), /uq_fiscal_prazos/);
  await recusa(como("authenticated", ADMIN, inserir, ["nfe", "rj", 60]), /check constraint/);
  await recusa(como("authenticated", ADMIN, inserir, ["nfe", "RJ", 0]), /check constraint/);
});

await teste("consulta de conferência: tudo ok = true, com LIMIT, sem acento e sem alinhamento", async () => {
  const sql = readFileSync(join(raiz, "scripts/fiscal-prazo-cancelamento/conferencia.sql"), "utf8");
  assert.ok(!/[^\x00-\x7F]/.test(sql) && /LIMIT \d+;\s*$/.test(sql) && !/\S {2,}\S/.test(sql));
  const r = await linhas(sql);
  assert.equal(r.length, 9);
  assert.deepEqual(r.filter((x) => x.ok !== true), []);
});

fim();
