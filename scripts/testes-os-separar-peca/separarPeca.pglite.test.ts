// Teste da função os_separar_peca_servico num Postgres 17 local (PGlite).
// Não toca em produção: réplica mínima de auth.uid(), papéis, ordens_servico e
// notas_fiscais com RLS do dono; aplica a migration e testa.
//
// Rodar (o PGlite não é dependência do projeto; 0.3.4 quebra em RAISE, 0.3.16 não):
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node --test scripts/testes-os-separar-peca/separarPeca.pglite.test.ts
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  custoLinhaServico,
  lucroLinhaServico,
  totaisPecasOS,
  valorLinhaServico,
} from "../../src/lib/ordemServico/totaisPecasOS.ts";
import { maoDeObraDaOS } from "../../supabase/functions/_shared/fiscal/nfseRegras.ts";
import { linhasComPecaEmbutida } from "../../src/lib/ordemServico/separarPecaOS.ts";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const MIGRATION = readFileSync(join(raiz, "supabase/migrations/20261222120000_os_separar_peca_servico.sql"), "utf8");
// Versão seguinte da mesma função (nome da peça opcional): estes testes valem para a versão atual.
const ARQ_NOME = join(raiz, "supabase/migrations/20261222130000_os_separar_peca_nome.sql");
const MIGRATION_NOME = existsSync(ARQ_NOME) ? readFileSync(ARQ_NOME, "utf8") : "";
// Fase 5b (fiscal): mesma função, acrescenta peca_origem_id no item avulso.
const ARQ_5B = join(raiz, "supabase/migrations/20261227120000_fiscal_produtos_5b.sql");
const MIGRATION_5B = existsSync(ARQ_5B) ? readFileSync(ARQ_5B, "utf8") : "";
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const DONO = "11111111-1111-1111-1111-111111111111";
const OUTRO = "22222222-2222-2222-2222-222222222222";

const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;

CREATE TABLE public.ordens_servico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  numero_os text,
  status text DEFAULT 'em_andamento',
  total numeric,
  avarias jsonb,
  deleted_at timestamptz
);
ALTER TABLE public.ordens_servico ENABLE ROW LEVEL SECURITY;
CREATE POLICY os_sel ON public.ordens_servico FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY os_upd ON public.ordens_servico FOR UPDATE TO authenticated USING (auth.uid() = user_id);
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

-- Para provar a atomicidade: falha no UPDATE quando a OS pede.
CREATE FUNCTION public.falhar_se_pedido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.numero_os = 'FALHA' THEN RAISE EXCEPTION 'falha simulada no meio'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER t_falha BEFORE UPDATE ON public.ordens_servico FOR EACH ROW EXECUTE FUNCTION public.falhar_se_pedido();
`;

type Linha = Record<string, unknown>;
type Avarias = { servicos_realizados: Linha[]; produtos_utilizados?: Linha[]; dados_pagamento?: Linha };

interface Banco {
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
let db: Banco;

/** Total e lucro da OS como o app calcula (linhas de serviço + peças/produtos). */
function totais(av: Avarias) {
  const s = av.servicos_realizados ?? [];
  const p = totaisPecasOS(av);
  const totalServicos = s.reduce((t, l) => t + valorLinhaServico(l), 0);
  const custoServicos = s.reduce((t, l) => t + custoLinhaServico(l), 0);
  // custoServicosOS (relatórios) soma s.custo: também tem de ficar igual.
  const custoCampoCusto = s.reduce((t, l) => t + (Number(l.custo) || 0), 0);
  const lucroLinhas = s.reduce((t, l) => t + lucroLinhaServico(l), 0) + (p.receita - p.custo);
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    total: r(totalServicos + p.receita),
    custo: r(custoServicos + p.custo),
    custoRelatorio: r(custoCampoCusto + p.custo),
    lucro: r(totalServicos + p.receita - custoServicos - p.custo),
    lucroLinhas: r(lucroLinhas),
  };
}

async function comoUsuario<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claims', '{"sub":"${uid}"}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`);
  }
}

async function criarOS(avarias: Avarias, opts: { user?: string; numero?: string; total?: number } = {}): Promise<string> {
  const r = await db.query(
    `INSERT INTO public.ordens_servico (user_id, numero_os, total, avarias) VALUES ($1, $2, $3, $4) RETURNING id`,
    [opts.user ?? DONO, opts.numero ?? "100", opts.total ?? 0, JSON.stringify(avarias)],
  );
  return String(r.rows[0].id);
}

async function lerOS(id: string): Promise<{ avarias: Avarias; total: string }> {
  const r = await db.query(`SELECT avarias, total FROM public.ordens_servico WHERE id = $1`, [id]);
  return r.rows[0] as { avarias: Avarias; total: string };
}

async function separar(id: string, separacoes: unknown, uid = DONO): Promise<{ separadas: number; ja_separadas: number }> {
  return comoUsuario(uid, async () => {
    const r = await db.query(`SELECT public.os_separar_peca_servico($1, $2::jsonb) AS r`, [id, JSON.stringify(separacoes)]);
    return r.rows[0].r as { separadas: number; ja_separadas: number };
  });
}

async function erroDe(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return String((e as Error).message);
  }
  assert.fail("devia ter falhado");
}

// Tela + peça embutida (forma a): preço 300, custo da peça 120, fornecedor a pagar.
const linhaTela = (extra: Linha = {}): Linha => ({
  id: "srv-tela",
  nome: "Troca de tela",
  preco: 300,
  custo: 120,
  lucro: 180,
  peca_id: "peca-1",
  peca_nome: "Tela iPhone 11",
  peca_valor: 120,
  peca_fornecedor_id: "forn-1",
  peca_fornecedor_nome: "Fornecedor X",
  peca_status_pagamento: "a_pagar",
  ...extra,
});
const linhaMaoDeObra: Linha = { id: "srv-limpeza", nome: "Limpeza", preco: 50, custo: 0, lucro: 50 };
const produtoCadastro: Linha = { id: "prod-1", nome: "Película", tipo: "produto", quantidade: 1, preco_unitario: 30, custo_unitario: 5, preco_total: 30 };

before(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(MIGRATION);
  if (MIGRATION_NOME) await db.exec(MIGRATION_NOME);
  if (MIGRATION_5B) await db.exec(MIGRATION_5B);
});

test("separar: total, custo e lucro da OS iguais; linha vira mão de obra; peça avulsa sem cadastro", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela(), linhaMaoDeObra], produtos_utilizados: [produtoCadastro] };
  const id = await criarOS(av, { total: 380 });
  assert.equal(maoDeObraDaOS(av).ok, false);

  const r = await separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 180 }]);
  assert.deepEqual(r, { separadas: 1, ja_separadas: 0 });

  const depois = await lerOS(id);
  assert.deepEqual(totais(depois.avarias), totais(av));
  assert.equal(Number(depois.total), 380, "coluna total não é tocada");

  const linha = depois.avarias.servicos_realizados[0];
  assert.equal(linha.preco, 120);
  assert.equal(linha.custo, 0);
  assert.equal(linha.peca_valor, 0);
  assert.equal(linha.lucro, 120);
  assert.equal(linha.peca_id, undefined);
  assert.equal(linha.peca_status_pagamento, undefined);
  assert.equal(linha.nome, "Troca de tela");
  assert.deepEqual(depois.avarias.servicos_realizados[1], linhaMaoDeObra, "outras linhas intactas");

  const produtos = depois.avarias.produtos_utilizados!;
  assert.equal(produtos.length, 2);
  assert.deepEqual(produtos[0], produtoCadastro);
  const peca = produtos[1];
  assert.match(String(peca.id), /^avulso-[0-9a-f-]{36}$/);
  assert.equal(peca.tipo, "peca");
  assert.equal(peca.nome, "Tela iPhone 11");
  assert.equal(peca.quantidade, 1);
  assert.equal(peca.preco_unitario, 180);
  assert.equal(peca.preco_total, 180);
  assert.equal(peca.custo_unitario, 120);
  assert.equal(peca.avulso, true);
  assert.equal(peca.separado_da_linha, "0");

  // Agora a NFS-e (regra do servidor, sem mudança) emite só a mão de obra.
  assert.deepEqual(maoDeObraDaOS(depois.avarias), {
    ok: true,
    valor: 170,
    linhas: [{ nome: "Troca de tela", quantidade: 1, valor: 120 }, { nome: "Limpeza", quantidade: 1, valor: 50 }],
  });
  assert.equal(linhasComPecaEmbutida(depois.avarias).length, 0);
});

test("venda 0 é aceita (peça sem margem) e total/lucro seguem iguais", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela()] };
  const id = await criarOS(av);
  await separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 0 }]);
  const depois = await lerOS(id);
  assert.deepEqual(totais(depois.avarias), totais(av));
  assert.equal(depois.avarias.servicos_realizados[0].preco, 300);
});

test("recusa venda >= preço, negativa ou com fração de centavo (nada muda)", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela()] };
  const id = await criarOS(av);
  for (const venda of [300, 300.5, 1000, -1, -0.01, 10.005]) {
    const msg = await erroDe(separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda }]));
    assert.match(msg, /os_separar:venda_invalida/, String(venda));
  }
  assert.match(await erroDe(separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120 }])), /venda_invalida/);
  assert.deepEqual((await lerOS(id)).avarias, av);
  // 299,99 é o limite: sobra 0,01 de mão de obra.
  await separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 299.99 }]);
  assert.equal((await lerOS(id)).avarias.servicos_realizados[0].preco, 0.01);
});

test("idempotente: rodar duas vezes não duplica a peça nem muda valores", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela({ linha_id: "L-1" })] };
  const id = await criarOS(av);
  const pedido = [{ indice: 0, chave: "L-1", preco: 300, custo: 120, venda: 150 }];
  assert.deepEqual(await separar(id, pedido), { separadas: 1, ja_separadas: 0 });
  const uma = await lerOS(id);
  assert.deepEqual(await separar(id, pedido), { separadas: 0, ja_separadas: 1 });
  const duas = await lerOS(id);
  assert.deepEqual(duas.avarias, uma.avarias);
  assert.equal(duas.avarias.produtos_utilizados!.length, 1);
  assert.deepEqual(totais(duas.avarias), totais(av));
});

test("OS com NFS-e autorizada ou processando: recusa e não altera", async () => {
  for (const status of ["autorizada", "processando"]) {
    const av: Avarias = { servicos_realizados: [linhaTela()] };
    const id = await criarOS(av);
    await db.query(`INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, status) VALUES ($1, 'nfse', 'os', $2, $3)`, [DONO, id, status]);
    const msg = await erroDe(separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 100 }]));
    assert.match(msg, /os_separar:nfse_existente/, status);
    assert.deepEqual((await lerOS(id)).avarias, av);
  }
  // Rejeitada não impede (é justamente o caso de corrigir e tentar de novo).
  const av: Avarias = { servicos_realizados: [linhaTela()] };
  const id = await criarOS(av);
  await db.query(`INSERT INTO public.notas_fiscais (user_id, tipo, origem, origem_id, status) VALUES ($1, 'nfse', 'os', $2, 'rejeitada')`, [DONO, id]);
  assert.equal((await separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 100 }])).separadas, 1);
});

test("atomicidade: 2ª linha inválida não deixa a 1ª aplicada", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela(), linhaTela({ id: "srv-bat", nome: "Bateria", preco: 200, peca_valor: 80, custo: 80 })] };
  const id = await criarOS(av);
  const msg = await erroDe(separar(id, [
    { indice: 0, chave: "0", preco: 300, custo: 120, venda: 100 },
    { indice: 1, chave: "1", preco: 200, custo: 80, venda: 200 },
  ]));
  assert.match(msg, /venda_invalida/);
  assert.deepEqual((await lerOS(id)).avarias, av);

  // As duas válidas: aplica as duas numa vez, total/lucro iguais.
  await separar(id, [
    { indice: 0, chave: "0", preco: 300, custo: 120, venda: 100 },
    { indice: 1, chave: "1", preco: 200, custo: 80, venda: 90 },
  ]);
  const depois = await lerOS(id);
  assert.deepEqual(totais(depois.avarias), totais(av));
  assert.equal(depois.avarias.produtos_utilizados!.length, 2);
});

test("atomicidade: falha no meio da gravação (trigger) desfaz tudo", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela()] };
  const id = await criarOS(av, { numero: "FALHA" });
  const msg = await erroDe(separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 100 }]));
  assert.match(msg, /falha simulada/);
  assert.deepEqual((await lerOS(id)).avarias, av);
});

test("só o dono: OS de outro usuário não é encontrada nem alterada", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela()] };
  const id = await criarOS(av, { user: OUTRO });
  const msg = await erroDe(separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 100 }], DONO));
  assert.match(msg, /os_separar:os_nao_encontrada/);
  assert.deepEqual((await lerOS(id)).avarias, av);
  // Sem login também não.
  const semLogin = await erroDe(db.query(`SELECT public.os_separar_peca_servico($1, '[{"indice":0}]'::jsonb)`, [id]));
  assert.match(semLogin, /nao_autenticado/);
  // anon não tem EXECUTE.
  await db.exec(`SET ROLE anon;`);
  const anon = await erroDe(db.query(`SELECT public.os_separar_peca_servico($1, '[]'::jsonb)`, [id]));
  await db.exec(`RESET ROLE;`);
  assert.match(anon, /permission denied/);
});

test("OS apagada (deleted_at) não é alterada", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela()] };
  const id = await criarOS(av);
  await db.query(`UPDATE public.ordens_servico SET deleted_at = now() WHERE id = $1`, [id]);
  assert.match(await erroDe(separar(id, [{ indice: 0, chave: "0", preco: 300, custo: 120, venda: 100 }])), /os_nao_encontrada/);
});

test("tela desatualizada (preço/custo/chave diferentes) é recusada", async () => {
  const av: Avarias = { servicos_realizados: [linhaTela()] };
  const id = await criarOS(av);
  for (const s of [
    { indice: 0, chave: "0", preco: 310, custo: 120, venda: 100 },
    { indice: 0, chave: "0", preco: 300, custo: 100, venda: 100 },
    { indice: 0, chave: "L-x", preco: 300, custo: 120, venda: 100 },
    { indice: 5, chave: "5", preco: 300, custo: 120, venda: 100 },
  ]) {
    assert.match(await erroDe(separar(id, [s])), /os_separar:linha_mudou/, JSON.stringify(s));
  }
  assert.deepEqual((await lerOS(id)).avarias, av);
});

test("recusas de linha: sem peça, peça repassada, quantidade > 1, custo divergente, repetida, lista vazia", async () => {
  const id = await criarOS({
    servicos_realizados: [
      linhaMaoDeObra,
      linhaTela({ peca_repassada: true, preco: 180 }),
      linhaTela({ quantidade: 2, linha_id: "Q" }),
      linhaTela({ custo: 90 }),
      linhaTela(),
    ],
  });
  assert.match(await erroDe(separar(id, [{ indice: 0, chave: "0", preco: 50, custo: 0, venda: 10 }])), /linha_sem_peca/);
  assert.match(await erroDe(separar(id, [{ indice: 1, chave: "1", preco: 180, custo: 120, venda: 10 }])), /linha_sem_peca/);
  assert.match(await erroDe(separar(id, [{ indice: 2, chave: "Q", preco: 300, custo: 120, venda: 10 }])), /linha_com_quantidade/);
  assert.match(await erroDe(separar(id, [{ indice: 3, chave: "3", preco: 300, custo: 120, venda: 10 }])), /custo_divergente/);
  assert.match(
    await erroDe(separar(id, [
      { indice: 4, chave: "4", preco: 300, custo: 120, venda: 10 },
      { indice: 4, chave: "4", preco: 300, custo: 120, venda: 10 },
    ])),
    /linha_repetida/,
  );
  assert.match(await erroDe(separar(id, [])), /separacoes_vazias/);
});

test("linha só com peca_id (sem custo) e linha só com peca_valor (sem peca_id) também separam", async () => {
  const av: Avarias = {
    servicos_realizados: [
      { id: "a", nome: "Conector", preco: 90, custo: 0, peca_id: "p-9" },
      { id: "b", nome: "Botão", preco: 70, custo: 25, peca_valor: 25 },
    ],
  };
  const id = await criarOS(av);
  await separar(id, [
    { indice: 0, chave: "0", preco: 90, custo: 0, venda: 0 },
    { indice: 1, chave: "1", preco: 70, custo: 25, venda: 30 },
  ]);
  const depois = await lerOS(id);
  assert.deepEqual(totais(depois.avarias), totais(av));
  assert.equal(depois.avarias.produtos_utilizados![1].nome, "Peça - Botão");
  assert.equal(maoDeObraDaOS(depois.avarias).ok, true);
});
