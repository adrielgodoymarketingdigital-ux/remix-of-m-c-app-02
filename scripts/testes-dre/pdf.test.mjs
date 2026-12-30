// TZ=America/Sao_Paulo node --test scripts/testes-dre/pdf.test.mjs
// Gera os PDFs de verdade com dados fictícios e confere o texto. SAIDA=<pasta> guarda os arquivos.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { carregarHooks, carregarPDF, lojaSorteada, simular } from "./apoio.mjs";
import { lojaExemplo } from "./exemplo.mjs";

console.warn = () => {};
const [{ depois }, { montarDREPDF, i18n }] = await Promise.all([carregarHooks(), carregarPDF()]);
const LOJA = { nome_loja: "Loja Exemplo", cnpj: "11222333000181", whatsapp: "11999990000", email: "loja@exemplo.test" };
const NOV = { dataInicio: "2026-11-01", dataFim: "2026-11-30" };

async function gerar(nome, tabelas, { idioma = "pt-BR", filtros = NOV, movimentos = null, mudar = {} } = {}) {
  await i18n.changeLanguage(idioma);
  simular(tabelas);
  const { resumo, evolucao, ...resto } = await depois().carregarDRE(filtros);
  const dados = { ...resumo, ...resto, evolucaoMensal: evolucao, movimentos, ...mudar };
  const doc = await montarDREPDF(dados, LOJA, "Novembro de 2026");
  if (process.env.SAIDA) { mkdirSync(process.env.SAIDA, { recursive: true }); writeFileSync(join(process.env.SAIDA, `${nome}.pdf`), Buffer.from(doc.output("arraybuffer"))); }
  // Texto e posição de cada trecho, por página (o jsPDF daqui não comprime o conteúdo).
  const paginas = doc.internal.pages.slice(1).map((linhas) => linhas.join("\n"));
  const texto = paginas.map((p) => [...p.matchAll(/\((.*?)(?<!\\)\) Tj/gs)].map((m) => m[1].replace(/\\([()\\])/g, "$1").replace(/\u00a0/g, " ")));
  return { doc, dados, paginas: texto, tudo: texto.flat().join("\n"), medidas: paginas.map((_, i) => { doc.setPage(i + 1); return [Math.round(doc.internal.pageSize.getWidth()), Math.round(doc.internal.pageSize.getHeight())]; }) };
}
const reais = (t) => Number(t.replace(/[^\d,-]/g, "").replace(",", "."));
/** Valor logo depois do rótulo. */
const depoisDe = (lista, rotulo) => reais(lista[lista.indexOf(rotulo) + 1]);

test("exemplo em português: seções, aviso no topo e conta que fecha linha a linha", async () => {
  const movimentos = { rendimento: 32.5, aplicado: 1000, resgatado: 0, retirado: 1500 };
  const { paginas, tudo, medidas, dados } = await gerar("dre-pt", lojaExemplo(), { movimentos });
  assert.deepEqual([medidas[0], medidas.at(-1)], [[210, 297], [297, 210]]);
  const p1 = paginas[0], posicao = (x) => p1.findIndex((l) => l.includes(x));
  assert.ok(posicao("custo não informado") > 0 && posicao("custo não informado") < posicao("RECEITA TOTAL"), "aviso antes dos cartões");
  const v = (r) => depoisDe(p1, r);
  const fecha = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} x ${b}`);
  fecha(v("(+) Receita Total") - v("(-) Custo de Produtos/Serviços") - v("(-) Taxas de Cartão"), v("(=) Lucro Bruto"));
  fecha(v("(=) Lucro Bruto") - v("(-) Custos Operacionais"), v("(=) Lucro Líquido"));
  assert.equal(p1.filter((l) => l === "(-) Taxas de Cartão").length, 1);
  fecha(v("(-) Custo de Produtos/Serviços") + v("(-) Taxas de Cartão"), dados.custoTotal);
  fecha(depoisDe(paginas.flat(), "Total (antes das taxas de cartão)"), v("(+) Receita Total"));
  for (const s of ["PDV: produtos", "PDV: aparelhos", "Vendas avulsas", "Peças e produtos usados em OS", "Serviços de OS (mão de obra)", "Outras receitas", "Custos operacionais por categoria", "Taxas de cartão por bandeira", "Movimentos financeiros (não entram no lucro)", "Evolução Mensal", "Lucro por produto", "Fora dos totais deste relatório", "Tela Moto G22 (peça)"]) assert.ok(tudo.includes(s), s);
  assert.ok(tudo.includes("(1) Custo calculado com o custo atual do produto"));
  // Item sem custo: "não informado" e traços, nunca 100%.
  const cabo = paginas.flat().indexOf("Cabo USB-C");
  assert.deepEqual(paginas.flat().slice(cabo + 3, cabo + 7), ["não informado", "-", "-", "-"]);
  assert.ok(!tudo.includes("100,0%") && !tudo.includes("-R$ 0,00"));
  assert.ok(!/dre\.|undefined|NaN|\{\{/.test(tudo));
});

test("exemplo em espanhol: tudo traduzido", async () => {
  const { tudo } = await gerar("dre-es", lojaExemplo(), { idioma: "es", movimentos: { rendimento: 1, aplicado: 1, resgatado: 1, retirado: 1 }, mudar: { avulsasDeTodasAsLojas: true } });
  for (const s of ["Ganancia por producto", "(=) Ganancia neta", "Punto de venta: equipos", "no informado", "Nov/2026", "Movimientos financieros", "Generado el"]) assert.ok(tudo.includes(s), s);
  assert.ok(!/Receita|Lucro|Custo|não|Gerado|Descrição|Peças|Serviços|undefined|\{\{/.test(tudo.replaceAll("não informado", "X").replace("Sem categoria", "")), tudo.match(/.*(Receita|Lucro|Custo|não|Gerado|Descrição|Peças|Serviços).*/)?.[0]);
});

test("mais de 1000 itens: nenhum some, cabeçalho em toda página e nada em cima do rodapé", async () => {
  const produtos = Array.from({ length: 1250 }, (_, i) => ({ id: `p${i}`, nome: `Item simulado ${String(i).padStart(4, "0")}`, custo: 5 }));
  const vendas = produtos.map((p, i) => ({ id: `v${String(i).padStart(5, "0")}`, user_id: "eu", empresa_id: null, cancelada: false, tipo: "produto", produto_id: p.id, produtos: p, quantidade: 1, total: 10 + (i % 90), custo_unitario: i % 7 ? 5 : 0, forma_pagamento: "pix", recebido: true, data: "2026-11-10T15:00:00Z" }));
  const { paginas, tudo, doc, dados } = await gerar("dre-longo", { vendas: vendas.map((v) => (v.custo_unitario ? v : { ...v, produtos: { ...v.produtos, custo: 0 } })) });
  assert.equal(dados.detalhe.produtos.linhas.length, 1250);
  for (const p of produtos) assert.ok(tudo.includes(p.nome), p.nome);
  const doDetalhe = paginas.slice(1).filter((p) => p.some((l) => l.startsWith("Item simulado")));
  assert.ok(doDetalhe.length > 20);
  for (const p of doDetalhe) assert.ok(p.includes("Custo unit."), "cabeçalho repetido");
  for (const pagina of doc.internal.pages.slice(2)) {
    const alturas = [...pagina.join("\n").matchAll(/(?:^|\n)[\d.]+ ([\d.]+) Td\n\(Item simulado/g)].map((m) => Number(m[1]) / doc.internal.scaleFactor);
    for (const y of alturas) assert.ok(y > 17, `linha a ${y} mm do fim da página`);
  }
});

test("período sem nada: sai o PDF zerado, sem aviso nem erro; prejuízo sai negativo", async () => {
  const vazio = await gerar("dre-vazio", {});
  assert.ok(vazio.tudo.includes("Nenhum produto vendido no período") && !vazio.tudo.includes("Atenção"));
  const perda = lojaExemplo();
  perda.contas.push({ id: "z", user_id: "eu", empresa_id: null, os_numero: null, tipo: "pagar", status: "pago", nome: "Reforma", descricao: "", categoria: "Reforma", valor: 90_000, data: "2026-11-20", data_pagamento: null });
  const { paginas } = await gerar("dre-prejuizo", perda);
  assert.ok(depoisDe(paginas[0], "(=) Lucro Líquido") < 0);
});

test("lojas sorteadas: sempre gera, nos dois idiomas", async () => {
  for (let s = 1; s <= 12; s++) {
    const { tudo } = await gerar(`sorteio`, lojaSorteada(s), { idioma: s % 2 ? "es" : "pt-BR", filtros: s % 3 ? NOV : { dataInicio: "", dataFim: "" } });
    assert.ok(!/undefined|NaN|Infinity|\{\{/.test(tudo));
  }
});
