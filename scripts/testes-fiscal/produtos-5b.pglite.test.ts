// Fase 5b (fiscal): os_separar_peca_servico com peca_origem_id e a RPC
// os_item_avulso_dados_fiscais, num Postgres 17 local (PGlite). Não toca em
// produção: réplica mínima de auth.uid(), papéis, ordens_servico, notas_fiscais,
// pecas, empresas e fiscal_perfis_tributarios com RLS.
//
// Rodar (o PGlite não é dependência do projeto; 0.3.4 quebra em RAISE, 0.3.16 não):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node --test scripts/testes-fiscal/produtos-5b.pglite.test.ts
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const mig = (n: string) => readFileSync(join(raiz, "supabase/migrations", n), "utf8");
const SEPARAR_1 = mig("20261222120000_os_separar_peca_servico.sql");
const SEPARAR_NOME = mig("20261222130000_os_separar_peca_nome.sql");
const FASE_5B = mig("20261227120000_fiscal_produtos_5b.sql");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const DONO = "11111111-1111-1111-1111-111111111111";
const OUTRO = "22222222-2222-2222-2222-222222222222";
const FUNCIONARIO = "33333333-3333-3333-3333-333333333333";
const EMP_MATRIZ = "aaaaaaaa-0000-0000-0000-000000000001";
const EMP_FILIAL = "aaaaaaaa-0000-0000-0000-000000000002";
const PECA_MATRIZ = "bbbbbbbb-0000-0000-0000-000000000001";
const PECA_SEM_EMPRESA = "bbbbbbbb-0000-0000-0000-000000000002";
const PECA_FILIAL = "bbbbbbbb-0000-0000-0000-000000000003";
const PECA_APAGADA = "bbbbbbbb-0000-0000-0000-000000000004";
const PECA_OUTRO = "bbbbbbbb-0000-0000-0000-000000000005";
const PERFIL_OK = "cccccccc-0000-0000-0000-000000000001";
const PERFIL_SEM_VALIDACAO = "cccccccc-0000-0000-0000-000000000002";
const PERFIL_INATIVO = "cccccccc-0000-0000-0000-000000000003";
const PERFIL_SERVICO = "cccccccc-0000-0000-0000-000000000004";

const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Funcionário da loja: a RLS deixa ver e editar a OS do dono (como is_funcionario_of).
CREATE TABLE public.loja_funcionarios (dono uuid, funcionario uuid);
INSERT INTO public.loja_funcionarios VALUES ('${DONO}', '${FUNCIONARIO}');
GRANT SELECT ON public.loja_funcionarios TO authenticated;

CREATE TABLE public.empresas (id uuid PRIMARY KEY, proprietario_id uuid, tipo text NOT NULL);
ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;
CREATE POLICY emp_sel ON public.empresas FOR SELECT TO authenticated USING (auth.uid() = proprietario_id);
GRANT SELECT ON public.empresas TO authenticated;
INSERT INTO public.empresas VALUES ('${EMP_MATRIZ}', '${DONO}', 'matriz'), ('${EMP_FILIAL}', '${DONO}', 'filial');

CREATE TABLE public.ordens_servico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  empresa_id uuid,
  numero_os text,
  total numeric,
  avarias jsonb,
  deleted_at timestamptz
);
ALTER TABLE public.ordens_servico ENABLE ROW LEVEL SECURITY;
CREATE POLICY os_sel ON public.ordens_servico FOR SELECT TO authenticated USING (
  auth.uid() = user_id OR EXISTS (SELECT 1 FROM public.loja_funcionarios f WHERE f.dono = user_id AND f.funcionario = auth.uid()));
CREATE POLICY os_upd ON public.ordens_servico FOR UPDATE TO authenticated USING (
  auth.uid() = user_id OR EXISTS (SELECT 1 FROM public.loja_funcionarios f WHERE f.dono = user_id AND f.funcionario = auth.uid()));
GRANT SELECT, UPDATE ON public.ordens_servico TO authenticated;

CREATE TABLE public.notas_fiscais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  tipo text NOT NULL,
  origem text NOT NULL,
  origem_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'processando'
);
ALTER TABLE public.notas_fiscais ENABLE ROW LEVEL SECURITY;
CREATE POLICY nf_sel ON public.notas_fiscais FOR SELECT TO authenticated USING (auth.uid() = user_id);
GRANT SELECT ON public.notas_fiscais TO authenticated;

CREATE TABLE public.pecas (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  empresa_id uuid,
  nome text,
  deleted_at timestamptz
);
ALTER TABLE public.pecas ENABLE ROW LEVEL SECURITY;
CREATE POLICY pc_sel ON public.pecas FOR SELECT TO authenticated USING (
  auth.uid() = user_id OR EXISTS (SELECT 1 FROM public.loja_funcionarios f WHERE f.dono = user_id AND f.funcionario = auth.uid()));
GRANT SELECT ON public.pecas TO authenticated;
INSERT INTO public.pecas (id, user_id, empresa_id, nome, deleted_at) VALUES
  ('${PECA_MATRIZ}', '${DONO}', '${EMP_MATRIZ}', 'Tela matriz', NULL),
  ('${PECA_SEM_EMPRESA}', '${DONO}', NULL, 'Tela antiga', NULL),
  ('${PECA_FILIAL}', '${DONO}', '${EMP_FILIAL}', 'Tela filial', NULL),
  ('${PECA_APAGADA}', '${DONO}', NULL, 'Tela apagada', now()),
  ('${PECA_OUTRO}', '${OUTRO}', NULL, 'Tela de outra loja', NULL);

CREATE TABLE public.fiscal_perfis_tributarios (
  id uuid PRIMARY KEY,
  tipo_item text NOT NULL,
  validado_em date,
  ativo boolean NOT NULL DEFAULT true
);
ALTER TABLE public.fiscal_perfis_tributarios ENABLE ROW LEVEL SECURITY;
CREATE POLICY pf_sel ON public.fiscal_perfis_tributarios FOR SELECT TO authenticated USING (ativo);
GRANT SELECT ON public.fiscal_perfis_tributarios TO authenticated;
INSERT INTO public.fiscal_perfis_tributarios VALUES
  ('${PERFIL_OK}', 'produto', '2026-12-01', true),
  ('${PERFIL_SEM_VALIDACAO}', 'produto', NULL, true),
  ('${PERFIL_INATIVO}', 'produto', '2026-12-01', false),
  ('${PERFIL_SERVICO}', 'servico', '2026-12-01', true);

-- os_separar_num vem de 20261222120000 (aplicada abaixo).
`;

type Linha = Record<string, unknown>;
type Avarias = { servicos_realizados?: Linha[]; produtos_utilizados?: Linha[]; dados_pagamento?: Linha; outra?: unknown };

interface Banco {
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
let db: Banco;

async function comoUsuario<T>(uid: string, fn: () => Promise<T>, papel = "authenticated"): Promise<T> {
  await db.exec(`SET ROLE ${papel}; SELECT set_config('request.jwt.claims', '{"sub":"${uid}"}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`);
  }
}

async function criarOS(avarias: Avarias, opts: { user?: string; empresa?: string | null; deleted?: boolean } = {}): Promise<string> {
  const r = await db.query(
    `INSERT INTO public.ordens_servico (user_id, empresa_id, numero_os, total, avarias, deleted_at)
     VALUES ($1, $2, '472', 300, $3, ${opts.deleted ? "now()" : "NULL"}) RETURNING id`,
    [opts.user ?? DONO, opts.empresa ?? null, JSON.stringify(avarias)],
  );
  return String(r.rows[0].id);
}

const lerAvarias = async (id: string): Promise<Avarias> =>
  (await db.query(`SELECT avarias FROM public.ordens_servico WHERE id = $1`, [id])).rows[0].avarias as Avarias;

const separar = (id: string, separacoes: unknown, uid = DONO) =>
  comoUsuario(uid, async () =>
    (await db.query(`SELECT public.os_separar_peca_servico($1, $2::jsonb) AS r`, [id, JSON.stringify(separacoes)])).rows[0].r);

const gravar = (id: string, itemId: string, dados: unknown, uid = DONO, papel = "authenticated") =>
  comoUsuario(uid, async () =>
    (await db.query(`SELECT public.os_item_avulso_dados_fiscais($1, $2, $3::jsonb) AS r`, [id, itemId, JSON.stringify(dados)])).rows[0].r, papel);

async function erroDe(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return String((e as Error).message);
  }
  assert.fail("devia ter falhado");
}

const linhaTela = (extra: Linha = {}): Linha => ({
  id: "srv-tela", nome: "Troca de tela", preco: 300, custo: 120, lucro: 180,
  peca_id: PECA_MATRIZ, peca_nome: "Tela iPhone 11", peca_valor: 120, ...extra,
});
const pedidoTela = [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 180 }];

// Item avulso como a OS-000472 (separada antes da 5b: sem peca_origem_id).
const itemAntigo = (extra: Linha = {}): Linha => ({
  id: "avulso-antigo-1", nome: "Tela iPhone 11", tipo: "peca", quantidade: 1, preco_unitario: 180,
  custo_unitario: 120, preco_total: 180, avulso: true, separado_da_linha: "0", ...extra,
});
const produtoEstoque: Linha = { id: "prod-1", nome: "Película", tipo: "produto", quantidade: 1, preco_unitario: 30, preco_total: 30 };
const osAntiga = (extra: Avarias = {}): Avarias => ({
  servicos_realizados: [{ id: "srv-tela", nome: "Troca de tela", preco: 120, custo: 0, lucro: 120 }],
  produtos_utilizados: [produtoEstoque, itemAntigo()],
  dados_pagamento: { forma: "pix", valor: 330 },
  outra: { qualquer: 1 },
  ...extra,
});
const avulsoDe = (av: Avarias) => av.produtos_utilizados!.find((p) => p.avulso === true)!;
const linhaOk = { modo: "linha", ncm: "8517.13.00", unidade: "un", perfil_tributario_id: PERFIL_OK, tem_nota_entrada: true };

before(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(SEPARAR_1);
  await db.exec(SEPARAR_NOME);
  await db.exec(FASE_5B);
});

test("migration: idempotente, só CREATE OR REPLACE, as duas funções SECURITY INVOKER", async () => {
  const def = async (f: string) => (await db.query(`SELECT pg_get_functiondef($1::regprocedure) AS d`, [f])).rows[0].d;
  const antes = [await def("public.os_separar_peca_servico(uuid, jsonb)"), await def("public.os_item_avulso_dados_fiscais(uuid, text, jsonb)")];
  await db.exec(FASE_5B);
  assert.deepEqual([await def("public.os_separar_peca_servico(uuid, jsonb)"), await def("public.os_item_avulso_dados_fiscais(uuid, text, jsonb)")], antes);
  const r = await db.query(
    `SELECT proname, count(*)::int AS n, bool_or(prosecdef) AS definer FROM pg_proc
      WHERE proname IN ('os_separar_peca_servico', 'os_item_avulso_dados_fiscais') GROUP BY proname ORDER BY proname`,
  );
  assert.deepEqual(r.rows, [
    { proname: "os_item_avulso_dados_fiscais", n: 1, definer: false },
    { proname: "os_separar_peca_servico", n: 1, definer: false },
  ]);
});

test("permissões: anon e PUBLIC sem EXECUTE; authenticated com EXECUTE", async () => {
  for (const f of ["public.os_separar_peca_servico(uuid, jsonb)", "public.os_item_avulso_dados_fiscais(uuid, text, jsonb)"]) {
    const r = await db.query(
      `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
              EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = $1::regprocedure AND a.grantee = 0) AS publico`,
      [f],
    );
    assert.deepEqual(r.rows[0], { anon: false, auth: true, publico: false }, f);
  }
  const id = await criarOS(osAntiga());
  const msg = await erroDe(gravar(id, "avulso-antigo-1", linhaOk, DONO, "anon"));
  assert.match(msg, /permission denied/);
});

test("separar: linha com peca_id grava peca_origem_id; o resto do item igual ao de antes", async () => {
  const id = await criarOS({ servicos_realizados: [linhaTela()] });
  assert.deepEqual(await separar(id, pedidoTela), { separadas: 1, ja_separadas: 0 });
  const av = await lerAvarias(id);
  const item = avulsoDe(av);
  assert.match(String(item.id), /^avulso-/);
  const { id: _id, ...resto } = item;
  assert.deepEqual(resto, {
    nome: "Tela iPhone 11", tipo: "peca", quantidade: 1, preco_unitario: 180, custo_unitario: 120,
    preco_total: 180, avulso: true, separado_da_linha: "0", peca_origem_id: PECA_MATRIZ,
  });
  // A linha de serviço continua sem peca_id (como antes).
  assert.equal(av.servicos_realizados![0].peca_id, undefined);
  assert.equal(av.servicos_realizados![0].preco, 120);
  // Idempotente: separar de novo não cria outro item nem muda o existente.
  assert.deepEqual(await separar(id, pedidoTela), { separadas: 0, ja_separadas: 1 });
  assert.deepEqual(await lerAvarias(id), av);
});

test("separar: linha sem peca_id (só peca_valor) não ganha a chave; nome escolhido continua valendo", async () => {
  const id = await criarOS({ servicos_realizados: [linhaTela({ peca_id: undefined, peca_nome: undefined })] });
  await separar(id, [{ ...pedidoTela[0], nome: "Tela genérica" }]);
  const item = avulsoDe(await lerAvarias(id));
  assert.equal("peca_origem_id" in item, false);
  assert.equal(item.nome, "Tela genérica");
  // Erros os_separar:* continuam os mesmos.
  const id2 = await criarOS({ servicos_realizados: [linhaTela()] });
  assert.match(await erroDe(separar(id2, [{ ...pedidoTela[0], nome: "x".repeat(81) }])), /os_separar:nome_invalido/);
  assert.match(await erroDe(separar(id2, [{ ...pedidoTela[0], venda: 300 }])), /os_separar:venda_invalida/);
  assert.match(await erroDe(separar(id2, pedidoTela, OUTRO)), /os_separar:os_nao_encontrada/);
});

test("vincular (OS antiga sem origem): grava peca_origem_id, tira 'fiscal', não mexe em mais nada", async () => {
  const id = await criarOS(osAntiga({ produtos_utilizados: [produtoEstoque, itemAntigo({ fiscal: { ncm: "11111111" } })] }));
  const antes = await lerAvarias(id);
  assert.deepEqual(await gravar(id, "avulso-antigo-1", { modo: "vincular", peca_id: PECA_SEM_EMPRESA }), { ok: true });
  const depois = await lerAvarias(id);
  const { fiscal: _f, ...semFiscal } = itemAntigo();
  assert.deepEqual(avulsoDe(depois), { ...semFiscal, peca_origem_id: PECA_SEM_EMPRESA });
  assert.deepEqual(depois.produtos_utilizados![0], produtoEstoque);
  assert.deepEqual(depois.servicos_realizados, antes.servicos_realizados);
  assert.deepEqual(depois.dados_pagamento, antes.dados_pagamento);
  assert.deepEqual(depois.outra, antes.outra);
  const t = await db.query(`SELECT total FROM public.ordens_servico WHERE id = $1`, [id]);
  assert.equal(Number(t.rows[0].total), 300);
});

test("vincular: só peça não apagada da MESMA loja (dono e matriz/filial)", async () => {
  const id = await criarOS(osAntiga(), { empresa: EMP_MATRIZ });
  for (const peca of [PECA_OUTRO, PECA_APAGADA, PECA_FILIAL, "nao-e-uuid", ""]) {
    assert.match(await erroDe(gravar(id, "avulso-antigo-1", { modo: "vincular", peca_id: peca })), /os_item_fiscal:peca_invalida/, peca);
  }
  assert.match(await erroDe(gravar(id, "avulso-antigo-1", { modo: "vincular" })), /os_item_fiscal:peca_invalida/);
  assert.equal("peca_origem_id" in avulsoDe(await lerAvarias(id)), false);
  // OS da matriz aceita peça da matriz e peça sem empresa.
  await gravar(id, "avulso-antigo-1", { modo: "vincular", peca_id: PECA_MATRIZ });
  assert.equal(avulsoDe(await lerAvarias(id)).peca_origem_id, PECA_MATRIZ);
  // OS de filial: só peça da mesma filial.
  const idFilial = await criarOS(osAntiga(), { empresa: EMP_FILIAL });
  for (const peca of [PECA_MATRIZ, PECA_SEM_EMPRESA]) {
    assert.match(await erroDe(gravar(idFilial, "avulso-antigo-1", { modo: "vincular", peca_id: peca })), /os_item_fiscal:peca_invalida/);
  }
  await gravar(idFilial, "avulso-antigo-1", { modo: "vincular", peca_id: PECA_FILIAL });
  assert.equal(avulsoDe(await lerAvarias(idFilial)).peca_origem_id, PECA_FILIAL);
});

test("linha: grava 'fiscal' normalizado (NCM só dígitos, unidade maiúscula); mantém peca_origem_id", async () => {
  const id = await criarOS(osAntiga({ produtos_utilizados: [itemAntigo({ peca_origem_id: PECA_MATRIZ })] }));
  await gravar(id, "avulso-antigo-1", linhaOk);
  assert.deepEqual(avulsoDe(await lerAvarias(id)), {
    ...itemAntigo({ peca_origem_id: PECA_MATRIZ }),
    fiscal: { ncm: "85171300", unidade: "UN", perfil_tributario_id: PERFIL_OK, tem_nota_entrada: true },
  });
  // Sem perfil e "não informado": aceito (fica pendente na lista); substitui o anterior.
  await gravar(id, "avulso-antigo-1", { modo: "linha", ncm: "85171300", unidade: "PC", perfil_tributario_id: null });
  assert.deepEqual(avulsoDe(await lerAvarias(id)).fiscal, { ncm: "85171300", unidade: "PC", perfil_tributario_id: null, tem_nota_entrada: null });
  await gravar(id, "avulso-antigo-1", { ...linhaOk, tem_nota_entrada: false, perfil_tributario_id: "" });
  assert.deepEqual(avulsoDe(await lerAvarias(id)).fiscal, { ncm: "85171300", unidade: "UN", perfil_tributario_id: null, tem_nota_entrada: false });
});

test("linha: validações (NCM, unidade, perfil validado/ativo/produto, nota sim/não)", async () => {
  const id = await criarOS(osAntiga());
  const casos: [Linha, RegExp][] = [
    [{ ...linhaOk, ncm: "8517130" }, /ncm_invalido/],
    [{ ...linhaOk, ncm: "8517130A" }, /ncm_invalido/],
    [{ ...linhaOk, ncm: undefined }, /ncm_invalido/],
    [{ ...linhaOk, unidade: "" }, /unidade_invalida/],
    [{ ...linhaOk, unidade: "UNIDADE" }, /unidade_invalida/],
    [{ ...linhaOk, unidade: "U N" }, /unidade_invalida/],
    [{ ...linhaOk, perfil_tributario_id: PERFIL_SEM_VALIDACAO }, /perfil_invalido/],
    [{ ...linhaOk, perfil_tributario_id: PERFIL_INATIVO }, /perfil_invalido/],
    [{ ...linhaOk, perfil_tributario_id: PERFIL_SERVICO }, /perfil_invalido/],
    [{ ...linhaOk, perfil_tributario_id: "xyz" }, /perfil_invalido/],
    [{ ...linhaOk, perfil_tributario_id: 5 }, /perfil_invalido/],
    [{ ...linhaOk, tem_nota_entrada: "sim" }, /dados_invalidos/],
    [{ ...linhaOk, modo: "outro" }, /dados_invalidos/],
  ];
  for (const [dados, re] of casos) assert.match(await erroDe(gravar(id, "avulso-antigo-1", dados)), re, JSON.stringify(dados));
  assert.match(await erroDe(gravar(id, "avulso-antigo-1", [1])), /dados_invalidos/);
  assert.equal("fiscal" in avulsoDe(await lerAvarias(id)), false);
});

test("item: só avulso; inexistente recusado", async () => {
  const id = await criarOS(osAntiga());
  assert.match(await erroDe(gravar(id, "prod-1", linhaOk)), /os_item_fiscal:item_nao_avulso/);
  assert.match(await erroDe(gravar(id, "avulso-nao-existe", linhaOk)), /os_item_fiscal:item_nao_encontrado/);
  assert.match(await erroDe(gravar(id, "", linhaOk)), /os_item_fiscal:item_nao_encontrado/);
  const semLista = await criarOS({ servicos_realizados: [] });
  assert.match(await erroDe(gravar(semLista, "avulso-antigo-1", linhaOk)), /os_item_fiscal:item_nao_encontrado/);
});

test("dono: outra loja e FUNCIONÁRIO (mesmo com RLS de update) não gravam; OS apagada também não", async () => {
  const id = await criarOS(osAntiga());
  const antes = await lerAvarias(id);
  assert.match(await erroDe(gravar(id, "avulso-antigo-1", linhaOk, OUTRO)), /os_item_fiscal:os_nao_encontrada/);
  // O funcionário enxerga a OS pela RLS...
  const vista = await comoUsuario(FUNCIONARIO, async () => (await db.query(`SELECT count(*)::int AS n FROM public.ordens_servico WHERE id = $1`, [id])).rows[0].n);
  assert.equal(vista, 1);
  // ...mas a regra de dono (a mesma da os_separar_peca_servico) recusa.
  assert.match(await erroDe(gravar(id, "avulso-antigo-1", linhaOk, FUNCIONARIO)), /os_item_fiscal:os_nao_encontrada/);
  assert.match(await erroDe(gravar(id, "avulso-antigo-1", { modo: "vincular", peca_id: PECA_MATRIZ }, FUNCIONARIO)), /os_nao_encontrada/);
  assert.match(await erroDe(separar(id, pedidoTela, FUNCIONARIO)), /os_separar:os_nao_encontrada/);
  assert.deepEqual(await lerAvarias(id), antes);
  // Outra loja não vincula a peça dela na OS do dono nem a do dono na dela.
  const idOutro = await criarOS(osAntiga(), { user: OUTRO });
  assert.match(await erroDe(gravar(idOutro, "avulso-antigo-1", { modo: "vincular", peca_id: PECA_MATRIZ }, OUTRO)), /peca_invalida/);
  const apagada = await criarOS(osAntiga(), { deleted: true });
  assert.match(await erroDe(gravar(apagada, "avulso-antigo-1", linhaOk)), /os_item_fiscal:os_nao_encontrada/);
  // Sem login.
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claims', '', false);`);
  try {
    assert.match(await erroDe(db.query(`SELECT public.os_item_avulso_dados_fiscais($1, 'avulso-antigo-1', '{"modo":"linha"}'::jsonb)`, [id])), /nao_autenticado/);
  } finally {
    await db.exec(`RESET ROLE;`);
  }
});

test("OS com NFC-e/NF-e processando ou autorizada: recusa; NFS-e ou nota rejeitada não trava", async () => {
  const id = await criarOS(osAntiga());
  await db.query(`INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, status) VALUES ($1, 'nfse', 'os', $2, 'autorizada')`, [DONO, id]);
  await db.query(`INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, status) VALUES ($1, 'nfce', 'os', $2, 'rejeitada')`, [DONO, id]);
  await gravar(id, "avulso-antigo-1", linhaOk);
  await db.query(`INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, status) VALUES ($1, 'nfce', 'os', $2, 'processando')`, [DONO, id]);
  assert.match(await erroDe(gravar(id, "avulso-antigo-1", linhaOk)), /os_item_fiscal:nota_existente/);
});

test("rollback (reaplicar 20261222130000): separar volta a não gravar peca_origem_id", async () => {
  await db.exec(SEPARAR_NOME);
  const id = await criarOS({ servicos_realizados: [linhaTela()] });
  await separar(id, pedidoTela);
  assert.equal("peca_origem_id" in avulsoDe(await lerAvarias(id)), false);
  await db.exec(FASE_5B); // deixa a 5b para qualquer teste depois deste
});
