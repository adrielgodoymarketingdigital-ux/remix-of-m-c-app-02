// Fiscal 7 (D): migration 20270104120000 em PGlite (2 vezes), RLS da tabela e do bucket.
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node scripts/testes-fiscal/notas-arquivos-7-pglite.mjs
import assert from "node:assert/strict";
import { A, B, bancoCom, criarRunner, FUNC, lerMigration } from "./baseFiscalPglite.mjs";

const MIGRATION = "20270104120000_fiscal_notas_arquivos.sql";
const NA = "aaaaaaaa-0000-4000-8000-000000000001";
const NB = "bbbbbbbb-0000-4000-8000-000000000001";
const SHA = "a".repeat(64);
const caminho = (u, n, arq = "xml.xml") => `${u}/${n}/${arq}`;

const db = await bancoCom();
const { teste, como, recusa, fim } = criarRunner(db);
// Réplica mínima do Storage, com os privilégios amplos do Supabase: quem barra é a policy.
await db.exec(`
  CREATE SCHEMA storage;
  GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, UNIQUE (bucket_id, name));
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT ALL ON storage.objects, storage.buckets TO anon, authenticated, service_role;
  INSERT INTO storage.buckets VALUES ('notas-fiscais', 'notas-fiscais', false, 10485760, NULL);
  INSERT INTO public.notas_fiscais (id, user_id, tipo, ambiente, status) VALUES
    ('${NA}', '${A}', 'nfse', 'producao', 'autorizada'), ('${NB}', '${B}', 'nfce', 'homologacao', 'autorizada');
`);
const temFunc = (await db.query("SELECT to_regprocedure('public.is_funcionario_of(uuid)') IS NOT NULL AS ok")).rows[0].ok;
if (!temFunc) {
  const fonte = lerMigration("20260207001545_09939c28-bbe9-4b0d-9d87-1d82582c5527.sql");
  const ini = fonte.indexOf("CREATE OR REPLACE FUNCTION");
  await db.exec(fonte.slice(ini, fonte.indexOf("$$;", ini) + 3));
}
const zerar = async () => (await db.query("SELECT ordem, acao, tabela, filtro FROM public._zerar_catalogo() ORDER BY ordem").catch(() =>
  db.query("SELECT * FROM public._zerar_catalogo() ORDER BY ordem"))).rows;
const antes = await zerar();

await teste("aplica duas vezes; bucket privado, 10 MB, só XML e PDF; catálogo ganha 1 linha", async () => {
  await db.exec(lerMigration(MIGRATION));
  const primeira = await zerar();
  await db.exec(lerMigration(MIGRATION));
  const depois = await zerar();
  assert.equal(depois.length, antes.length + 1);
  assert.deepEqual(depois, primeira);
  const nova = depois.find((l) => l.tabela === "public.notas_fiscais_arquivos");
  const irma = depois.find((l) => l.tabela === "public.notas_fiscais");
  assert.deepEqual({ ...nova, ordem: 0, tabela: "" }, { ...irma, ordem: 0, tabela: "" }, "tratada diferente de notas_fiscais");
  const b = (await db.query("SELECT * FROM storage.buckets WHERE id = 'notas-fiscais-arquivos'")).rows;
  assert.equal(b.length, 1);
  assert.equal(b[0].public, false);
  assert.equal(Number(b[0].file_size_limit), 10485760);
  assert.deepEqual(b[0].allowed_mime_types, ["application/xml", "text/xml", "application/pdf"]);
});

const inserir = `INSERT INTO public.notas_fiscais_arquivos (nota_id, user_id, tipo, caminho, tamanho_bytes, sha256) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`;
await teste("service role grava; repetido, caminho de outra loja, tamanho e hash inválidos são recusados", async () => {
  await como("service_role", null, inserir, [NA, A, "xml", caminho(A, NA), 10, SHA], true);
  await como("service_role", null, inserir, [NB, B, "xml", caminho(B, NB), 10, SHA], true);
  await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('notas-fiscais-arquivos', $1), ('notas-fiscais-arquivos', $2), ('notas-fiscais-arquivos', 'sem-loja/x.xml'), ('notas-fiscais', $1)", [caminho(A, NA), caminho(B, NB)]);
  const tenta = (...v) => como("service_role", null, inserir, v);
  await recusa(tenta(NA, A, "xml", caminho(A, NA), 10, SHA), /uq_notas_fiscais_arquivos_nota_tipo/);
  await recusa(tenta(NA, A, "pdf", caminho(B, NA, "pdf.pdf"), 10, SHA), /notas_fiscais_arquivos_caminho/);
  await recusa(tenta(NA, A, "pdf", caminho(A, NA, "pdf.pdf"), 10485761, SHA), /tamanho_bytes/);
  await recusa(tenta(NA, A, "pdf", caminho(A, NA, "pdf.pdf"), 10, "x"), /sha256/);
  await recusa(tenta(NA, A, "zip", caminho(A, NA, "zip.xml"), 10, SHA), /tipo/);
  assert.equal((await tenta(NA, A, "xml_cancelamento", caminho(A, NA, "xml_cancelamento.xml"), 10, SHA)).length, 1);
});

const lerTabela = "SELECT user_id FROM public.notas_fiscais_arquivos";
const lerBucket = "SELECT name FROM storage.objects WHERE bucket_id = 'notas-fiscais-arquivos'";
await teste("leitura: cada loja só a sua; funcionário a da loja dele; funcionário desativado nada", async () => {
  for (const [quem, dono, nota] of [[A, A, NA], [FUNC, A, NA], [B, B, NB]]) {
    assert.deepEqual(await como("authenticated", quem, lerTabela), [{ user_id: dono }]);
    assert.deepEqual(await como("authenticated", quem, lerBucket), [{ name: caminho(dono, nota) }]);
  }
  await db.query("UPDATE public.loja_funcionarios SET ativo = false WHERE funcionario_user_id = $1", [FUNC]);
  assert.equal((await como("authenticated", FUNC, lerTabela)).length + (await como("authenticated", FUNC, lerBucket)).length, 0);
  await db.query("UPDATE public.loja_funcionarios SET ativo = true WHERE funcionario_user_id = $1", [FUNC]);
  assert.equal((await como("authenticated", A, "SELECT name FROM storage.objects WHERE bucket_id = 'notas-fiscais'")).length, 0, "a policy nova abriu outro bucket");
});

await teste("dono e funcionário não gravam, não alteram e não apagam (tabela e bucket)", async () => {
  for (const quem of [A, FUNC]) {
    await recusa(como("authenticated", quem, inserir, [NA, A, "pdf", caminho(A, NA, "pdf.pdf"), 10, SHA]), /permission denied/);
    await recusa(como("authenticated", quem, "UPDATE public.notas_fiscais_arquivos SET sha256 = sha256"), /permission denied/);
    await recusa(como("authenticated", quem, "DELETE FROM public.notas_fiscais_arquivos"), /permission denied/);
    await recusa(como("authenticated", quem, "INSERT INTO storage.objects (bucket_id, name) VALUES ('notas-fiscais-arquivos', $1)", [caminho(A, NA, "pdf.pdf")]), /row-level security/);
    assert.equal((await como("authenticated", quem, "UPDATE storage.objects SET name = name RETURNING id")).length, 0);
    assert.equal((await como("authenticated", quem, "DELETE FROM storage.objects RETURNING id")).length, 0);
  }
});

await teste("anon: nada na tabela nem no bucket", async () => {
  await recusa(como("anon", null, lerTabela), /permission denied/);
  assert.equal((await como("anon", null, lerBucket)).length, 0);
});

await teste("bucket já existente e público: recusa e não cria nada", async () => {
  const outro = await bancoCom();
  await outro.exec(`CREATE SCHEMA storage; CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    INSERT INTO storage.buckets VALUES ('notas-fiscais-arquivos', 'x', true, NULL, NULL);`);
  await recusa(outro.exec(lerMigration(MIGRATION)), /PÚBLICO/);
  await outro.exec("ROLLBACK");
  assert.equal((await outro.query("SELECT to_regclass('public.notas_fiscais_arquivos') AS t")).rows[0].t, null);
});

fim();
