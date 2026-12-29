// Prova da migration real em Postgres local (PGlite 0.3.16). Dados ficticios.
//   PGLITE_PATH=<.../@electric-sql/pglite/dist/index.js> node scripts/testes-caixa-abertura/migration.pglite.mjs
import { readFileSync } from "node:fs";
const { PGlite } = await import(process.env.PGLITE_PATH ?? "@electric-sql/pglite");
const ler = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const MIGRATION = ler("../../supabase/migrations/20270107120000_caixa_abertura_detalhe.sql");

let ok = 0, falhas = 0;
const confere = (nome, obtido, esperado) => {
  const igual = JSON.stringify(obtido) === JSON.stringify(esperado);
  igual ? ok++ : falhas++;
  console.log(`${igual ? "ok   " : "FALHA"} ${nome}${igual ? "" : `: ${JSON.stringify(obtido)} != ${JSON.stringify(esperado)}`}`);
};

const db = new PGlite();
const U = "00000000-0000-4000-8000-0000000000aa";
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY); INSERT INTO auth.users VALUES ('${U}');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
`);
await db.exec(ler("../../supabase/migrations/20260428161811_create_caixas.sql"));
await db.exec(ler("../../supabase/migrations/20260519000001_add_proprietario_id_caixas.sql"));
await db.exec(ler("../../supabase/migrations/20261118120000_caixa_hora_servidor.sql"));
await db.exec(`
  GRANT USAGE ON SCHEMA public, auth TO authenticated; GRANT ALL ON public.caixas TO authenticated;
  INSERT INTO public.caixas (user_id, saldo_inicial, status, saldo_final) VALUES ('${U}', 100, 'fechado', 480.55), ('${U}', 0, 'aberto', NULL), ('${U}', 33.33, 'aberto', NULL);
`);
const foto = async () => (await db.query("SELECT id, user_id, data_abertura, data_fechamento, saldo_inicial, saldo_final, status, observacoes, created_at FROM public.caixas ORDER BY id")).rows;
const antes = await foto();
await db.exec(MIGRATION);
let erro2 = null;
try { await db.exec(MIGRATION); } catch (e) { erro2 = e.message; }
confere("aplicada 2 vezes sem erro", erro2, null);
confere("nenhum caixa existente mudou", await foto(), antes);
confere("caixas existentes ficam com detalhe NULL", (await db.query("SELECT count(*)::int n FROM public.caixas WHERE saldo_inicial_detalhe IS NOT NULL")).rows[0].n, 0);
confere("um unico CHECK, validado", (await db.query("SELECT count(*)::int n, bool_and(convalidated) v FROM pg_constraint WHERE conname = 'caixas_saldo_inicial_detalhe_soma'")).rows[0], { n: 1, v: true });
confere("coluna jsonb, nula, sem default", (await db.query("SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'caixas' AND column_name = 'saldo_inicial_detalhe'")).rows[0], { data_type: "jsonb", is_nullable: "YES", column_default: null });

// Como o app: papel authenticated, com RLS.
await db.exec(`SET ROLE authenticated; SET app.uid = '${U}';`);
const inserir = async (saldo, detalhe) => {
  try {
    await db.query("INSERT INTO public.caixas (user_id, saldo_inicial, saldo_inicial_detalhe) VALUES ($1, $2, $3::text::jsonb)", [U, saldo, detalhe === null ? null : JSON.stringify(detalhe)]);
    return "aceito";
  } catch (e) { return e.code; }
};
const d = (pix, notas, moedas) => ({ pix, notas, moedas });
for (const [nome, saldo, det, esperado] of [
  ["so o total (NULL)", 300, null, "aceito"],
  ["soma certa", 262.85, d(100, 150.5, 12.35), "aceito"],
  ["tudo zero com saldo 0", 0, d(0, 0, 0), "aceito"],
  ["diferenca de 1 centavo", 100.01, d(50, 50, 0), "aceito"],
  ["diferenca de 2 centavos", 100.02, d(50, 50, 0), "23514"],
  ["soma menor", 300, d(100, 100, 0), "23514"],
  ["soma maior", 100, d(100, 100, 0), "23514"],
  ["falta uma parte", 100, { pix: 50, notas: 50 }, "23514"],
  ["parte nula", 100, d(50, 50, null), "23514"],
  ["parte em texto", 100, d("50", 50, 0), "23514"],
  ["negativo que fecha a soma", 100, d(-50, 150, 0), "23514"],
  ["lista no lugar do objeto", 0, [], "23514"],
  ["jsonb null", 0, "JSONNULL", "23514"],
  ["texto no lugar do objeto", 0, "x", "23514"],
]) {
  if (det === "JSONNULL") {
    let r = "aceito";
    try { await db.query("INSERT INTO public.caixas (user_id, saldo_inicial, saldo_inicial_detalhe) VALUES ($1, 0, 'null'::jsonb)", [U]); } catch (e) { r = e.code; }
    confere(`${nome}: ${esperado}`, r, esperado);
  } else confere(`${nome}: ${esperado}`, await inserir(saldo, det), esperado);
}
confere("fechar caixa antigo e caixa separado continua funcionando", (await db.query("UPDATE public.caixas SET status = 'fechado', saldo_final = 1 WHERE status = 'aberto' RETURNING data_fechamento IS NOT NULL AS f")).rows.every((r) => r.f), true);

const consulta = ler("./conferencia.sql");
await db.exec("RESET ROLE");
const linhas = (await db.query(consulta)).rows;
console.table(linhas);
confere("consulta de conferencia: tudo OK", linhas.filter((l) => l.situacao === "FALTA").length, 0);
confere("consulta sem acentos e com LIMIT no fim", [/^[\x00-\x7F]*$/.test(consulta), /LIMIT \d+;\s*$/.test(consulta)], [true, true]);
confere("migration sem DROP/DELETE/UPDATE", /^\s*(DROP|DELETE|UPDATE)\b/im.test(MIGRATION), false);
console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
