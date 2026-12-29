import type jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { adicionarTituloSecao, formatCurrencyPDF } from "@/lib/pdfHelpers";
import type { TotaisMovimentos } from "@/lib/financeiro/movimentosDono";

const MARGEM = 15;
/** Título + cabeçalho + 4 linhas, em mm: se não couber, começa em outra página. */
const ALTURA = 55;

/**
 * Bloco "Movimentos financeiros" dos PDFs, depois do resultado e fora dele. Os
 * textos ficam em português como o resto desses PDFs. Devolve o próximo y.
 */
export function adicionarMovimentosFinanceirosPDF(doc: jsPDF, y: number, m: TotaisMovimentos): number {
  if (y > doc.internal.pageSize.getHeight() - ALTURA - MARGEM) {
    doc.addPage();
    y = 20;
  }
  y = adicionarTituloSecao(doc, y, "Movimentos financeiros (não entram no lucro)");
  autoTable(doc, {
    startY: y,
    head: [["Descrição", "Valor (R$)"]],
    body: [
      ["Receita financeira (rendimento)", formatCurrencyPDF(m.rendimento)],
      ["Aplicado", formatCurrencyPDF(m.aplicado)],
      ["Resgatado", formatCurrencyPDF(m.resgatado)],
      ["Retirado pelo dono", formatCurrencyPDF(m.retirado)],
    ],
    margin: { left: MARGEM, right: MARGEM },
    styles: { fontSize: 8.5, cellPadding: 3 },
    headStyles: { fillColor: [40, 40, 40], textColor: [255, 255, 255], fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: "auto" }, 1: { cellWidth: 45, halign: "right" } },
  });
  return (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
}
