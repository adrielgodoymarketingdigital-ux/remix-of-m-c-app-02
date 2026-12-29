// node --test scripts/testes-comissao-avulsos/regressao.test.mts
// useComissoes, useComissoesSerieMensal e useDesempenhoFuncionario REAIS:
// antes (REF_ANTES, padrão origin/main) x agora, Supabase em memória, dados
// fixos. Sem avulso com funcionário, os números têm de sair idênticos.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { empacotarAntesNovo } from "../testes-os-tecnicos/empacotarAntesNovo.mjs";

const raiz = path.resolve(import.meta.dirname, "../..");
const mocks = path.join(raiz, "scripts/testes-os-tecnicos/comissao/mocks");
const saida = path.join(os.tmpdir(), `comissao-avulsos-${process.pid}`);
const refAntes = process.env.REF_ANTES ?? execFileSync("git", ["-C", raiz, "merge-base", "origin/main", "HEAD"], { encoding: "utf8" }).trim();
type Linha = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Solto = any;
const g = globalThis as unknown as { __bancoFalso: Record<string, Linha[]>; __ultimaConsulta: () => Promise<Solto> };
const mod: Record<string, Solto> = {};

before(async () => {
  await empacotarAntesNovo({
    raiz, saida, refAntes,
    alvos: ["src/hooks/useComissoes.ts", "src/hooks/useDesempenhoFuncionario.ts"],
    mocks: { "@/integrations/supabase/client": `${mocks}/supabaseClient.ts`, "@tanstack/react-query": `${mocks}/reactQuery.ts` },
  });
  for (const v of ["antes", "novo"]) {
    mod[v] = { ...(await import(`${saida}/${v}/useComissoes.js`)), ...(await import(`${saida}/${v}/useDesempenhoFuncionario.js`)) };
  }
});

const NOV = (d: number) => `2026-11-${String(d).padStart(2, "0")}T15:00:00.000Z`;
const OUT = (d: number) => `2026-10-${String(d).padStart(2, "0")}T15:00:00.000Z`;
const base = { ativo: true, comissao_tipo: null, comissao_valor: 0, comissao_escopo: null, comissoes_por_cargo: null, base_comissao: "criacao", comissao_calculo: "faturamento" };
const FUNCS = [
  { ...base, id: "tudo", nome: "Tudo", cargo: "Vendedor", comissao_tipo: "porcentagem", comissao_valor: 7.5, comissao_escopo: "tudo" },
  { ...base, id: "fixo", nome: "Fixo", cargo: "Vendedor", comissao_tipo: "valor_fixo", comissao_valor: 4, comissao_escopo: "vendas_dispositivos", base_comissao: "entrega" },
  { ...base, id: "cargos", nome: "Cargos", cargo: "Vendedor, Técnico", comissoes_por_cargo: { Vendedor: { tipo: "porcentagem", valor: 3, escopo: "vendas_produtos" }, "Técnico": { tipo: "valor_fixo", valor: 12, escopo: "servicos_os" } } },
  { ...base, id: "tipo", nome: "Tipo", cargo: "Técnico", comissao_tipo: "porcentagem", comissao_valor: 5, comissao_escopo: "tudo", comissao_calculo: "lucro" },
  { ...base, id: "nada", nome: "Nada", cargo: null },
];
const vendas: Linha[] = [], ordens: Linha[] = [];
FUNCS.forEach((f, i) => ["produto", "peca", "dispositivo"].forEach((tipo, k) => [NOV, OUT].forEach((quando, m) => {
  const n = i * 6 + k * 2 + m;
  vendas.push({ id: `v${n}`, user_id: "dono-1", funcionario_id: f.id, total: 33.33 * (n + 1), quantidade: 1, tipo, data: quando(n % 25 + 1), cancelada: n % 7 === 6, deleted_at: n % 11 === 10 ? NOV(1) : null, observacoes: null });
  ordens.push({ id: `o${n}`, numero_os: String(n), user_id: "dono-1", funcionario_id: f.id, total: 47.9 * (n + 1), status: n % 5 === 4 ? "em_andamento" : "entregue", created_at: quando(n % 25 + 1), data_saida: quando(n % 25 + 2), deleted_at: null, is_teste: false, comissao_calculada_snapshot: f.id === "tipo" ? 11.11 * (n + 1) : null, avarias: {}, cliente: { nome: "Cliente" } });
})));
const venda = (id: string, f: string | null, valor: number, p: Linha = {}) => ({ id, user_id: "dono-1", funcionario_id: f, descricao: id, valor, created_at: NOV(5), deleted_at: null, ...p });
const servico = (id: string, f: string | null, nome: string, preco: number, custo: number, p: Linha = {}) => ({ id, user_id: "dono-1", funcionario_id: f, nome, preco, custo, status: "finalizado", created_at: NOV(6), ...p });

function banco(avulsos: { vendas?: Linha[]; servicos?: Linha[] }) {
  g.__bancoFalso = {
    vendas, ordens_servico: ordens, loja_funcionarios: FUNCS,
    os_tecnicos: [{ id: "l1", os_id: "o0", funcionario_id: "tipo", servico_id: "s1", servico_nome_snapshot: "Bateria", preco_servico_snapshot: 20, comissao_tipo_snapshot: "porcentagem", comissao_calculada_snapshot: 2 }],
    comissoes_tipo_servico: [{ funcionario_id: "tipo", tipo_servico_id: "t-bat", comissao_tipo: "porcentagem", comissao_valor: 10 }],
    tipos_servico: [{ id: "t-bat", nome: "Bateria" }],
    vendas_avulsas: avulsos.vendas ?? [], servicos_avulsos: avulsos.servicos ?? [],
  };
}
const rodar = async (chamar: () => unknown) => { chamar(); return g.__ultimaConsulta(); };
const MES = new Date(2026, 10, 15);
const PERIODO = [new Date(2026, 10, 1).toISOString(), new Date(2026, 10, 30, 23, 59, 59, 999).toISOString()];
async function tudo(v: string) {
  const m = mod[v];
  // Um de cada vez: rodar() guarda a consulta numa variável global.
  const perfis: Solto[] = [];
  for (const f of FUNCS) perfis.push(await rodar(() => m.useDesempenhoFuncionario(f.id, ...PERIODO)));
  return {
    mes: await rodar(() => m.useComissoes(FUNCS, MES)),
    serie: await rodar(() => m.useComissoesSerieMensal(FUNCS, MES, 3)),
    perfis,
  };
}
/** Tira só os campos que não existiam antes. */
function semNovos(r: Solto) {
  return {
    mes: { ...r.mes, atual: r.mes.atual.map(({ vendasAvulsas: _v, servicosAvulsos: _s, ...c }: Solto) => c) },
    serie: r.serie, perfis: r.perfis.map(({ avulsos: _a, ...p }: Solto) => p),
  };
}

test("regressão: sem avulso, e com avulso sem funcionário, tudo idêntico a antes", async () => {
  const semFunc = { vendas: [venda("a", null, 999)], servicos: [servico("b", null, "Bateria", 999, 1)] };
  for (const avulsos of [{}, semFunc]) {
    banco(avulsos);
    const antes = await tudo("antes"), novo = await tudo("novo");
    assert.ok(antes.mes.totalComissoes > 100 && antes.serie.length === 3, "cenário tem comissão de verdade");
    assert.deepStrictEqual(semNovos(novo), antes);
    assert.ok(novo.mes.atual.every((c: Solto) => c.vendasAvulsas.quantidade + c.servicosAvulsos.quantidade === 0));
  }
});

test("com avulsos: só quem tem avulso muda, e muda exatamente pela regra dele", async () => {
  banco({
    vendas: [
      venda("v-tudo", "tudo", 200), venda("v-fixo", "fixo", 80), venda("v-out", "tudo", 1000, { created_at: OUT(9) }),
      venda("v-apagada", "tudo", 5000, { deleted_at: NOV(7) }), venda("v-outra-loja", "tudo", 7000, { user_id: "dono-2" }),
    ],
    servicos: [
      servico("s-tudo", "tudo", "Limpeza", 100, 60), servico("s-tipo", "tipo", "Bateria J7", 150, 50), servico("s-sem", "tipo", "Limpeza", 90, 0),
      servico("s-cancelado", "tudo", "Bateria", 5000, 0, { status: "cancelada" }), servico("s-estornado", "tipo", "Bateria", 5000, 0, { status: "estornado" }),
    ],
  });
  const antes = await tudo("antes"), novo = await tudo("novo");
  const dif = Object.fromEntries(novo.mes.atual.map((c: Solto, i: number) => [c.funcionarioId, +(c.comissaoCalculada - antes.mes.atual[i].comissaoCalculada).toFixed(6)]));
  // tudo: 7,5% de 200 + 7,5% de 100 | fixo: 1 venda × R$ 4 | tipo: 10% de (150 − 50); "Limpeza" sem tipo = 0
  assert.deepEqual(dif, { tudo: 22.5, fixo: 4, cargos: 0, tipo: 10, nada: 0 });
  const t = novo.mes.atual[0], a = antes.mes.atual[0];
  assert.equal(t.quantidadeVendas - a.quantidadeVendas, 1);
  assert.equal(t.quantidadeOS, a.quantidadeOS);
  assert.deepEqual(t.detalhePorCargo, a.detalhePorCargo);
  assert.ok(Math.abs(novo.mes.totalVendido - antes.mes.totalVendido - (200 + 80 + 100 + 150 + 90)) < 1e-6);
  // Gráfico: novembro bate com o card; outubro só ganha a avulsa de outubro.
  assert.ok(Math.abs(novo.serie[2].totalComissoes - novo.mes.totalComissoes) < 1e-6);
  assert.ok(Math.abs(novo.serie[1].totalComissoes - antes.serie[1].totalComissoes - 75) < 1e-6);
  // Perfil: mesma comissão do card, com origem; OS intactas.
  const perfil = novo.perfis[3];
  assert.deepEqual(perfil.avulsos.map((x: Solto) => [x.origem, x.descricao, x.comissao, x.aviso]).sort(), [["servico", "Bateria J7", 10, null], ["servico", "Limpeza", 0, "sem_tipo"]]);
  assert.deepStrictEqual(semNovos(novo).perfis, antes.perfis);
});
