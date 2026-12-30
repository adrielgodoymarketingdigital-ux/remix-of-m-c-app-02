// TZ=America/Sao_Paulo node --test scripts/testes-dre/regras.test.ts   (e com TZ=UTC e TZ=Asia/Tokyo)
import assert from "node:assert/strict";
import { test } from "node:test";
import es from "../../src/locales/es/financeiro.ts";
import ptBR from "../../src/locales/pt-BR/financeiro.ts";
import { montarDREDetalhe } from "../../src/lib/financeiro/dreDetalhado.core.ts";
import { montarEvolucaoMensal } from "../../src/lib/financeiro/evolucaoMensal.core.ts";
import { montarLancamentos, type DadosLucro, type OrdemLucroLinha, type VendaLucroLinha } from "../../src/lib/financeiro/lucroPorItem.core.ts";

console.warn = () => {};
const NOV = { dataInicio: "2026-11-01", dataFim: "2026-11-30" };
let n = 0;
const venda = (extra: Partial<VendaLucroLinha> = {}): VendaLucroLinha => ({
  id: `v${++n}`, tipo: "produto", produto_id: "p1", produtos: { nome: "Capinha", custo: 7 }, quantidade: 1, total: 30, custo_unitario: 10,
  forma_pagamento: "pix", recebido: true, data: "2026-11-10T15:00:00Z", ...extra,
});
const ordem = (extra: Partial<OrdemLucroLinha> = {}): OrdemLucroLinha => ({ id: `o${++n}`, numero_os: String(n), total: 200, forma_pagamento: "pix", data_saida: "2026-11-12T15:00:00Z", ...extra });
const dados = (d: Partial<DadosLucro>): DadosLucro => ({ vendas: [], ordens: [], statusContaPorOS: new Map(), servicos: [], servicosAvulsos: [], vendasAvulsas: [], ...d });
const dre = (d: Partial<DadosLucro>, periodo = NOV, receitaManual = 0) => montarDREDetalhe(montarLancamentos(dados(d), periodo), { receitaManual, despesas: [], taxas: [] });

test("mesmo produto em várias vendas: uma linha, unidades e custo somados, margem sobre a receita", () => {
  const { produtos } = dre({ vendas: [venda(), venda({ quantidade: 2, total: 60, custo_unitario: 12, valor_desconto_manual: 6 })] });
  assert.equal(produtos.linhas.length, 1);
  const [l] = produtos.linhas;
  assert.deepEqual([l.unidades, l.receita, l.custo, l.lucro], [3, 84, 34, 50]);
  assert.ok(Math.abs(l.custoUnitario! - 34 / 3) < 1e-9 && Math.abs(l.margem! - (50 / 84) * 100) < 1e-9);
});

test("o mesmo produto vendido no PDV e usado em OS soma na mesma linha; origens separadas", () => {
  const os = ordem({ avarias: { servicos_realizados: [{ nome: "Troca", custo: 20 }], produtos_utilizados: [{ id: "p1", nome: "Capinha", quantidade: 1, preco_total: 40, custo_unitario: 10 }] } });
  const d = dre({ vendas: [venda()], ordens: [os] });
  assert.deepEqual(d.produtos.linhas.map((l) => [l.nome, l.unidades, l.receita, l.custo]), [["Capinha", 2, 70, 20]]);
  assert.deepEqual(d.origens.map((o) => [o.origem, o.receita, o.custo]), [["pdvProdutos", 30, 10], ["pecasOS", 40, 10], ["servicosOS", 160, 20]]);
  assert.deepEqual(d.totalOrigens, { receita: 230, custo: 40, lucro: 190 });
});

test("sem custo: nunca 100% de lucro, vai para o fim, é contado e continua na lista e no total", () => {
  const semCusto = { produto_id: "p2", produtos: { nome: "Cabo", custo: 0 }, custo_unitario: 0, total: 500 };
  const { produtos } = dre({ vendas: [venda(semCusto), venda({ ...semCusto, custo_unitario: null }), venda()], vendasAvulsas: [{ id: "a", descricao: "Pelicula", valor: 15 }, { id: "b", descricao: " pelicula ", valor: 15 }] });
  assert.deepEqual(produtos.linhas.map((l) => [l.nome, l.unidades, l.lucro, l.margem, l.custoUnitario]), [["Capinha", 1, 20, (20 / 30) * 100, 10], ["Cabo", 2, null, null, null], ["Pelicula", 2, null, null, null]]);
  assert.deepEqual([produtos.semCusto.itens, produtos.semCusto.unidades, produtos.semCusto.receita], [2, 4, 1030]);
  assert.deepEqual([produtos.comCusto.receita, produtos.comCusto.lucro], [30, 20]);
  assert.deepEqual([produtos.total.itens, produtos.total.receita, produtos.total.lucro], [3, 1060, 1050]);
});

test("item com e sem custo no período: duas linhas, contado uma vez no total", () => {
  const os = ordem({ avarias: { produtos_utilizados: [{ id: "p1", nome: "Capinha", quantidade: 1, preco_total: 40, custo_unitario: 0 }] } });
  const { produtos } = dre({ vendas: [venda()], ordens: [os] });
  assert.deepEqual(produtos.linhas.map((l) => l.lucro), [20, null]);
  assert.deepEqual([produtos.total.itens, produtos.comCusto.itens, produtos.semCusto.itens], [1, 1, 1]);
});

test("custo da venda vale mais que o do cadastro; sem ele, usa o atual e marca", () => {
  const [gravado] = dre({ vendas: [venda()] }).produtos.linhas;
  assert.deepEqual([gravado.custo, gravado.custoAtual], [10, false]);
  const [atual] = dre({ vendas: [venda({ custo_unitario: null, quantidade: 2 })] }).produtos.linhas;
  assert.deepEqual([atual.custo, atual.custoAtual], [14, true]);
});

test("cancelada, item de OS e parcela não recebida ficam de fora", () => {
  const d = dre({ vendas: [venda({ cancelada: true }), venda({ observacoes: "Peça/Produto utilizado na OS 12" }), venda({ forma_pagamento: "a_receber", recebido: false }), venda({ observacoes: "pagamento_duplo_secundario" })] });
  assert.deepEqual([d.produtos.linhas.length, d.pecasPdv.linhas.length, d.origens.length, d.custoNaoConfirmado.quantidade], [0, 0, 0, 0]);
});

test("a prazo em 3x: a unidade sai só na 1ª parcela; a parcela de venda anterior aparece sem unidade", () => {
  const parcela = (k: number, mes: string) => venda({ grupo_venda: "g", forma_pagamento: "a_receber", total_parcelas: 3, parcela_numero: k, total: 100, custo_unitario: 20, data: "2026-11-05T15:00:00Z", data_recebimento: `${mes}-06T15:00:00Z` });
  const vendas = [parcela(1, "2026-11"), parcela(2, "2026-12"), parcela(3, "2027-01")];
  const [nov] = dre({ vendas }).produtos.linhas, [dez] = dre({ vendas }, { dataInicio: "2026-12-01", dataFim: "2026-12-31" }).produtos.linhas;
  assert.deepEqual([nov.unidades, nov.receita, nov.custo, nov.parcial], [1, 100, 20, true]);
  assert.deepEqual([dez.unidades, dez.receita, dez.custo, dez.custoUnitario], [0, 100, 20, null]);
});

test("2ª forma recebida depois não conta a unidade de novo; sem custo confirmado fica fora e é avisada", () => {
  const principal = venda({ total: 100, custo_unitario: 40, segunda_forma_pagamento: "a_receber", valor_segunda_forma: 50 });
  const segunda = { ...principal, id: "s", observacoes: "pagamento_duplo_secundario", forma_pagamento: "a_receber", total: 50, custo_unitario: 20, segunda_forma_pagamento: null, valor_segunda_forma: null, data_recebimento: "2026-11-20T15:00:00Z" };
  const [l] = dre({ vendas: [principal, segunda] }).produtos.linhas;
  assert.deepEqual([l.unidades, l.receita, l.custo, l.lucro], [1, 100, 40, 60]);
  const d = dre({ vendas: [principal, { ...segunda, custo_unitario: 0 }] });
  assert.deepEqual(d.custoNaoConfirmado, { quantidade: 1, receita: 50 });
  assert.equal(d.totalOrigens.receita, 50);
});

test("peça vendida no PDV: fora dos totais (como no app), mas detalhada à parte", () => {
  const d = dre({ vendas: [venda(), venda({ peca_id: "x", produto_id: null, produtos: null, pecas: { nome: "Tela", custo: 90 }, custo_unitario: 80, total: 200 })] });
  assert.equal(d.totalOrigens.receita, 30);
  assert.deepEqual(d.pecasPdv.linhas.map((l) => [l.nome, l.receita, l.lucro]), [["Tela", 200, 120]]);
});

test("aparelhos iguais somam por modelo; cadastro apagado usa o nome gravado na venda", () => {
  const ap = (id: string) => venda({ tipo: "dispositivo", produto_id: null, produtos: null, dispositivo_id: id, dispositivos: { marca: "Apple", modelo: "iPhone 13", custo: 1 }, total: 2000, custo_unitario: 1500 });
  const { linhas } = dre({ vendas: [ap("d1"), ap("d2"), venda({ produto_id: "sumiu", produtos: null, observacoes: "Fone X [forma:Carnê]" })] }).produtos;
  assert.deepEqual(linhas.map((l) => [l.nome, l.unidades]), [["Apple iPhone 13", 2], ["Fone X", 1]]);
});

test("OS com saldo pendente: receita das peças na proporção do que entrou; mão de obra pode levar o desconto", () => {
  const os = ordem({ numero_os: "9", total: 200, avarias: { dados_pagamento: { entrada: 100, forma: "pix" }, produtos_utilizados: [{ id: "p", nome: "Tela", quantidade: 1, preco_total: 80, custo_unitario: 30 }] } });
  const d = dre({ ordens: [os], statusContaPorOS: new Map([["9", "pendente"]]) });
  assert.deepEqual(d.origens.map((o) => [o.origem, o.receita]), [["pecasOS", 40], ["servicosOS", 60]]);
  assert.equal(d.produtos.linhas[0].parcial, true);
});

test("custos adicionais da OS e receita lançada à mão entram em linhas próprias", () => {
  const os = ordem({ avarias: { custos_adicionais: [{ id: "1", tipo: "frete", valor: 25, repassar_cliente: true }, { id: "2", tipo: "brinde", valor: 5 }] } });
  const d = dre({ ordens: [os] }, NOV, 300);
  assert.deepEqual(d.origens.map((o) => [o.origem, o.receita, o.custo]), [["servicosOS", 200, 0], ["custosAdicionaisOS", 25, 30], ["outrasReceitas", 300, 0]]);
  assert.equal(d.custosRepassados, 25);
});

test(`período no dia de Brasília, com a máquina em ${process.env.TZ ?? "fuso local"}`, () => {
  const em = (data: string) => dre({ vendas: [venda({ data })] }).produtos.linhas.length;
  assert.equal(em("2026-12-01T01:30:00Z"), 1); // 30/11 22:30
  assert.equal(em("2026-12-01T03:00:00Z"), 0); // 01/12 00:00
  assert.equal(em("2026-11-01T02:59:59Z"), 0); // 31/10 23:59
  assert.equal(em("2026-11-01T03:00:00+00:00"), 1);
  const evolucao = montarEvolucaoMensal(dados({ vendas: [venda({ data: "2026-12-01T01:30:00Z" })] }), { operacionais: [{ data: "2026-11-01", valor: 5 }], taxasCartao: [], receitasManuais: [] }, NOV);
  assert.deepEqual(evolucao, [{ mes: "2026-11", receita: 30, custo: 15, lucro: 15 }]);
});

test("despesas por categoria e taxas por bandeira, da maior para a menor", () => {
  const d = montarDREDetalhe(montarLancamentos(dados({}), NOV), {
    receitaManual: 0,
    despesas: [{ categoria: "Luz", valor: 10 }, { categoria: "", valor: 50 }, { categoria: "Luz ", valor: 15 }, { categoria: null, valor: 1 }],
    taxas: [{ bandeira: "Visa", valor: 3 }, { bandeira: "Visa", valor: 4 }],
  });
  assert.deepEqual(d.despesas, [{ nome: null, quantidade: 2, valor: 51 }, { nome: "Luz", quantidade: 2, valor: 25 }]);
  assert.deepEqual(d.taxas, [{ nome: "Visa", quantidade: 2, valor: 7 }]);
});

test("textos do DRE: mesmas chaves e variáveis em pt-BR e es, plural completo", () => {
  type Arvore = { [k: string]: string | Arvore };
  const folhas = (o: Arvore, p = ""): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[p + k, v] as [string, string]] : folhas(v, `${p}${k}.`)));
  const pt = new Map(folhas(ptBR.dre)), esp = new Map(folhas(es.dre as Arvore));
  assert.deepEqual([...esp.keys()], [...pt.keys()]);
  const variaveis = (t: string) => [...t.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
  for (const [k, v] of esp) {
    assert.ok(v.trim(), k);
    assert.deepEqual(variaveis(v), variaveis(pt.get(k)!), k);
    if (k.endsWith("_one")) for (const f of ["_zero", "_other"]) assert.ok(pt.has(k.replace("_one", f)), k);
  }
});
