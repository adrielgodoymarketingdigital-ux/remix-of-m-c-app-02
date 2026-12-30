import type jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { adicionarTituloSecao, formatCurrencyPDF } from "@/lib/pdfHelpers";
import type { TotaisMovimentos } from "@/lib/financeiro/movimentosDono";

const MARGEM = 15;
/** Título + cabeçalho + 4 linhas, em mm: se não couber, começa em outra página. */
const ALTURA = 55;

const TEXTOS_PT_BR = {
  titulo: "Movimentos financeiros (não entram no lucro)",
  descricao: "Descrição",
  valor: "Valor (R$)",
  rendimento: "Receita financeira (rendimento)",
  aplicado: "Aplicado",
  resgatado: "Resgatado",
  retirado: "Retirado pelo dono",
};
export type TextosMovimentosPDF = typeof TEXTOS_PT_BR;

/**
 * Bloco "Movimentos financeiros" dos PDFs, depois do resultado e fora dele. Em
 * português, salvo no DRE, que passa os textos no idioma da conta. Devolve o próximo y.
 */
export function adicionarMovimentosFinanceirosPDF(doc: jsPDF, y: number, m: TotaisMovimentos, textos: TextosMovimentosPDF = TEXTOS_PT_BR): number {
  if (y > doc.internal.pageSize.getHeight() - ALTURA - MARGEM) {
    doc.addPage();
    y = 20;
  }
  y = adicionarTituloSecao(doc, y, textos.titulo);
  autoTable(doc, {
    startY: y,
    head: [[textos.descricao, textos.valor]],
    body: [
      [textos.rendimento, formatCurrencyPDF(m.rendimento)],
      [textos.aplicado, formatCurrencyPDF(m.aplicado)],
      [textos.resgatado, formatCurrencyPDF(m.resgatado)],
      [textos.retirado, formatCurrencyPDF(m.retirado)],
    ],
    margin: { left: MARGEM, right: MARGEM },
    styles: { fontSize: 8.5, cellPadding: 3 },
    headStyles: { fillColor: [40, 40, 40], textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: "auto" }, 1: { cellWidth: 45, halign: "right" } },
  });
  return (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
}
