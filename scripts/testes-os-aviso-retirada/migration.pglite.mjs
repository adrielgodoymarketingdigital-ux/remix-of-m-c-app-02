// Prova da migration real em Postgres local (PGlite 0.3.16), sem produção. Dados fictícios.
//   PGLITE_PATH=<.../@electric-sql/pglite/dist/index.js> node scripts/testes-os-aviso-retirada/migration.pglite.mjs
// Confere: colunas NULL por padrão, OS antiga intacta, restrições (máx. 5, 0–1440,
// sem repetidos, sem NULL dentro), idempotência (rodar 2x) e o rollback.
import { readFileSync } from "node:fs";
const { PGlite } = await import(process.env.PGLITE_PATH ?? "@electric-sql/pglite");
const ler = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const MIGRATION = ler("../../supabase/migrations/20261129120000_os_retirada_prevista.sql");
const ROLLBACK = ler("./rollback-20261129120000_os_retirada_prevista.sql");
const [BLOCO1, BLOCO2] = MIGRATION.split("-- Bloco 2 ");

let falhas = 0;
const confere = (nome, obtido, esperado) => {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}${ok ? "" : `: ${JSON.stringify(obtido)} ≠ ${JSON.stringify(esperado)}`}`);
};

const db = new PGlite();
await db.exec(`
  CREATE TABLE public.ordens_servico (id int PRIMARY KEY, numero_os text, status text, data_saida timestamptz, deleted_at timestamptz);
  INSERT INTO public.ordens_servico VALUES (1, '100', 'em_andamento', NULL, NULL), (2, '101', 'entregue', now(), NULL);
`);

// Bloco 1 sozinho (o app já pode gravar; sem restrições ainda).
await db.exec(BLOCO1);
const cols = await db.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'ordens_servico' AND column_name LIKE 'retirada%' ORDER BY column_name`);
confere("colunas criadas, NULL, sem default", cols.rows, [
  { column_name: "retirada_avisos_min", data_type: "ARRAY", is_nullable: "YES", column_default: null },
  { column_name: "retirada_prevista_em", data_type: "timestamp with time zone", is_nullable: "YES", column_default: null },
]);
const antigas = await db.query(`SELECT id, retirada_prevista_em, retirada_avisos_min FROM public.ordens_servico ORDER BY id`);
confere("OS antigas ficam NULL", antigas.rows, [
  { id: 1, retirada_prevista_em: null, retirada_avisos_min: null },
  { id: 2, retirada_prevista_em: null, retirada_avisos_min: null },
]);

// Bloco 2 + idempotência (os 2 blocos de novo).
await db.exec(BLOCO2);
await db.exec(MIGRATION);
const cons = await db.query(`SELECT conname, convalidated FROM pg_constraint WHERE conname LIKE 'ordens_servico_retirada%' ORDER BY conname`);
confere("3 restrições NOT VALID (idempotente)", cons.rows.map((r) => [r.conname, r.convalidated]), [
  ["ordens_servico_retirada_avisos_faixa", false],
  ["ordens_servico_retirada_avisos_max5", false],
  ["ordens_servico_retirada_avisos_unicos", false],
]);

const tenta = async (avisos) => {
  try {
    await db.query(`UPDATE public.ordens_servico SET retirada_prevista_em = '2026-11-29 17:00+00', retirada_avisos_min = $1 WHERE id = 1`, [avisos]);
    return "aceito";
  } catch (e) {
    return `recusado:${/ordens_servico_retirada_avisos_\w+/.exec(e.message)?.[0] ?? e.message}`;
  }
};
confere("[10] aceito", await tenta("{10}"), "aceito");
confere("[30,15,10,5,0] aceito", await tenta("{30,15,10,5,0}"), "aceito");
confere("[] aceito", await tenta("{}"), "aceito");
confere("NULL aceito", await tenta(null), "aceito");
confere("[1440,0] aceito", await tenta("{1440,0}"), "aceito");
confere("6 itens recusado", await tenta("{1,2,3,4,5,6}"), "recusado:ordens_servico_retirada_avisos_max5");
confere("1441 recusado", await tenta("{1441}"), "recusado:ordens_servico_retirada_avisos_faixa");
confere("-1 recusado", await tenta("{-1}"), "recusado:ordens_servico_retirada_avisos_faixa");
confere("NULL dentro recusado", await tenta("{10,NULL}"), "recusado:ordens_servico_retirada_avisos_faixa");
confere("repetido recusado", await tenta("{10,10}"), "recusado:ordens_servico_retirada_avisos_unicos");
confere("repetido longe recusado", await tenta("{30,15,10,5,30}"), "recusado:ordens_servico_retirada_avisos_unicos");
// 2D: o Postgres recusa já no array_position (qualquer recusa serve).
confere("2 dimensões recusado", (await tenta("{{1,2},{3,4}}")).startsWith("recusado:"), true);
confere("índice começando em 0 recusado", await tenta("[0:1]={5,10}"), "recusado:ordens_servico_retirada_avisos_max5");

// Linha antiga (não tocada) segue válida; VALIDATE passa.
await db.exec(`UPDATE public.ordens_servico SET retirada_avisos_min = '{10}' WHERE id = 1;
  ALTER TABLE public.ordens_servico VALIDATE CONSTRAINT ordens_servico_retirada_avisos_max5;
  ALTER TABLE public.ordens_servico VALIDATE CONSTRAINT ordens_servico_retirada_avisos_faixa;
  ALTER TABLE public.ordens_servico VALIDATE CONSTRAINT ordens_servico_retirada_avisos_unicos;`);
confere("VALIDATE CONSTRAINT passa", (await db.query(`SELECT bool_and(convalidated) v FROM pg_constraint WHERE conname LIKE 'ordens_servico_retirada%'`)).rows[0].v, true);

// Rollback
await db.exec(ROLLBACK);
const depois = await db.query(`SELECT count(*)::int n FROM information_schema.columns WHERE table_name = 'ordens_servico' AND column_name LIKE 'retirada%'`);
confere("rollback remove as colunas", depois.rows[0].n, 0);
confere("rollback mantém as OS", (await db.query(`SELECT count(*)::int n FROM public.ordens_servico`)).rows[0].n, 2);

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo ok");
process.exit(falhas ? 1 : 0);
