import jsPDF from "jspdf";
import autoTable, { type CellHookData, type UserOptions } from "jspdf-autotable";
import type { DREDetalhe, LinhaProduto, LinhaValor, TabelaProdutos } from "@/lib/financeiro/dreDetalhado.core";
import type { TotaisMovimentos } from "@/lib/financeiro/movimentosDono";
import { adicionarMovimentosFinanceirosPDF } from "@/lib/financeiro/movimentosPdf";
import i18n from "@/lib/i18n/instancia";
import {
  adicionarCabecalhoPDF,
  adicionarCardsPDF,
  adicionarRodapePDF,
  adicionarTituloSecao,
  formatCurrencyPDF,
} from "@/lib/pdfHelpers";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";
import type { EvolucaoMensal } from "@/types/relatorio";

export interface DREExportData {
  receitaTotal: number;
  /** Produtos e serviços JÁ com as taxas de cartão somadas (calcularResumo). */
  custoTotal: number;
  lucroTotal: number;
  custoOperacional: number;
  lucroLiquido: number;
  taxasCartao: number;
  margemLucroMedia: number;
  evolucaoMensal: EvolucaoMensal[];
  /** Só com movimento no período; sem isto o bloco não sai. */
  movimentos?: TotaisMovimentos | null;
  detalhe: DREDetalhe;
  avulsasDeTodasAsLojas: boolean;
  contasSemCategoria: { quantidade: number; valor: number };
}

type Cor = [number, number, number];
type Celulas = string[];

const MARGEM = 15;
/** Livre no pé da página: a linha do rodapé fica a 16 mm da borda. */
const RODAPE = 20;
const VERDE: Cor = [20, 130, 60];
const VERMELHO: Cor = [180, 40, 40];
const AMBAR: Cor = [150, 90, 0];
const CINZA: Cor = [110, 110, 110];

const t = (chave: string, valores?: Record<string, unknown>) => i18n.t(`dre.${chave}`, { ns: "financeiro", ...valores });
/** Arredonda antes de formatar: resto de soma de centavos não pode virar "-R$ 0,00". */
const moeda = (v: number) => formatCurrencyPDF(Math.round(v * 100) / 100 || 0);
const porcento = (v: number | null) => (v === null ? "-" : `${v.toFixed(1).replace(".", ",")}%`);
const corDo = (valor: number | null): Cor | null => (valor === null ? null : valor < -0.004 ? VERMELHO : valor > 0.004 ? VERDE : null);
const alturaDaPagina = (doc: jsPDF) => doc.internal.pageSize.getHeight();
const depoisDaTabela = (doc: jsPDF) => (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

/** Garante `altura` mm livres; se não couber, começa outra página na mesma orientação. */
function caber(doc: jsPDF, y: number, altura: number): number {
  if (y + altura <= alturaDaPagina(doc) - RODAPE) return y;
  doc.addPage();
  return 20;
}

interface OpcoesTabela {
  y: number;
  cabecalho: Celulas;
  linhas: Celulas[];
  /** Linhas em negrito, com fundo (totais). */
  destaques?: number[];
  larguras: (number | "auto")[];
  /** Colunas de texto; as demais são números e ficam à direita. */
  colunasTexto?: number[];
  /** Cor do texto de uma célula do corpo. */
  cor?: (linha: number, coluna: number) => Cor | null;
  extras?: UserOptions;
}

/** Tabela padrão do DRE: repete o cabeçalho a cada página e nunca parte uma linha ao meio. */
function tabela(doc: jsPDF, { y, cabecalho, linhas, destaques = [], larguras, colunasTexto = [0], cor, extras }: OpcoesTabela): number {
  const total = new Set(destaques);
  autoTable(doc, {
    startY: y,
    head: [cabecalho],
    body: linhas,
    margin: { left: MARGEM, right: MARGEM, top: 18, bottom: RODAPE },
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: { fontSize: 8.5, cellPadding: 2.4, textColor: [50, 50, 50] },
    headStyles: { fillColor: [40, 40, 40], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [250, 250, 252] },
    columnStyles: Object.fromEntries(larguras.map((cellWidth, i) => [i, { cellWidth }])),
    didParseCell: (c: CellHookData) => {
      if (!colunasTexto.includes(c.column.index)) c.cell.styles.halign = "right";
      if (c.section !== "body") return;
      if (total.has(c.row.index)) {
        c.cell.styles.fontStyle = "bold";
        c.cell.styles.fillColor = [236, 239, 243];
      }
      const corDaCelula = cor?.(c.row.index, c.column.index);
      if (corDaCelula) c.cell.styles.textColor = corDaCelula;
    },
    ...extras,
  });
  return depoisDaTabela(doc);
}

/** Notas pequenas embaixo de uma tabela, quebrando linha e página. */
function notas(doc: jsPDF, y: number, textos: string[], cor: Cor = CINZA): number {
  const largura = doc.internal.pageSize.getWidth() - MARGEM * 2;
  for (const texto of textos) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    const linhas: string[] = doc.splitTextToSize(texto, largura);
    y = caber(doc, y, linhas.length * 3.4);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...cor);
    doc.text(linhas, MARGEM, y);
    y += linhas.length * 3.4 + 0.8;
  }
  return y;
}

function avisoSemCusto(doc: jsPDF, y: number, detalhe: DREDetalhe): number {
  const { itens, receita } = detalhe.produtos.semCusto;
  if (itens === 0) return y;
  const larguraPagina = doc.internal.pageSize.getWidth() - MARGEM * 2;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const linhas: string[] = doc.splitTextToSize(`${t("aviso.itens", { count: itens, receita: moeda(receita) })} ${t("aviso.efeito")}`, larguraPagina - 10);
  const altura = 10 + linhas.length * 3.8;
  doc.setFillColor(255, 246, 224);
  doc.roundedRect(MARGEM, y, larguraPagina, altura, 2, 2, "F");
  doc.setFillColor(...AMBAR);
  doc.rect(MARGEM, y + 2, 1.5, altura - 4, "F");
  doc.setTextColor(...AMBAR);
  doc.setFont("helvetica", "bold");
  doc.text(t("aviso.titulo"), MARGEM + 5, y + 6);
  doc.setFont("helvetica", "normal");
  doc.text(linhas, MARGEM + 5, y + 10.5);
  return y + altura + 5;
}

function demonstracao(doc: jsPDF, y: number, d: DREExportData): number {
  y = adicionarTituloSecao(doc, y, t("demonstracao.titulo"));
  const margemLiquida = d.receitaTotal > 0 ? (d.lucroLiquido / d.receitaTotal) * 100 : null;
  return tabela(doc, {
    y,
    cabecalho: [t("demonstracao.descricao"), t("demonstracao.valor"), t("demonstracao.margem")],
    linhas: [
      [t("demonstracao.receita"), moeda(d.receitaTotal), ""],
      // custoTotal já traz as taxas: aqui cada valor aparece uma vez e a conta fecha linha a linha.
      [t("demonstracao.custo"), moeda(d.custoTotal - d.taxasCartao), ""],
      [t("demonstracao.taxas"), moeda(d.taxasCartao), ""],
      [t("demonstracao.bruto"), moeda(d.lucroTotal), porcento(d.margemLucroMedia)],
      [t("demonstracao.operacional"), moeda(d.custoOperacional), ""],
      [t("demonstracao.liquido"), moeda(d.lucroLiquido), porcento(margemLiquida)],
    ],
    destaques: [3, 5],
    larguras: ["auto", 40, 25],
    cor: (linha, coluna) => (coluna === 0 ? null : linha === 3 ? corDo(d.lucroTotal) : linha === 5 ? corDo(d.lucroLiquido) : null),
  }) + 9;
}

function porOrigem(doc: jsPDF, y: number, { origens, totalOrigens, custosRepassados }: DREDetalhe): number {
  if (origens.length === 0) return y;
  y = adicionarTituloSecao(doc, caber(doc, y, 40), t("origens.titulo"));
  const linhas = [
    ...origens.map((o) => ({ nome: t(`origens.${o.origem}`), ...o })),
    { nome: t("origens.total"), ...totalOrigens },
  ];
  y = tabela(doc, {
    y,
    cabecalho: [t("origens.origem"), t("origens.receita"), t("origens.custo"), t("origens.resultado")],
    linhas: linhas.map((l) => [l.nome, moeda(l.receita), moeda(l.custo), moeda(l.lucro)]),
    destaques: [linhas.length - 1],
    larguras: ["auto", 34, 34, 34],
    cor: (linha, coluna) => (coluna === 3 ? corDo(linhas[linha].lucro) : null),
  }) + 4;
  const textos: string[] = [];
  if (origens.some((o) => o.origem === "servicosOS")) textos.push(t("origens.notaServicos"));
  if (custosRepassados > 0) textos.push(t("origens.notaRepasse", { valor: moeda(custosRepassados) }));
  return notas(doc, y, textos) + 5;
}

function porNome(doc: jsPDF, y: number, secao: "taxas" | "despesas", coluna: string, itens: LinhaValor[]): number {
  if (itens.length === 0) return y;
  y = adicionarTituloSecao(doc, caber(doc, y, 32), t(`${secao}.titulo`));
  const total = itens.reduce((s, i) => ({ quantidade: s.quantidade + i.quantidade, valor: s.valor + i.valor }), { quantidade: 0, valor: 0 });
  // "Não identificada" é o texto que calcularTaxasCartao usa quando a descrição não traz a bandeira.
  const nome = (n: string | null) => (n === null || n === "Não identificada" ? t(`${secao}.semNome`) : n);
  return tabela(doc, {
    y,
    cabecalho: [t(`${secao}.${coluna}`), t(`${secao}.quantidade`), t(`${secao}.valor`)],
    linhas: [...itens.map((i) => [nome(i.nome), String(i.quantidade), moeda(i.valor)]), [t(`${secao}.total`), String(total.quantidade), moeda(total.valor)]],
    destaques: [itens.length],
    larguras: ["auto", 30, 40],
  }) + 9;
}

function evolucao(doc: jsPDF, y: number, d: DREExportData): number {
  if (d.evolucaoMensal.length === 0) return y;
  y = adicionarTituloSecao(doc, caber(doc, y, 38), t("evolucao.titulo"));
  const nomeDoMes = new Intl.DateTimeFormat(i18n.language, { month: "short", timeZone: "UTC" });
  const rotulo = (mes: string) => {
    const curto = nomeDoMes.format(new Date(`${mes}-15T12:00:00Z`)).replace(".", "");
    return `${curto.charAt(0).toUpperCase()}${curto.slice(1)}/${mes.slice(0, 4)}`;
  };
  const total = d.evolucaoMensal.reduce((s, m) => ({ receita: s.receita + m.receita, custo: s.custo + m.custo, lucro: s.lucro + m.lucro }), { receita: 0, custo: 0, lucro: 0 });
  const linhas = [...d.evolucaoMensal.map((m) => ({ nome: rotulo(m.mes), ...m })), { nome: t("evolucao.total"), ...total }];
  y = tabela(doc, {
    y,
    cabecalho: ["mes", "receita", "custo", "lucro", "margem"].map((c) => t(`evolucao.${c}`)),
    linhas: linhas.map((l) => [l.nome, moeda(l.receita), moeda(l.custo), moeda(l.lucro), porcento(l.receita > 0 ? (l.lucro / l.receita) * 100 : null)]),
    destaques: [linhas.length - 1],
    larguras: ["auto", 38, 38, 38, 24],
    cor: (linha, coluna) => (coluna === 3 ? corDo(linhas[linha].lucro) : null),
  }) + 4;
  const receita = total.receita - d.receitaTotal, lucro = total.lucro - d.lucroLiquido;
  const textos = [t("evolucao.nota")];
  if (Math.abs(receita) >= 0.01 || Math.abs(lucro) >= 0.01) textos.push(t("evolucao.diferenca", { receita: moeda(receita), lucro: moeda(lucro) }));
  return notas(doc, y, textos) + 5;
}

function tabelaProdutos(doc: jsPDF, y: number, { linhas, total, comCusto, semCusto }: TabelaProdutos): number {
  const marcas = (l: LinhaProduto) => `${l.custoAtual ? " (1)" : ""}${l.parcial ? " (2)" : ""}`;
  const numero = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const totais = [{ nome: t("produtos.total", { count: total.itens }), ...total }];
  // Com e sem custo só fazem sentido quando há os dois.
  if (semCusto.itens > 0 && comCusto.itens > 0) totais.push({ nome: t("produtos.totalComCusto", { itens: comCusto.itens }), ...comCusto });
  const corpo = [
    ...linhas.map((l) => [
      l.nome + marcas(l),
      numero(l.unidades),
      moeda(l.receita),
      l.lucro === null ? t("produtos.semCusto") : l.custoUnitario === null ? "-" : moeda(l.custoUnitario),
      l.lucro === null ? "-" : moeda(l.custo),
      l.lucro === null ? "-" : moeda(l.lucro),
      porcento(l.margem),
    ]),
    ...totais.map((l) => [l.nome, numero(l.unidades), moeda(l.receita), "", moeda(l.custo), moeda(l.lucro), porcento(l.margem)]),
  ];
  if (semCusto.itens > 0) {
    corpo.push([t("produtos.totalSemCusto", { itens: semCusto.itens }), numero(semCusto.unidades), moeda(semCusto.receita), t("produtos.semCusto"), "-", "-", "-"]);
  }
  const todas = [...linhas, ...totais];
  return tabela(doc, {
    y,
    cabecalho: ["produto", "unidades", "receita", "custoUnitario", "custoTotal", "lucro", "margem"].map((c) => t(`produtos.${c}`)),
    linhas: corpo,
    destaques: corpo.map((_, i) => i).slice(linhas.length),
    larguras: ["auto", 20, 34, 34, 34, 34, 22],
    cor: (linha, coluna) => {
      const l = todas[linha];
      if (!l || l.lucro === null) return coluna === 3 ? AMBAR : null;
      return coluna === 5 ? corDo(l.lucro) : null;
    },
    extras: { styles: { fontSize: 8, cellPadding: 2, textColor: [50, 50, 50], overflow: "linebreak" } },
  }) + 4;
}

const usaNota = (tabelas: TabelaProdutos[], marca: "custoAtual" | "parcial") => tabelas.some((x) => x.linhas.some((l) => l[marca]));

function produtos(doc: jsPDF, y: number, { produtos: vendidos, servicosComCustoAtual }: DREDetalhe): number {
  y = adicionarTituloSecao(doc, y, t("produtos.titulo"));
  if (vendidos.linhas.length === 0) return notas(doc, y, [t("produtos.vazio")]) + 5;
  y = tabelaProdutos(doc, y, vendidos);
  const textos = [t("produtos.notaUnitario")];
  if (vendidos.semCusto.itens > 0) textos.push(t("produtos.notaSemCusto"));
  if (usaNota([vendidos], "custoAtual")) textos.push(t("produtos.notaCustoAtual"));
  if (usaNota([vendidos], "parcial")) textos.push(t("produtos.notaParcial"));
  if (servicosComCustoAtual > 0) textos.push(t("produtos.notaServicos", { count: servicosComCustoAtual }));
  return notas(doc, y, textos) + 5;
}

/** O que existe no período e não entra nos totais: dito às claras, nunca escondido. */
function foraDosTotais(doc: jsPDF, y: number, d: DREExportData): number {
  const { pecasPdv, custoNaoConfirmado } = d.detalhe;
  const avisos: string[] = [];
  if (custoNaoConfirmado.quantidade > 0) avisos.push(t("fora.naoConfirmado", { count: custoNaoConfirmado.quantidade, valor: moeda(custoNaoConfirmado.receita) }));
  if (d.contasSemCategoria.quantidade > 0) avisos.push(t("fora.semCategoria", { count: d.contasSemCategoria.quantidade, valor: moeda(d.contasSemCategoria.valor) }));
  if (pecasPdv.linhas.length > 0 || avisos.length > 0) {
    y = adicionarTituloSecao(doc, caber(doc, y, 35), t("fora.titulo"));
    y = notas(doc, y, avisos, AMBAR) + (avisos.length ? 3 : 0);
    if (pecasPdv.linhas.length > 0) {
      y = notas(doc, caber(doc, y, 30), [`${t("fora.pecas")}. ${t("fora.pecasExplicacao")}`], AMBAR) + 1;
      y = tabelaProdutos(doc, y, pecasPdv);
      const textos: string[] = [];
      if (usaNota([pecasPdv], "custoAtual")) textos.push(t("produtos.notaCustoAtual"));
      if (usaNota([pecasPdv], "parcial")) textos.push(t("produtos.notaParcial"));
      y = notas(doc, y, textos);
    }
  }
  return d.avulsasDeTodasAsLojas ? notas(doc, y + 2, [t("fora.avulsasLojas")], AMBAR) : y;
}

/** Resumo em retrato e, a partir de uma página nova, o detalhe por produto em paisagem. */
export async function montarDREPDF(dados: DREExportData, config: ConfiguracaoLoja | null, periodo: string): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  let y = await adicionarCabecalhoPDF(doc, config, t("titulo"), t("periodo", { periodo }));

  y = avisoSemCusto(doc, y, dados.detalhe);
  y = adicionarCardsPDF(doc, y, [
    { label: t("cartoes.receita"), value: moeda(dados.receitaTotal), sub: t("cartoes.receitaSub"), color: [40, 100, 210] },
    { label: t("cartoes.bruto"), value: moeda(dados.lucroTotal), sub: t("cartoes.brutoSub"), color: [30, 160, 80] },
    { label: t("cartoes.liquido"), value: moeda(dados.lucroLiquido), sub: t("cartoes.liquidoSub"), color: dados.lucroLiquido >= 0 ? [20, 140, 60] : [180, 40, 40] },
    { label: t("cartoes.margem"), value: porcento(dados.margemLucroMedia), sub: t("cartoes.margemSub"), color: [140, 80, 200] },
  ]);
  y = demonstracao(doc, y, dados);
  y = porOrigem(doc, y, dados.detalhe);
  y = porNome(doc, y, "taxas", "bandeira", dados.detalhe.taxas);
  y = porNome(doc, y, "despesas", "categoria", dados.detalhe.despesas);
  if (dados.movimentos) {
    const m = (chave: string) => i18n.t(`relatorio.${chave}`, { ns: "financeiro" });
    y = adicionarMovimentosFinanceirosPDF(doc, y, dados.movimentos, {
      titulo: t("movimentos.titulo"), descricao: t("movimentos.descricao"), valor: t("movimentos.valor"),
      rendimento: m("rendimento"), aplicado: m("aplicado"), resgatado: m("resgatado"), retirado: m("retirado"),
    });
  }
  evolucao(doc, y, dados);

  doc.addPage("a4", "landscape");
  y = produtos(doc, 20, dados.detalhe);
  foraDosTotais(doc, y, dados);

  adicionarRodapePDF(doc, config, {
    gerado: (data, hora) => t("rodape.gerado", { data, hora }),
    pagina: (atual, total) => t("rodape.pagina", { atual, total }),
  });
  return doc;
}
