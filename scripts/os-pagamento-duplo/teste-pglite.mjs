// OS pagamento duplo — FASE 1 — teste da migration num Postgres 17 local (PGlite).
// Não toca em produção. Réplica mínima das tabelas que fn_extrato_eventos_raw lê;
// dados fictícios.
//
// Rodar (o PGlite não é dependência do projeto; 0.3.4 quebra em RAISE, 0.3.16 não):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/os-pagamento-duplo/teste-pglite.mjs
//
// O que prova:
//  A) OS sem 2ª forma: Extrato idêntico antes (função de 20261007120000) x depois
//     (migration), em 5 combinações de parâmetros, linha a linha.
//  B) OS com 2ª forma: valor por OS correto, uma linha por OS (sem dupla
//     contagem), nunca acima do total; paridade com getValorFaturavelOS (TS).
//  C) Constraints; D) mutantes (o teste B tem que falhar); E) diagnóstico,
//     verificação e rollback (inclusive a trava com OS de 2 formas).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");
const { getValorFaturavelOS } = await import(join(raiz, "src/lib/vendasFinanceiras.ts"));

const MIGRATION = ler("supabase/migrations/20261208120000_os_pagamento_duplo_base.sql");
const APLICAR = ler("scripts/os-pagamento-duplo/2-aplicar.sql");
const DIAG = ler("scripts/os-pagamento-duplo/1-diagnostico-antes.sql");
const VERIF = ler("scripts/os-pagamento-duplo/3-verificacao.sql");
const ROLLBACK = ler("scripts/os-pagamento-duplo/4-rollback.sql");

// Texto da função ANTES: o mesmo bloco da migration 20261007120000 (a "viva").
const anterior = ler("supabase/migrations/20261007120000_troca_devolucao_diferenca.sql");
const FN_ANTES = anterior.slice(
  anterior.indexOf("CREATE OR REPLACE FUNCTION public.fn_extrato_eventos_raw"),
  anterior.indexOf("$function$;") + "$function$;".length,
);
const FN_DEPOIS = MIGRATION.slice(
  MIGRATION.indexOf("CREATE OR REPLACE FUNCTION public.fn_extrato_eventos_raw"),
  MIGRATION.indexOf("$function$;") + "$function$;".length,
);

let falhas = 0;
let checagens = 0;
function caso(nome, fn) {
  checagens++;
  try {
    fn();
    console.log(`  ok   ${nome}`);
  } catch (e) {
    falhas++;
    console.log(`  FALHA ${nome}\n        ${String(e.message).split("\n").slice(0, 6).join("\n        ")}`);
  }
}

// ---------------------------------------------------------------------------
// Réplica mínima
// ---------------------------------------------------------------------------
const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.is_funcionario_of(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ select false $$;

CREATE TYPE public.forma_pagamento AS ENUM ('dinheiro','pix','debito','credito','credito_parcelado','a_receber','a_prazo','outro');
CREATE TYPE public.status_conta AS ENUM ('pendente','pago','recebido');
CREATE TYPE public.tipo_conta AS ENUM ('pagar','receber');

CREATE TABLE public.vendas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid, data timestamptz,
  total numeric, valor_desconto_manual numeric, valor_desconto_cupom numeric, valor_troca numeric,
  forma_pagamento public.forma_pagamento, segunda_forma_pagamento text, valor_segunda_forma numeric,
  observacoes text, deleted_at timestamptz, cancelada boolean, recebido boolean, parcela_numero int,
  peca_id uuid, grupo_venda uuid);
CREATE TABLE public.vendas_avulsas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid,
  created_at timestamptz, valor numeric, descricao text, deleted_at timestamptz);
CREATE TABLE public.servicos_avulsos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid,
  empresa_id uuid, created_at timestamptz, preco numeric, nome text, status text);
CREATE TABLE public.ordens_servico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid, numero_os text,
  total numeric, forma_pagamento public.forma_pagamento, avarias jsonb, status text,
  data_caixa date, deleted_at timestamptz);
CREATE TABLE public.contas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, empresa_id uuid,
  os_numero text, tipo public.tipo_conta, status public.status_conta, data_pagamento date,
  valor numeric, valor_pago numeric, nome text, descricao text);
CREATE TABLE public.caixas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), proprietario_id uuid,
  user_id uuid, empresa_id uuid);
CREATE TABLE public.caixa_movimentacoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), caixa_id uuid,
  tipo text, valor numeric, motivo text, created_at timestamptz);
CREATE TABLE public.extrato_lancamentos_manuais (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid, empresa_id uuid, data date, tipo text, categoria text, valor numeric, motivo text,
  conta_no_saldo boolean);
CREATE TABLE public.vendas_trocas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid,
  empresa_id uuid, grupo_venda uuid, cancelada boolean, valor_devolvido numeric, forma_devolucao text);
`;

const U = "11111111-1111-1111-1111-111111111111";
const OUTRO = "22222222-2222-2222-2222-222222222222";
const MATRIZ = "aaaaaaaa-0000-0000-0000-000000000001";
const FILIAL = "aaaaaaaa-0000-0000-0000-000000000002";

const dp = (o) => JSON.stringify({ dados_pagamento: o });

// OS de uma forma só (todas as que existem hoje): [numero, total, forma coluna, avarias, status, data_caixa, empresa, conta status|null, deleted]
const OS_SIMPLES = [
  ["101", 300, "dinheiro", dp({ forma: "dinheiro" }), "entregue", "2026-11-03", null, "recebido"],
  ["102", 450, "pix", dp({ forma: "pix" }), "entregue", "2026-11-03", MATRIZ, "recebido"],
  ["103", 800, "credito", dp({ forma: "credito", parcelas: 2 }), "entregue", "2026-11-04", FILIAL, "recebido"],
  ["104", 500, "a_prazo", dp({ forma: "a_prazo" }), "entregue", "2026-11-05", null, "pendente"],
  ["105", 500, "a_prazo", dp({ forma: "a_prazo" }), "entregue", "2026-11-05", null, "recebido"],
  ["106", 500, "a_prazo", dp({ forma: "a_prazo" }), "entregue", "2026-11-05", null, null],
  ["107", 600, "pix", dp({ forma: "pix", entrada: 200, forma_pagamento_entrada: "dinheiro" }), "entregue", "2026-11-06", null, "pendente"],
  ["108", 600, "pix", dp({ forma: "pix", entrada: 200, forma_pagamento_entrada: "dinheiro" }), "entregue", "2026-11-06", null, "recebido"],
  ["109", 600, "a_prazo", dp({ forma: "a_prazo", entrada: 150 }), "entregue", "2026-11-06", null, "pendente"],
  ["110", 600, "debito", dp({ forma: "debito", entrada: 100, saldo_cancelado: true }), "entregue", "2026-11-07", null, "pendente"],
  ["111", 250, "dinheiro", dp({ forma: "dinheiro" }), "finalizado", "2026-11-07", null, null],
  ["112", 250, "dinheiro", dp({ forma: "dinheiro" }), "garantia", "2026-11-08", MATRIZ, "recebido"],
  ["113", 250, "dinheiro", dp({ forma: "dinheiro" }), "cancelado", "2026-11-08", null, null],
  ["114", 250, "dinheiro", dp({ forma: "dinheiro" }), "entregue", null, null, null],
  ["115", 250, "dinheiro", dp({ forma: "dinheiro" }), "entregue", "2026-11-09", null, null, true],
  ["116", 390, "pix", null, "entregue", "2026-11-09", null, null],
  ["117", 390, null, dp({ forma: "credito_parcelado", parcelas: 3 }), "entregue", "2026-11-10", FILIAL, "recebido"],
  ["118", 700, "a_receber", dp({ forma: "a_receber" }), "entregue", "2026-11-10", null, "pendente"],
  ["119", 0, "dinheiro", dp({ forma: "dinheiro" }), "entregue", "2026-11-10", null, null],
  ["120", 999, "outro", dp({ forma: "outro" }), "entregue", "2026-11-11", null, "pago"],
];

// OS com 2 formas: [numero, total, forma coluna, avarias, status, data_caixa, conta, 2ª forma, valor 2ª, esperado no Extrato (null = não aparece), descrição]
const OS_DUPLAS = [
  ["201", 300, "dinheiro", dp({ forma: "dinheiro" }), "entregue", "2026-11-12", "recebido", "pix", 100, 300, "dinheiro+pix quitada"],
  ["202", 500, "credito", dp({ forma: "credito" }), "entregue", "2026-11-12", null, "dinheiro", 200, 500, "crédito+dinheiro sem conta"],
  ["203", 400, "pix", dp({ forma: "pix" }), "entregue", "2026-11-13", "pendente", "a_prazo", 150, 250, "pix + fatia a prazo pendente"],
  ["204", 400, "pix", dp({ forma: "pix" }), "entregue", "2026-11-13", "recebido", "a_prazo", 150, 400, "pix + fatia a prazo quitada"],
  ["205", 400, "pix", dp({ forma: "pix" }), "entregue", "2026-11-13", null, "a_prazo", 150, 250, "pix + fatia a prazo sem conta"],
  ["206", 400, "a_prazo", dp({ forma: "a_prazo" }), "entregue", "2026-11-14", "pendente", "pix", 100, 100, "1ª a prazo + pix pendente"],
  ["207", 400, "a_receber", dp({ forma: "a_receber" }), "entregue", "2026-11-14", "recebido", "dinheiro", 100, 400, "1ª a receber quitada"],
  ["208", 400, "dinheiro", dp({ forma: "dinheiro", entrada: 100, forma_pagamento_entrada: "pix" }), "entregue", "2026-11-15", "pendente", "a_prazo", 200, 200, "entrada + saldo dinheiro/a prazo pendente"],
  ["209", 400, "debito", dp({ forma: "debito", entrada: 100, forma_pagamento_entrada: "pix" }), "entregue", "2026-11-15", "recebido", "dinheiro", 120, 400, "entrada + saldo débito/dinheiro quitado"],
  ["210", 400, "debito", dp({ forma: "debito", entrada: 100 }), "entregue", "2026-11-15", "pendente", "dinheiro", 120, 100, "entrada + 2 formas pagas, conta pendente (regra antiga)"],
  ["211", 400, "dinheiro", dp({ forma: "dinheiro" }), "cancelado", "2026-11-16", null, "pix", 100, null, "OS cancelada não entra"],
  ["212", 400, "pix", dp({ forma: "pix", entrada: 100, saldo_cancelado: true }), "entregue", "2026-11-16", "pendente", "a_prazo", 100, 100, "saldo cancelado: só a entrada"],
  ["213", 400, "pix", dp({ forma: "pix", entrada: 100 }), "entregue", "2026-11-16", "pendente", "a_prazo", 999, 100, "2ª maior que o saldo (incoerente): limitada ao saldo"],
  ["214", 400, "pix", dp({ forma: "pix" }), "finalizado", "2026-11-17", "pendente", "a_receber", 50, 350, "finalizado + a receber pendente"],
  ["215", 400, "credito_parcelado", dp({ forma: "credito_parcelado", parcelas: 3 }), "garantia", "2026-11-17", "recebido", "pix", 50, 400, "garantia, parcelado+pix"],
];

async function popular(db, { duplas }) {
  for (const [n, total, forma, avarias, status, dataCaixa, emp, conta, apagada] of OS_SIMPLES) {
    await db.query(
      `INSERT INTO public.ordens_servico (user_id, empresa_id, numero_os, total, forma_pagamento, avarias, status, data_caixa, deleted_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [U, emp, n, total, forma, avarias, status, dataCaixa, apagada ? "2026-11-20" : null],
    );
    if (conta) {
      await db.query(`INSERT INTO public.contas (user_id, os_numero, tipo, status, valor) VALUES ($1,$2,'receber',$3,$4)`, [U, n, conta, total]);
    }
  }
  // OS de outro dono (não pode aparecer)
  await db.query(`INSERT INTO public.ordens_servico (user_id, numero_os, total, forma_pagamento, avarias, status, data_caixa)
                  VALUES ($1,'101',777,'dinheiro',$2,'entregue','2026-11-03')`, [OUTRO, dp({ forma: "dinheiro" })]);
  // Demais blocos do Extrato (só para provar que nada mais mudou)
  await db.exec(`
    INSERT INTO public.vendas (user_id, data, total, forma_pagamento, segunda_forma_pagamento, valor_segunda_forma, observacoes, recebido)
      VALUES ('${U}', '2026-11-03 15:00-03', 200, 'dinheiro', 'pix', 50, null, true),
             ('${U}', '2026-11-03 15:00-03', 50, 'pix', null, null, 'pagamento_duplo_secundario', true),
             ('${U}', '2026-11-04 10:00-03', 300, 'credito', 'a_receber', 100, null, true);
    INSERT INTO public.vendas_avulsas (user_id, created_at, valor, descricao) VALUES ('${U}', '2026-11-05 10:00-03', 40, 'Capinha');
    INSERT INTO public.servicos_avulsos (user_id, created_at, preco, nome, status) VALUES ('${U}', '2026-11-05 11:00-03', 60, 'Limpeza', 'entregue');
    INSERT INTO public.contas (user_id, tipo, status, data_pagamento, valor, nome) VALUES
      ('${U}', 'receber', 'recebido', '2026-11-06', 90, 'Manual'),
      ('${U}', 'pagar', 'pago', '2026-11-06', 35, 'Luz');
    INSERT INTO public.caixas (id, proprietario_id, user_id) VALUES ('cccccccc-0000-0000-0000-000000000001', '${U}', '${U}');
    INSERT INTO public.caixa_movimentacoes (caixa_id, tipo, valor, motivo, created_at) VALUES
      ('cccccccc-0000-0000-0000-000000000001', 'sangria', 20, 'troco', '2026-11-07 09:00-03');
    INSERT INTO public.extrato_lancamentos_manuais (user_id, data, tipo, categoria, valor, motivo, conta_no_saldo)
      VALUES ('${U}', '2026-11-08', 'entrada', 'balanco', 15, 'ajuste', false);
  `);
  if (duplas) await popularDuplas(db);
}

async function popularDuplas(db) {
  for (const [n, total, forma, avarias, status, dataCaixa, conta, segunda, valor] of OS_DUPLAS) {
    await db.query(
      `INSERT INTO public.ordens_servico (user_id, numero_os, total, forma_pagamento, avarias, status, data_caixa, segunda_forma_pagamento, valor_segunda_forma)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [U, n, total, forma, avarias, status, dataCaixa, segunda, valor],
    );
    if (conta) {
      await db.query(`INSERT INTO public.contas (user_id, os_numero, tipo, status, valor) VALUES ($1,$2,'receber',$3,$4)`, [U, n, conta, total]);
    }
  }
}

const CHAMADAS = [
  [U, null, false, null, null],
  [U, MATRIZ, false, null, null],
  [U, FILIAL, true, null, null],
  [U, null, false, "2026-11-04", "2026-11-08"],
  [U, null, false, "2026-11-12", "2026-11-17"],
];

async function extrato(db, args) {
  const r = await db.query(
    `SELECT data::text, tipo, origem, valor::text, descricao, referencia_id::text, conta_no_saldo
       FROM public.fn_extrato_eventos_raw($1::uuid, $2::uuid, $3::boolean, $4::date, $5::date)
      ORDER BY origem, descricao, data, valor, referencia_id`,
    args,
  );
  return r.rows;
}
async function fotos(db) {
  const out = [];
  for (const a of CHAMADAS) out.push(await extrato(db, a));
  return out;
}
async function valoresOS(db) {
  const r = await db.query(
    `SELECT descricao, valor::numeric AS valor FROM public.fn_extrato_eventos_raw($1::uuid, NULL, false) WHERE origem = 'ordem_servico'`,
    [U],
  );
  const m = new Map();
  for (const l of r.rows) {
    const n = l.descricao.replace("OS ", "");
    m.set(n, [...(m.get(n) ?? []), Number(l.valor)]);
  }
  return m;
}
const umaLinha = async (db, sql) => (await db.query(sql)).rows[0];

// ---------------------------------------------------------------------------
console.log("A) OS sem 2ª forma: Extrato antes x depois");
const db = new PGlite();
await db.exec(BASE);
await db.exec(FN_ANTES);
await popular(db, { duplas: false });

const diag = await umaLinha(db, DIAG);
caso("diagnóstico antes: todos os ok_* true", () => {
  for (const [k, v] of Object.entries(diag)) if (k.startsWith("ok_")) assert.equal(v, true, k);
  assert.equal(diag.info_fn_ja_tem_pagamento_duplo, false);
});
caso("diagnóstico: contagens por forma batem com os dados (19 OS sem apagada)", () => {
  assert.equal(Number(diag.os_total), OS_SIMPLES.filter((o) => !o[8]).length + 1);
  assert.equal(Number(diag.os_dinheiro), 7);
  assert.equal(Number(diag.os_a_prazo), 4);
  assert.equal(Number(diag.os_credito_parcelado), 1);
});

const antes = await fotos(db);
await db.exec(APLICAR);
caso("2-aplicar.sql é idêntico à migration", () => assert.equal(APLICAR, MIGRATION));
const depois = await fotos(db);
CHAMADAS.forEach((c, i) =>
  caso(`chamada ${i + 1} (${c.slice(1).map(String).join(", ")}): ${antes[i].length} linhas idênticas`, () => {
    assert.ok(antes[i].length > 0 || i === 4);
    assert.deepEqual(depois[i], antes[i]);
  }),
);
await db.exec(APLICAR); // reexecutável
const depois2 = await fotos(db);
caso("migration reexecutável: reaplicada, Extrato continua idêntico", () => assert.deepEqual(depois2, antes));

const verif = await umaLinha(db, VERIF);
caso("verificação: todos os ok_* true", () => {
  for (const [k, v] of Object.entries(verif)) assert.equal(v, true, k);
});

// ---------------------------------------------------------------------------
console.log("B) OS com 2 formas");
await popularDuplas(db);
const depoisComDuplas = await fotos(db);
const soSimples = (linhas) => linhas.filter((l) => !/^OS 2\d\d$/.test(l.descricao));
caso("as OS de uma forma continuam idênticas com OS de 2 formas no banco", () => {
  depoisComDuplas.forEach((f, i) => assert.deepEqual(soSimples(f), antes[i]));
});

function conferirDuplas(mapa) {
  for (const [n, total, , , , , , , , esperado, desc] of OS_DUPLAS) {
    const linhas = mapa.get(n) ?? [];
    if (esperado === null) {
      assert.equal(linhas.length, 0, `OS ${n} (${desc}) não devia aparecer`);
      continue;
    }
    assert.equal(linhas.length, 1, `OS ${n} (${desc}): ${linhas.length} linhas (dupla contagem?)`);
    assert.equal(linhas[0], esperado, `OS ${n} (${desc}): ${linhas[0]} ≠ ${esperado}`);
    assert.ok(linhas[0] <= total, `OS ${n} acima do total`);
  }
}
const mapaDepois = await valoresOS(db);
for (const [n, total, , , , , , , , esperado, desc] of OS_DUPLAS) {
  caso(`OS ${n} ${desc}: ${esperado === null ? "fora do Extrato" : esperado}`, () => {
    const linhas = mapaDepois.get(n) ?? [];
    if (esperado === null) return assert.equal(linhas.length, 0);
    assert.deepEqual(linhas, [esperado]);
    assert.ok(esperado <= total);
  });
}
caso("todas as OS de 2 formas juntas (soma e contagem)", () => conferirDuplas(mapaDepois));

// Paridade SQL x TS (getValorFaturavelOS) para TODAS as OS entregues/finalizadas/garantia do usuário
const linhasOS = (
  await db.query(`SELECT o.numero_os, o.total::float8 AS total, o.forma_pagamento::text AS forma_pagamento, o.avarias,
                         o.segunda_forma_pagamento::text AS segunda_forma_pagamento, o.valor_segunda_forma::float8 AS valor_segunda_forma,
                         c.status::text AS conta
                    FROM public.ordens_servico o
                    LEFT JOIN public.contas c ON c.os_numero = o.numero_os AND c.user_id = o.user_id AND c.tipo = 'receber'
                   WHERE o.user_id = $1 AND o.deleted_at IS NULL AND o.data_caixa IS NOT NULL
                     AND o.status IN ('entregue','finalizado','garantia')`, [U])
).rows;
caso(`paridade SQL x getValorFaturavelOS em ${linhasOS.length} OS (1 e 2 formas)`, () => {
  for (const o of linhasOS) {
    const ts = getValorFaturavelOS(o, o.conta);
    const sql = (mapaDepois.get(o.numero_os) ?? [0])[0];
    assert.equal(Math.round(ts * 100) / 100, sql, `OS ${o.numero_os}: TS ${ts} x SQL ${sql}`);
  }
});

// ---------------------------------------------------------------------------
console.log("C) Constraints");
async function deveFalhar(sql, padrao) {
  try {
    await db.exec(sql);
  } catch (e) {
    if (padrao.test(e.message)) return;
    throw new Error(`falhou com outro erro: ${e.message}`);
  }
  throw new Error("aceitou");
}
const ins = (cols) =>
  `INSERT INTO public.ordens_servico (user_id, numero_os, total, forma_pagamento, status, segunda_forma_pagamento, valor_segunda_forma) VALUES ('${U}', '900', 100, ${cols})`;
const constraintsCasos = [
  ["só a forma, sem valor", ins("'dinheiro', 'entregue', 'pix', NULL"), /segunda_forma_par_chk/],
  ["só o valor, sem forma", ins("'dinheiro', 'entregue', NULL, 10"), /segunda_forma_par_chk/],
  ["valor zero", ins("'dinheiro', 'entregue', 'pix', 0"), /positivo_chk/],
  ["valor negativo", ins("'dinheiro', 'entregue', 'pix', -5"), /positivo_chk/],
  ["formas iguais", ins("'pix', 'entregue', 'pix', 10"), /diferente_chk/],
  ["1ª forma nula com 2ª", ins("NULL, 'entregue', 'pix', 10"), /diferente_chk/],
  ["a_prazo + a_receber", ins("'a_prazo', 'entregue', 'a_receber', 10"), /diferente_chk/],
  ["forma fora do enum", ins("'dinheiro', 'entregue', 'cheque', 10"), /invalid input value for enum/],
];
for (const [nome, sql, padrao] of constraintsCasos) {
  checagens++;
  try {
    await deveFalhar(sql, padrao);
    console.log(`  ok   recusa: ${nome}`);
  } catch (e) {
    falhas++;
    console.log(`  FALHA recusa: ${nome} — ${e.message}`);
  }
}
checagens++;
try {
  await db.exec(ins("'dinheiro', 'entregue', 'pix', 10") + "; DELETE FROM public.ordens_servico WHERE numero_os = '900';");
  await db.exec(ins("'dinheiro', 'entregue', NULL, NULL") + "; DELETE FROM public.ordens_servico WHERE numero_os = '900';");
  console.log("  ok   aceita: dinheiro+pix 10 e OS sem 2ª forma");
} catch (e) {
  falhas++;
  console.log(`  FALHA aceita válidas — ${e.message}`);
}

// ---------------------------------------------------------------------------
console.log("D) Mutantes (cada um TEM que fazer o teste B falhar)");
const MUTANTES = [
  ["sem o rateio (função antiga com as colunas)", FN_ANTES],
  [
    "soma a linha inteira e a 2ª de novo",
    FN_DEPOIS.replace(
      "WHEN c.status IS NOT NULL AND c.status::text <> 'pendente' THEN os.total",
      "WHEN c.status IS NOT NULL AND c.status::text <> 'pendente' THEN os.total + os.valor_segunda_forma",
    ).replace("ELSE os.total - (", "ELSE os.total + os.valor_segunda_forma - ("),
  ],
  [
    "tira sempre o valor da 2ª (ignora qual fatia é a prazo)",
    FN_DEPOIS.replace(
      "THEN LEAST(os.valor_segunda_forma, r.saldo)\n                          ELSE r.saldo - LEAST(os.valor_segunda_forma, r.saldo) END",
      "THEN LEAST(os.valor_segunda_forma, r.saldo)\n                          ELSE LEAST(os.valor_segunda_forma, r.saldo) END",
    ),
  ],
  ["sem limitar a 2ª ao saldo", FN_DEPOIS.replaceAll("LEAST(os.valor_segunda_forma, r.saldo)", "os.valor_segunda_forma")],
  ["ignora a entrada no saldo", FN_DEPOIS.replace("COALESCE((os.avarias -> 'dados_pagamento' ->> 'entrada')::numeric, 0), 0), GREATEST(os.total, 0))) AS saldo", "0, 0), GREATEST(os.total, 0))) AS saldo")],
];
for (const [nome, texto] of MUTANTES) {
  checagens++;
  if (texto === FN_DEPOIS) {
    falhas++;
    console.log(`  FALHA mutante "${nome}" não alterou a função (substituição não casou)`);
    continue;
  }
  await db.exec(texto);
  let pegou = false;
  try {
    conferirDuplas(await valoresOS(db));
  } catch {
    pegou = true;
  }
  if (pegou) console.log(`  ok   mutante pego: ${nome}`);
  else {
    falhas++;
    console.log(`  FALHA mutante sobreviveu: ${nome}`);
  }
}
await db.exec(FN_DEPOIS);
const mapaDeVolta = await valoresOS(db);
caso("de volta à função da migration, B passa de novo", () => conferirDuplas(mapaDeVolta));

// ---------------------------------------------------------------------------
console.log("E) Rollback");
const extratoAntesRollback = await fotos(db);
let travou = null;
try {
  await db.exec(ROLLBACK);
} catch (e) {
  travou = e.message;
  await db.exec("ROLLBACK");
}
caso("rollback PARA com aviso quando há OS com 2ª forma", () => assert.match(travou ?? "", /Rollback PARADO: 15 OS/));
const verif2 = await umaLinha(db, VERIF.replace(/,\s*-- Fase 1[\s\S]*?ok_fase1_nenhuma_os_com_segunda_forma/, ""));
caso("verificação (sem o item da Fase 1) continua toda true após rollback travado", () => {
  for (const [k, v] of Object.entries(verif2)) assert.equal(v, true, k);
});
const extratoPosTrava = await fotos(db);
caso("…e o Extrato ficou igual depois da tentativa travada", () => assert.deepEqual(extratoPosTrava, extratoAntesRollback));

await db.exec(`DELETE FROM public.contas WHERE os_numero LIKE '2__'; DELETE FROM public.ordens_servico WHERE numero_os LIKE '2__';`);
await db.exec(ROLLBACK);
const posRollback = await umaLinha(
  db,
  `SELECT md5(p.prosrc) AS corpo,
          (SELECT count(*) FROM information_schema.columns WHERE table_name = 'ordens_servico'
             AND column_name IN ('segunda_forma_pagamento','valor_segunda_forma')) AS colunas,
          (SELECT count(*) FROM pg_constraint WHERE conname LIKE 'ordens_servico_%segunda_forma%') AS constraints,
          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon
     FROM pg_proc p WHERE p.proname = 'fn_extrato_eventos_raw'`,
);
caso("rollback com colunas vazias: função antiga, sem colunas/constraints, anon sem EXECUTE", () => {
  assert.equal(posRollback.corpo, "0d97bae1a77e12b509a53a2452ab4597");
  assert.equal(Number(posRollback.colunas), 0);
  assert.equal(Number(posRollback.constraints), 0);
  assert.equal(posRollback.anon, false);
});
const extratoPosRollback = await fotos(db);
caso("Extrato após rollback idêntico ao original", () => assert.deepEqual(extratoPosRollback, antes));
const diag2 = await umaLinha(db, DIAG);
caso("diagnóstico volta a dar todos os ok_* true após rollback", () => {
  for (const [k, v] of Object.entries(diag2)) if (k.startsWith("ok_")) assert.equal(v, true, k);
});
let erroReexec = null;
try { await db.exec(ROLLBACK); } catch (e) { erroReexec = e.message; await db.exec("ROLLBACK"); }
caso("rollback reexecutável (sem colunas)", () => assert.equal(erroReexec, null));

console.log(`\n${checagens - falhas}/${checagens} checagens ok${falhas ? ` — ${falhas} FALHA(S)` : ""}`);
process.exit(falhas ? 1 : 0);
