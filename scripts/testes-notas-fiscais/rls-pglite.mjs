// Notas fiscais (Saída e Entrada): com as migrations REAIS, uma loja não lê notas, cópias,
// compras nem arquivos de outra. A tela não criou SQL; isto prova o que ela já encontra.
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node scripts/testes-notas-fiscais/rls-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, bancoCom, criarRunner, FUNC, GER, lerMigration } from "../testes-fiscal/baseFiscalPglite.mjs";

const NA = "aaaaaaaa-0000-4000-8000-000000000001", NB = "bbbbbbbb-0000-4000-8000-000000000001";
const FILIAL = "eeeeeeee-0000-4000-8000-000000000001";
const CHAVE = { a: "1".repeat(44), filial: "2".repeat(44), b: "3".repeat(44) };
const SHA = "a".repeat(64);

const db = await bancoCom();
const { teste, como, recusa, fim } = criarRunner(db);
// Só o que as migrations reais esperam já existir. A tabela simplificada da base sai: vale a de verdade.
await db.exec(`
  DROP TABLE public.notas_fiscais;
  CREATE TABLE public.empresas (id uuid PRIMARY KEY, proprietario_id uuid, cnpj text);
  CREATE TABLE public.produtos (id uuid PRIMARY KEY);
  CREATE TABLE public.pecas (id uuid PRIMARY KEY);
  CREATE TABLE public.entradas_estoque (id uuid PRIMARY KEY);
  CREATE TABLE public.ordens_servico (id uuid PRIMARY KEY);
  CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
  CREATE SCHEMA storage;
  GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, UNIQUE (bucket_id, name));
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT ALL ON storage.objects, storage.buckets TO anon, authenticated, service_role;
  INSERT INTO storage.buckets VALUES ('notas-fiscais', 'notas-fiscais', false, 10485760, NULL);
`);
if (!(await db.query("SELECT to_regprocedure('public.is_funcionario_of(uuid)') IS NOT NULL AS ok")).rows[0].ok) {
  const fonte = lerMigration("20260207001545_09939c28-bbe9-4b0d-9d87-1d82582c5527.sql"), ini = fonte.indexOf("CREATE OR REPLACE FUNCTION");
  await db.exec(fonte.slice(ini, fonte.indexOf("$$;", ini) + 3));
}
await db.exec(lerMigration("20261022120000_fiscal_etapa1_tabelas.sql"));
await db.exec(lerMigration("20261024120000_xml_compra_etapa3_importacao.sql"));
const fase4 = lerMigration("20261216120000_fiscal_fase4_nfse_os.sql"), p = fase4.indexOf('CREATE POLICY "quem ve a nota le xml e pdf da nota"');
await db.exec(fase4.slice(p, fase4.indexOf(";", p) + 1));
await db.exec(lerMigration("20270104130000_fiscal_notas_arquivos.sql"));

const compra = (dono, empresa, chave) => `('${dono}', ${empresa ? `'${empresa}'` : "NULL"}, '${chave}', '123', '1', '11222333000181', 'Fornecedor', now(), 1000, '${dono}/${chave}.xml', '${dono}')`;
await db.exec(`
  INSERT INTO public.empresas VALUES ('${FILIAL}', '${A}', NULL);
  UPDATE public.empresa_usuarios SET empresa_id = '${FILIAL}' WHERE gerente_id = '${GER}';
  INSERT INTO public.notas_fiscais (id, user_id, tipo, origem, origem_id, referencia, status, ambiente, valor_total) VALUES
    ('${NA}', '${A}', 'nfse', 'os', gen_random_uuid(), 'ra', 'autorizada', 'producao', 10),
    ('${NB}', '${B}', 'nfce', 'venda', gen_random_uuid(), 'rb', 'autorizada', 'producao', 20);
  INSERT INTO public.notas_fiscais_arquivos (nota_id, user_id, tipo, caminho, tamanho_bytes, sha256) VALUES
    ('${NA}', '${A}', 'xml', '${A}/${NA}/xml.xml', 10, '${SHA}'), ('${NB}', '${B}', 'xml', '${B}/${NB}/xml.xml', 10, '${SHA}');
  INSERT INTO public.compras_xml_importadas (user_id, empresa_id, chave_acesso, numero, serie, emitente_cnpj, emitente_nome, data_emissao, valor_total_centavos, xml_path, criado_por) VALUES
    ${compra(A, null, CHAVE.a)}, ${compra(A, FILIAL, CHAVE.filial)}, ${compra(B, null, CHAVE.b)};
  INSERT INTO public.compras_xml_itens (importacao_id, n_item, c_prod, descricao, tipo_destino, acao, quantidade_entrada, custo_unitario_centavos)
    SELECT id, 1, 'x', 'Item', 'produto', 'novo', 1, 100 FROM public.compras_xml_importadas;
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('notas-fiscais', '${A}/${NA}.xml'), ('notas-fiscais', '${B}/${NB}.xml'),
    ('notas-fiscais-arquivos', '${A}/${NA}/xml.xml'), ('notas-fiscais-arquivos', '${B}/${NB}/xml.xml'),
    ('notas-compra-xml', '${A}/${CHAVE.a}.xml'), ('notas-compra-xml', '${A}/${CHAVE.filial}.xml'), ('notas-compra-xml', '${B}/${CHAVE.b}.xml');
  UPDATE public.notas_fiscais SET xml_url = user_id || '/' || id || '.xml';
`);

const LER = {
  notas: "SELECT user_id::text AS dono FROM public.notas_fiscais",
  copias: "SELECT user_id::text AS dono FROM public.notas_fiscais_arquivos",
  compras: "SELECT user_id::text AS dono FROM public.compras_xml_importadas",
  itens: "SELECT i.importacao_id::text AS dono FROM public.compras_xml_itens i",
  arquivos: "SELECT split_part(name, '/', 1) AS dono, bucket_id FROM storage.objects",
};
/** Quem é o dono de cada linha que a pessoa consegue ler SEM filtro nenhum (o pior caso). */
const le = async (papel, quem, oque) => (await como(papel, quem, LER[oque])).map((l) => l.dono).sort();

await teste("dono A e dono B: cada um só lê as próprias notas, cópias, compras e arquivos", async () => {
  for (const [quem, compras] of [[A, 2], [B, 1]]) {
    assert.deepEqual(await le("authenticated", quem, "notas"), [quem]);
    assert.deepEqual(await le("authenticated", quem, "copias"), [quem]);
    assert.deepEqual(await le("authenticated", quem, "compras"), Array(compras).fill(quem));
    assert.equal((await le("authenticated", quem, "itens")).length, compras);
    assert.deepEqual(await le("authenticated", quem, "arquivos"), Array(2 + compras).fill(quem));
  }
});

await teste("pedindo pelo id, pela chave ou pelo caminho da outra loja: zero linhas", async () => {
  for (const [sql, v] of [
    ["SELECT 1 FROM public.notas_fiscais WHERE id = $1", NB], ["SELECT 1 FROM public.notas_fiscais WHERE user_id = $1", B],
    ["SELECT 1 FROM public.notas_fiscais_arquivos WHERE nota_id = $1", NB], ["SELECT 1 FROM public.compras_xml_importadas WHERE user_id = $1", B],
    ["SELECT 1 FROM public.compras_xml_importadas WHERE chave_acesso = $1", CHAVE.b],
    ["SELECT 1 FROM storage.objects WHERE name = $1", `${B}/${CHAVE.b}.xml`], ["SELECT 1 FROM storage.objects WHERE name = $1", `${B}/${NB}/xml.xml`],
    ["SELECT 1 FROM storage.objects WHERE name = $1", `${B}/${NB}.xml`],
  ]) assert.equal((await como("authenticated", A, sql, [v])).length, 0, sql);
});

await teste("bucket notas-compra-xml: o dono TEM leitura do próprio XML (a URL assinada da Entrada funciona)", async () => {
  const r = await como("authenticated", A, "SELECT name FROM storage.objects WHERE bucket_id = 'notas-compra-xml' ORDER BY name");
  assert.deepEqual(r.map((x) => x.name), [`${A}/${CHAVE.a}.xml`, `${A}/${CHAVE.filial}.xml`]);
  const b = (await db.query("SELECT id, public FROM storage.buckets ORDER BY id")).rows;
  assert.deepEqual(b.map((x) => [x.id, x.public]), [["notas-compra-xml", false], ["notas-fiscais", false], ["notas-fiscais-arquivos", false]]);
});

await teste("gerente de A: só a compra da filial dele, com o XML; nenhuma nota da matriz nem da loja B", async () => {
  assert.deepEqual(await le("authenticated", GER, "notas"), []);
  assert.deepEqual((await como("authenticated", GER, "SELECT chave_acesso FROM public.compras_xml_importadas")).map((x) => x.chave_acesso), [CHAVE.filial]);
  assert.deepEqual((await como("authenticated", GER, "SELECT name FROM storage.objects")).map((x) => x.name), [`${A}/${CHAVE.filial}.xml`]);
});

await teste("funcionário de A: nunca a loja B; sem login: nada", async () => {
  for (const oque of ["notas", "copias", "compras", "arquivos"]) assert.equal((await le("authenticated", FUNC, oque)).includes(B), false, oque);
  for (const oque of ["notas", "copias", "compras"]) await recusa(como("anon", null, LER[oque]), /permission denied/);
  assert.deepEqual(await le("anon", null, "arquivos"), []);
});

await teste("admin do MecApp: a RLS libera TODAS as lojas (por isso a tela sempre filtra por user_id)", async () => {
  assert.deepEqual(await le("authenticated", ADMIN, "notas"), [A, B]);
  assert.deepEqual(await le("authenticated", ADMIN, "compras"), [A, A, B]);
  assert.equal((await como("authenticated", ADMIN, "SELECT 1 FROM public.notas_fiscais WHERE user_id = $1 AND empresa_id IS NULL", [ADMIN])).length, 0);
});

await teste("a mesma nota de compra duas vezes na loja: barrada pela chave única; outra loja pode ter a dela", async () => {
  const inserir = (dono, chave) => db.query(`INSERT INTO public.compras_xml_importadas (user_id, empresa_id, chave_acesso, numero, serie, emitente_cnpj, emitente_nome, data_emissao, valor_total_centavos, xml_path, criado_por) VALUES ${compra(dono, null, chave)}`);
  await recusa(inserir(A, CHAVE.a), /compras_xml_importadas_chave_unica/);
  await inserir(B, CHAVE.a);
});
fim();
