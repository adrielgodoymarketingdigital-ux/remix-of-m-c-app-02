/** PDF A4 (texto de verdade, não imagem) do Relatório do dia. */
import jsPDF from "jspdf";
import autoTable, { type RowInput } from "jspdf-autotable";
import { colunasDaLista, type ColunaLista, type DocumentoRelatorio } from "./documento";

const MARGEM = 14;
const PRETO: [number, number, number] = [20, 20, 20];
const CINZA: [number, number, number] = [90, 90, 90];
/** Larguras em mm; descrição e pagamento dividem o que sobra. */
const LARGURA: Partial<Record<ColunaLista, number>> = { hora: 14, forma: 46, quem: 32, valor: 28 };

/** A fonte padrão do PDF só tem os caracteres ocidentais: emoji viraria lixo. O espaço do Intl vira espaço comum. */
const limpar = (t: string) => t.replace(/[\u00a0\u202f]/g, " ").replace(/[^\u0020-\u007e\u00a1-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, "").trim();

export function criarPDFRelatorioDoDia(d: DocumentoRelatorio, pagina: (n: number, total: number) => string): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const largura = doc.internal.pageSize.getWidth(), altura = doc.internal.pageSize.getHeight();
  const util = largura - MARGEM * 2;
  let y = MARGEM + 4;

  const texto = (t: string, x: number, tamanho: number, o: { negrito?: boolean; cor?: [number, number, number]; direita?: boolean; max?: number } = {}) => {
    doc.setFont("helvetica", o.negrito ? "bold" : "normal").setFontSize(tamanho).setTextColor(...(o.cor ?? PRETO));
    const linhas: string[] = doc.splitTextToSize(limpar(t), o.max ?? util);
    doc.text(linhas, x, y, { align: o.direita ? "right" : "left" });
    return linhas.length * tamanho * 0.42;
  };
  /** Nova página se não couber. */
  const garantir = (mm: number) => { if (y + mm > altura - 18) { doc.addPage(); y = MARGEM + 4; } };
  const paragrafo = (t: string, tamanho = 9, cor = CINZA) => { garantir(8); y += texto(t, MARGEM, tamanho, { cor }) + 1.5; };
  const titulo = (t: string) => { garantir(24); y += 5; texto(t, MARGEM, 12, { negrito: true }); y += 2.5; };
  const tabela = (corpo: RowInput[], o: { cabeca?: string[]; larguras?: Record<number, number>; ultima: number }) => {
    autoTable(doc, {
      startY: y,
      head: o.cabeca ? [o.cabeca.map(limpar)] : undefined,
      body: corpo,
      theme: "plain",
      margin: { left: MARGEM, right: MARGEM, top: MARGEM, bottom: 18 },
      rowPageBreak: "avoid",
      styles: { fontSize: 9.5, cellPadding: 1.5, textColor: PRETO, lineColor: [205, 205, 205], lineWidth: { bottom: 0.15 }, overflow: "linebreak" },
      headStyles: { fontStyle: "bold", fillColor: [236, 236, 236], fontSize: 9 },
      columnStyles: Object.fromEntries(Object.entries(o.larguras ?? {}).map(([i, w]) => [i, { cellWidth: w }])),
      didParseCell: (c) => { if (c.column.index >= o.ultima) c.cell.styles.halign = "right"; },
    });
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;
  };
  const negrito = (celulas: string[], ultima: number): RowInput =>
    celulas.map((c, i) => ({ content: limpar(c), styles: { fontStyle: "bold" as const, fillColor: [246, 246, 246] as [number, number, number], halign: i >= ultima ? "right" as const : "left" as const } }));

  // Cabeçalho: loja, dia e quem gerou.
  texto(d.loja, largura - MARGEM, 11, { negrito: true, direita: true, max: 85 });
  y += texto(d.titulo, MARGEM, 17, { negrito: true, max: 90 });
  texto(d.gerado, largura - MARGEM, 8.5, { cor: CINZA, direita: true, max: 95 });
  y += texto(d.dia, MARGEM, 11, { max: 85 }) + 1;
  doc.setDrawColor(...PRETO).setLineWidth(0.5).line(MARGEM, y, largura - MARGEM, y);
  y += 5;

  const vao = 3, w = (util - vao * (d.cartoes.length - 1)) / d.cartoes.length, topo = y;
  d.cartoes.forEach((c, i) => {
    const x = MARGEM + i * (w + vao);
    doc.setDrawColor(150, 150, 150).setLineWidth(0.3).roundedRect(x, topo, w, 23, 1.5, 1.5);
    y = topo + 5.5; texto(c.rotulo, x + 3, 9, { cor: CINZA, max: w - 6 });
    y = topo + 12; texto(c.valor, x + 3, 13, { negrito: true, max: w - 6 });
    y = topo + 17; texto(c.ajuda, x + 3, 7.5, { cor: CINZA, max: w - 6 });
  });
  y = topo + 26;

  titulo(d.conferir.titulo);
  y += 3;
  if (!d.conferir.itens.length) paragrafo(d.conferir.vazio, 10, PRETO);
  for (const i of d.conferir.itens) {
    garantir(12);
    // Quadradinho para marcar à caneta.
    doc.setDrawColor(...PRETO).setLineWidth(0.3).rect(MARGEM, y - 3, 3.4, 3.4);
    y += texto(i.texto, MARGEM + 6, 10, { max: util - 6 }) + 1.8;
  }

  for (const s of d.secoes) {
    titulo(s.titulo);
    if (s.tipo === "quadro") {
      tabela([...s.linhas.map((l) => l.map(limpar)), negrito(s.total, 1)], { cabeca: s.colunas, ultima: 1 });
    } else if (s.tipo === "caixa") {
      if (!s.caixas.length) { y += 3; paragrafo(s.vazio, 10, PRETO); }
      for (const c of s.caixas) {
        garantir(55);
        y += 3; paragrafo(c.titulo);
        const pares = (l: { rotulo: string; valor: string }[]) => l.map((p) => [limpar(p.rotulo), limpar(p.valor)]);
        y -= 2;
        tabela([...pares(c.linhas), negrito([c.esperado.rotulo, c.esperado.valor], 1), ...pares(c.fechamento)], { ultima: 1 });
        for (const n of c.notas) { y += 1.5; paragrafo(n); }
      }
    } else if (!s.linhas.length) {
      y += 3; paragrafo(s.vazio ?? "", 10, PRETO);
    } else {
      const colunas = colunasDaLista(s.linhas), ultima = colunas.length - 1;
      tabela(
        [...s.linhas.map((l) => colunas.map((c) => limpar(l[c] ?? ""))), negrito([d.colunas.total, ...Array<string>(ultima - 1).fill(""), s.total], ultima)],
        { cabeca: colunas.map((c) => d.colunas[c]), ultima, larguras: Object.fromEntries(colunas.flatMap((c, i) => (LARGURA[c] ? [[i, LARGURA[c]!]] : []))) },
      );
      if (s.nota) { y += 1.5; paragrafo(s.nota); }
    }
  }
  y += 4; paragrafo(d.rodapeQuem, 8.5);

  const total = doc.getNumberOfPages();
  for (let n = 1; n <= total; n++) {
    doc.setPage(n);
    y = altura - 9;
    texto(`${d.loja ? `${d.loja} - ` : ""}${d.dia}`, MARGEM, 8, { cor: CINZA, max: 130 });
    texto(pagina(n, total), largura - MARGEM, 8, { cor: CINZA, direita: true });
  }
  return doc;
}
