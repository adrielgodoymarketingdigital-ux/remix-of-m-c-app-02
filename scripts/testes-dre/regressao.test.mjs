// TZ=America/Sao_Paulo node --test scripts/testes-dre/regressao.test.mjs
// O resumo, o lucro por item e a evolução têm de sair IGUAIS aos da origin/main (é o que
// Financeiro e Dashboard mostram); as únicas diferenças são as correções testadas à parte.
import assert from "node:assert/strict";
import { test } from "node:test";
import { carregarHooks, lojaSorteada, simular } from "./apoio.mjs";

console.warn = () => {};
console.error = () => {};
const quase = (a, b, m) => assert.ok(Math.abs(a - b) < 0.005, `${m}: ${a} x ${b}`);
const { antes, depois } = await carregarHooks();
const MES = { dataInicio: "2026-11-01", dataFim: "2026-11-30" };
const PERIODOS = [MES, { dataInicio: "2026-11-10", dataFim: "2026-11-10" }, { dataInicio: "2026-10-20", dataFim: "2027-01-10" }, { dataInicio: "2026-12-01", dataFim: "" }, { dataInicio: "", dataFim: "2026-11-15" }, { dataInicio: "", dataFim: "" }];

const redondo = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "number" ? Math.round(x * 1e6) / 1e6 + 0 : x)));
const ordenado = (itens) => redondo(itens).sort((a, b) => a.id.localeCompare(b.id));
async function rodar(hook, tabelas, filtros, opcoes) {
  const s = simular(tabelas, opcoes), h = hook();
  const [lucros, evolucao, resumo] = [await h.calcularLucroPorItem(filtros), await h.calcularEvolucaoMensal(filtros), await h.calcularResumo(filtros)];
  assert.deepEqual(globalThis.__avisos, [], "nenhuma consulta falhou");
  return { lucros: ordenado(lucros), evolucao: redondo(evolucao), resumo: redondo(resumo), h, ...s };
}
function baterDRE({ resumo, evolucao, detalhe }) {
  quase(detalhe.totalOrigens.receita, resumo.receitaTotal, "receita por origem");
  quase(detalhe.totalOrigens.custo, resumo.custoTotal - resumo.taxasCartao, "custo por origem");
  const { produtos, origens } = detalhe, dosProdutos = origens.filter((o) => ["pdvProdutos", "pdvAparelhos", "vendasAvulsas", "pecasOS"].includes(o.origem));
  quase(produtos.total.receita, dosProdutos.reduce((s, o) => s + o.receita, 0), "receita dos produtos");
  quase(produtos.total.custo, dosProdutos.reduce((s, o) => s + o.custo, 0), "custo dos produtos");
  quase(produtos.comCusto.receita + produtos.semCusto.receita, produtos.total.receita, "com + sem custo");
  quase(detalhe.despesas.reduce((s, d) => s + d.valor, 0), resumo.custoOperacional, "despesas por categoria");
  quase(detalhe.taxas.reduce((s, d) => s + d.valor, 0), resumo.taxasCartao, "taxas por bandeira");
  for (const l of produtos.linhas) assert.ok(l.lucro !== null || (l.margem === null && l.custoUnitario === null), "sem custo não tem lucro nem margem");
  // A evolução soma as mesmas linhas; a receita só difere pelo custo repassado ao cliente.
  quase(evolucao.reduce((s, m) => s + m.receita, 0) + detalhe.custosRepassados, resumo.receitaTotal, "receita da evolução");
}

test("resumo, lucro por item e evolução iguais aos da origin/main (240 combinações)", async () => {
  let comparados = 0;
  for (let semente = 1; semente <= 40; semente++) {
    const tabelas = lojaSorteada(semente);
    for (const filtros of PERIODOS) {
      const a = await rodar(antes, tabelas, filtros), d = await rodar(depois, tabelas, filtros);
      assert.deepEqual(d.lucros, a.lucros, `lucros ${semente}`);
      assert.deepEqual(d.evolucao, a.evolucao, `evolução ${semente}`);
      // Mesmas contas pagas, agora em ordem de id.
      const porId = (r) => ({ ...r, contasPagasDetalhes: r.contasPagasDetalhes.toSorted((x, y) => x.id.localeCompare(y.id)), taxasCartaoDetalhes: r.taxasCartaoDetalhes.toSorted((x, y) => x.id.localeCompare(y.id)) });
      assert.deepEqual(porId(d.resumo), porId(a.resumo), `resumo ${semente}`);
      comparados += d.lucros.length;
    }
  }
  assert.ok(comparados > 10_000, String(comparados));
});

test("o detalhe do DRE bate com o resumo em todos os períodos", async () => {
  for (let semente = 1; semente <= 40; semente++) {
    for (const filtros of PERIODOS) {
      const { h, resumo, evolucao } = await rodar(depois, lojaSorteada(semente), filtros);
      const dre = await h.carregarDRE(filtros);
      assert.deepEqual(redondo(dre.resumo), resumo);
      assert.deepEqual(redondo(dre.evolucao), evolucao);
      baterDRE(dre);
    }
  }
});

test("filial vê só a filial; matriz vê a matriz e o que não tem loja; nada de outro dono", async () => {
  const tabelas = lojaSorteada(7, { empresas: ["matriz", "filial", null] });
  const intruso = lojaSorteada(8);
  for (const t of Object.keys(tabelas)) if (t !== "servicos") tabelas[t].push(...intruso[t].map((l) => ({ ...l, id: `x-${l.id}`, user_id: "outro" })));
  const recorte = (aceita) => Object.fromEntries(Object.entries(tabelas).map(([t, linhas]) => [t, linhas.filter((l) => l.user_id === undefined || (l.user_id === "eu" && (t === "vendas_avulsas" || aceita(l.empresa_id))))]));
  for (const [identidade, aceita] of [[{ empresaId: "filial", isFilial: true }, (e) => e === "filial"], [{ empresaId: "matriz", isFilial: false }, (e) => e === "matriz" || e === null]]) {
    const esperado = await rodar(depois, recorte(aceita), MES);
    const { h, lucros, resumo, consultas } = await rodar(depois, tabelas, MES, { identidade });
    assert.deepEqual(lucros, esperado.lucros);
    assert.deepEqual(resumo, esperado.resumo);
    const dre = await h.carregarDRE(MES);
    baterDRE(dre);
    assert.equal(dre.avulsasDeTodasAsLojas, true);
    for (const c of consultas) assert.ok(c.filtros.some(([op, col, v]) => op === "eq" && col === "user_id" && v === "eu"), `${c.tabela} sem filtro do dono`);
    for (const c of consultas.filter((x) => !["servicos", "vendas_avulsas"].includes(x.tabela))) assert.ok(c.filtros.some((f) => f.includes("empresa_id") || String(f[1]).includes("empresa_id")), `${c.tabela} sem filtro de loja`);
  }
  // Correção: antes o lucro da filial levava o serviço avulso de todas as lojas.
  const a = await rodar(antes, tabelas, MES, { identidade: { empresaId: "filial", isFilial: true } });
  const d = await rodar(depois, tabelas, MES, { identidade: { empresaId: "filial", isFilial: true } });
  const avulsos = (r) => r.lucros.filter((l) => l.id.startsWith("servico_avulso_")).length;
  assert.ok(avulsos(a) > avulsos(d));
  assert.deepEqual(d.lucros, a.lucros.filter((l) => !l.id.startsWith("servico_avulso_") || d.lucros.some((x) => x.id === l.id)));
});

test("mais de 1000 linhas: nada se perde nem se repete (antes cortava em 1000)", async () => {
  const tabelas = lojaSorteada(3, { vendas: 3200, ordens: 1300 });
  // Mesma data em muitas linhas: a ordem por id é que mantém as páginas estáveis.
  tabelas.vendas.forEach((v, i) => { if (i % 2) v.data = "2026-11-10T15:00:00.000Z"; });
  const d = await rodar(depois, tabelas, MES);
  baterDRE(await d.h.carregarDRE(MES));
  const a = await rodar(antes, tabelas, MES);
  assert.ok(a.resumo.receitaTotal < d.resumo.receitaTotal);
  assert.ok(d.consultas.filter((c) => c.tabela === "vendas").some((c) => c.de >= 2000));
  for (const c of d.consultas) for (const f of c.filtros) if (f[0] === "in" && f[1] === "os_numero") assert.ok(f[2] <= 200);

  // Referência: o código antigo num banco sem o corte de 1000 dá exatamente o mesmo.
  const inteiro = await rodar(antes, tabelas, MES, { corte: Infinity });
  // (As parcelas com a mesma data podem vir em outra ordem: antes o banco é que escolhia.)
  const semParcelas = (itens) => itens.map(({ parcelamentoDetalhes, ...i }) => ({ ...i, parcelas: parcelamentoDetalhes?.length ?? 0 }));
  assert.deepEqual(semParcelas(d.lucros), semParcelas(inteiro.lucros));
  quase(inteiro.resumo.receitaTotal, d.resumo.receitaTotal, "receita sem corte");
  quase(inteiro.resumo.lucroTotal, d.resumo.lucroTotal, "lucro sem corte");
});

test("conta do dia 1º fica no próprio mês na evolução (antes ia para o mês anterior)", async () => {
  const conta = { id: "c1", user_id: "eu", empresa_id: null, os_numero: null, tipo: "pagar", status: "pago", nome: "Aluguel", descricao: "", categoria: "Aluguel", valor: 100, data: "2026-12-01", data_pagamento: null };
  const DEZ = { dataInicio: "2026-12-01", dataFim: "2026-12-31" };
  const meses = async (hook) => (await rodar(hook, { contas: [conta] }, DEZ)).evolucao.map((m) => m.mes);
  if (process.env.TZ === "America/Sao_Paulo") assert.deepEqual(await meses(antes), ["2026-11"]);
  assert.deepEqual(await meses(depois), ["2026-12"]);
});

test("conta paga sem categoria: fora dos custos operacionais, mas informada", async () => {
  const conta = (id, extra) => ({ id, user_id: "eu", empresa_id: null, os_numero: null, tipo: "pagar", status: "pago", nome: "Conta", descricao: "", categoria: null, valor: 100, data: "2026-11-05", data_pagamento: null, ...extra });
  const tabelas = { contas: [conta("a", { categoria: "Luz" }), conta("b"), conta("c", { valor: 30 }), conta("d", { compra_estoque: true }), conta("e", { data_pagamento: "2026-12-02" }), conta("f", { user_id: "outro" })] };
  const { h, resumo } = await rodar(depois, tabelas, MES);
  assert.equal(resumo.custoOperacional, 100);
  assert.deepEqual((await h.carregarDRE(MES)).contasSemCategoria, { quantidade: 2, valor: 130 });
});

test("falha em qualquer consulta: o DRE lança o erro em vez de sair zerado", async () => {
  for (const tabela of ["vendas", "ordens_servico", "vendas_avulsas", "servicos_avulsos", "contas"]) {
    simular(lojaSorteada(2));
    globalThis.__falharEm = tabela;
    await assert.rejects(depois().carregarDRE(MES), /fora do ar/, tabela).finally(() => { globalThis.__falharEm = null; });
  }
  simular(lojaSorteada(2), { identidade: { carregando: true } });
  await assert.rejects(depois().carregarDRE(MES), /não carregada/);
});
