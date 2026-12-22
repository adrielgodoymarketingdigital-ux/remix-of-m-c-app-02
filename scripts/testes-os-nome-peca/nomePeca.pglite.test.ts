// "Nome da peça" na função os_separar_peca_servico (migration 20261222130000),
// num Postgres 17 local (PGlite). Não toca em produção.
// Os 12 testes antigos (scripts/testes-os-separar-peca/separarPeca.pglite.test.ts)
// também aplicam esta migration: provam que nada do que já valia mudou.
//
// Rodar (PGlite fora do projeto; 0.3.16):
//   npm i --prefix <pasta> @electric-sql/pglite@0.3.16
//   PGLITE_DIR=<pasta> node --test scripts/testes-os-nome-peca/nomePeca.pglite.test.ts
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { codigoErroSeparar } from "../../src/lib/ordemServico/separarPecaOS.ts";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ANTES = readFileSync(join(raiz, "supabase/migrations/20261222120000_os_separar_peca_servico.sql"), "utf8");
const NOVA = readFileSync(join(raiz, "supabase/migrations/20261222130000_os_separar_peca_nome.sql"), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const DONO = "11111111-1111-1111-1111-111111111111";

const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
CREATE TABLE public.ordens_servico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, numero_os text,
  status text DEFAULT 'em_andamento', total numeric, avarias jsonb, deleted_at timestamptz
);
ALTER TABLE public.ordens_servico ENABLE ROW LEVEL SECURITY;
CREATE POLICY os_sel ON public.ordens_servico FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY os_upd ON public.ordens_servico FOR UPDATE TO authenticated USING (auth.uid() = user_id);
GRANT SELECT, UPDATE ON public.ordens_servico TO authenticated;
CREATE TABLE public.notas_fiscais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, tipo text NOT NULL,
  origem text NOT NULL, origem_id uuid NOT NULL, status text NOT NULL DEFAULT 'processando'
);
ALTER TABLE public.notas_fiscais ENABLE ROW LEVEL SECURITY;
CREATE POLICY nf_sel ON public.notas_fiscais FOR SELECT TO authenticated USING (auth.uid() = user_id);
GRANT SELECT ON public.notas_fiscais TO authenticated;
`;

type Linha = Record<string, unknown>;
type Avarias = { servicos_realizados: Linha[]; produtos_utilizados?: Linha[]; dados_pagamento?: Linha };
interface Banco {
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
let db: Banco;

async function criarOS(avarias: Avarias, total = 0): Promise<string> {
  const r = await db.query(
    `INSERT INTO public.ordens_servico (user_id, numero_os, total, avarias) VALUES ($1, '100', $2, $3) RETURNING id`,
    [DONO, total, JSON.stringify(avarias)],
  );
  return String(r.rows[0].id);
}
async function lerOS(id: string): Promise<{ avarias: Avarias; total: string }> {
  const r = await db.query(`SELECT avarias, total FROM public.ordens_servico WHERE id = $1`, [id]);
  return r.rows[0] as { avarias: Avarias; total: string };
}
async function separar(id: string, separacoes: unknown): Promise<{ separadas: number; ja_separadas: number }> {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claims', '{"sub":"${DONO}"}', false);`);
  try {
    const r = await db.query(`SELECT public.os_separar_peca_servico($1, $2::jsonb) AS r`, [id, JSON.stringify(separacoes)]);
    return r.rows[0].r as { separadas: number; ja_separadas: number };
  } finally {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`);
  }
}
async function erroDe(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return String((e as Error).message);
  }
  assert.fail("devia ter falhado");
}

// Bateria embutida: preço 250, custo 90. Sem peca_nome (o caso que confundia).
const linhaBateria = (extra: Linha = {}): Linha => ({
  id: "srv-bat", nome: "Troca de Bateria iPhone 13 1 Linha", preco: 250, custo: 90, lucro: 160, peca_valor: 90, ...extra,
});
const pedido = (extra: Linha = {}) => [{ indice: 0, chave: "0", preco: 250, custo: 90, venda: 150, ...extra }];
const pecaDe = async (id: string) => (await lerOS(id)).avarias.produtos_utilizados!.find((p) => p.separado_da_linha)!;

before(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(ANTES);
  await db.exec(NOVA);
});

test("migration idempotente: aplicar de novo não falha e a função continua a mesma", async () => {
  const def = async () =>
    (await db.query(`SELECT pg_get_functiondef('public.os_separar_peca_servico(uuid, jsonb)'::regprocedure) AS d`)).rows[0].d;
  const uma = await def();
  await db.exec(NOVA);
  assert.equal(await def(), uma);
  // Assinatura não mudou e continua SECURITY INVOKER, só uma versão da função.
  const r = await db.query(`SELECT count(*)::int AS n, bool_or(prosecdef) AS definer FROM pg_proc WHERE proname = 'os_separar_peca_servico'`);
  assert.deepEqual(r.rows[0], { n: 1, definer: false });
});

test("nome informado vira o nome da peça (aparado); valores iguais a sem nome", async () => {
  const comNome = await criarOS({ servicos_realizados: [linhaBateria()] }, 250);
  const semNome = await criarOS({ servicos_realizados: [linhaBateria()] }, 250);
  await separar(comNome, pedido({ nome: "  Bateria iPhone 13  " }));
  await separar(semNome, pedido());
  const a = await lerOS(comNome);
  const b = await lerOS(semNome);
  const pa = a.avarias.produtos_utilizados![0];
  const pb = b.avarias.produtos_utilizados![0];
  assert.equal(pa.nome, "Bateria iPhone 13");
  // Tudo igual menos nome e id: total, custo, lucro, linha do serviço.
  const sem = ({ id: _i, nome: _n, ...resto }: Linha) => resto;
  assert.deepEqual(sem(pa), sem(pb));
  assert.deepEqual(a.avarias.servicos_realizados, b.avarias.servicos_realizados);
  assert.equal(Number(a.total), 250);
});

test("vazio, só espaços, null ou ausente: nome padrão de antes", async () => {
  for (const extra of [{}, { nome: "" }, { nome: "   " }, { nome: null }, { nome: "\n\t" }]) {
    const id = await criarOS({ servicos_realizados: [linhaBateria()] });
    await separar(id, pedido(extra));
    assert.equal((await pecaDe(id)).nome, "Peça - Troca de Bateria iPhone 13 1 Linha", JSON.stringify(extra));
  }
  // Com peca_nome na linha, o padrão continua sendo ele.
  const id = await criarOS({ servicos_realizados: [linhaBateria({ peca_id: "p1", peca_nome: "Bateria Original" })] });
  await separar(id, pedido({ nome: " " }));
  assert.equal((await pecaDe(id)).nome, "Bateria Original");
  // E o nome digitado vence o peca_nome.
  const id2 = await criarOS({ servicos_realizados: [linhaBateria({ peca_id: "p1", peca_nome: "Bateria Original" })] });
  await separar(id2, pedido({ nome: "Bateria iPhone 13" }));
  assert.equal((await pecaDe(id2)).nome, "Bateria iPhone 13");
});

test("quebra de linha/tab vira espaço", async () => {
  const id = await criarOS({ servicos_realizados: [linhaBateria()] });
  await separar(id, pedido({ nome: "Bateria\r\niPhone\t13\n" }));
  assert.equal((await pecaDe(id)).nome, "Bateria iPhone 13");
});

test("80 caracteres passa; 81 dá os_separar:nome_invalido e nada muda", async () => {
  const n80 = "B".repeat(80);
  const id = await criarOS({ servicos_realizados: [linhaBateria()] });
  await separar(id, pedido({ nome: n80 }));
  assert.equal((await pecaDe(id)).nome, n80);

  const av: Avarias = { servicos_realizados: [linhaBateria()] };
  const id2 = await criarOS(av);
  const msg = await erroDe(separar(id2, pedido({ nome: "B".repeat(81) })));
  assert.match(msg, /os_separar:nome_invalido/);
  assert.equal(codigoErroSeparar(msg), "nome_invalido", "o front reconhece o código");
  assert.deepEqual((await lerOS(id2)).avarias, av);
  // Espaços nas pontas não contam: 80 + espaços passa.
  await separar(id2, pedido({ nome: `  ${n80}  ` }));
  assert.equal((await pecaDe(id2)).nome, n80);
});

test("conta caracteres, não bytes: 80 letras acentuadas/emoji passam", async () => {
  const nome = "ç".repeat(79) + "🔋";
  const id = await criarOS({ servicos_realizados: [linhaBateria()] });
  await separar(id, pedido({ nome }));
  assert.equal((await pecaDe(id)).nome, nome);
});

test("nome que não é texto (número, objeto, lista, booleano) é recusado", async () => {
  const av: Avarias = { servicos_realizados: [linhaBateria()] };
  const id = await criarOS(av);
  for (const nome of [123, { a: 1 }, ["x"], true]) {
    assert.match(await erroDe(separar(id, pedido({ nome }))), /os_separar:nome_invalido/, JSON.stringify(nome));
  }
  assert.deepEqual((await lerOS(id)).avarias, av);
});

test("atômica: 2ª linha com nome inválido não deixa a 1ª aplicada", async () => {
  const av: Avarias = {
    servicos_realizados: [linhaBateria(), linhaBateria({ id: "srv-2", nome: "Troca de tela", preco: 300, custo: 120, peca_valor: 120 })],
  };
  const id = await criarOS(av);
  const msg = await erroDe(separar(id, [
    { indice: 0, chave: "0", preco: 250, custo: 90, venda: 150, nome: "Bateria" },
    { indice: 1, chave: "1", preco: 300, custo: 120, venda: 100, nome: "x".repeat(81) },
  ]));
  assert.match(msg, /nome_invalido/);
  assert.deepEqual((await lerOS(id)).avarias, av);
});

test("idempotente com nome: 2ª chamada pula, não duplica nem renomeia", async () => {
  const id = await criarOS({ servicos_realizados: [linhaBateria({ linha_id: "L-1" })] });
  const p1 = [{ indice: 0, chave: "L-1", preco: 250, custo: 90, venda: 150, nome: "Bateria iPhone 13" }];
  assert.deepEqual(await separar(id, p1), { separadas: 1, ja_separadas: 0 });
  const uma = await lerOS(id);
  const p2 = [{ ...p1[0], nome: "Outro nome" }];
  assert.deepEqual(await separar(id, p2), { separadas: 0, ja_separadas: 1 });
  const duas = await lerOS(id);
  assert.deepEqual(duas.avarias, uma.avarias);
  assert.equal(duas.avarias.produtos_utilizados!.length, 1);
  assert.equal(duas.avarias.produtos_utilizados![0].nome, "Bateria iPhone 13");
});

test("dados_pagamento e outras chaves de avarias ficam intactas", async () => {
  const av: Avarias = { servicos_realizados: [linhaBateria()], dados_pagamento: { forma: "pix", valor: 250 } };
  const id = await criarOS(av, 250);
  await separar(id, pedido({ nome: "Bateria" }));
  const d = await lerOS(id);
  assert.deepEqual(d.avarias.dados_pagamento, av.dados_pagamento);
  assert.equal(Number(d.total), 250);
});

test("rollback (reaplicar 20261222120000): volta a ignorar o nome, sem erro", async () => {
  await db.exec(ANTES);
  const id = await criarOS({ servicos_realizados: [linhaBateria()] });
  await separar(id, pedido({ nome: "Bateria iPhone 13" }));
  assert.equal((await pecaDe(id)).nome, "Peça - Troca de Bateria iPhone 13 1 Linha");
  await db.exec(NOVA); // deixa a versão nova para qualquer teste depois deste
});
