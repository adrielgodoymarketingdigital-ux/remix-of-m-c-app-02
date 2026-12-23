/**
 * Medição SÍNCRONA (sem await) de documentos de impressão A4 num iframe
 * escondido, para escolher a compactação do recibo / termo de garantia de
 * dispositivo (lib/recibo/compactacaoReciboVendaA4). Síncrona de propósito:
 * no iOS pelo Safari o window.print() tem de sair no mesmo toque do usuário.
 *
 * O iframe tem a largura útil da folha; o documento é escrito com
 * document.write (sem script) e medido na hora. Imagem ainda não carregada
 * mede pela altura máxima do logo (para cima, nunca para baixo).
 * Qualquer erro = null (o chamador imprime o documento de sempre).
 */
import {
  CSS_COMPACTO_RECIBO_NOVO,
  CSS_FINAL_JUNTO_RECIBO_NOVO,
  LIMITE_UMA_FOLHA_HTML_MM,
  NIVEL_MAXIMO_COMPACTACAO,
  agruparGarantiaFinalReciboNovo,
  aplicarCompactacaoReciboDispositivoA4,
  cssMedicaoReciboNovo,
  decidirCompactacaoReciboNovo,
  decidirCompactacao,
  type NivelCompactacao,
} from "@/lib/recibo/compactacaoReciboVendaA4";
import {
  CLASSE_FINAL_JUNTO_LEGADO,
  agruparFinalReciboLegado,
  aplicarCompactacaoReciboLegadoA4,
  decidirCompactacaoReciboLegado,
  type LayoutReciboLegado,
} from "@/lib/recibo/compactacaoReciboVendaLegadoA4";
import { LIMITES_LOGO_MM } from "@/lib/recibo/cabecalhoRecibo";

export interface DocumentoMedicao {
  css: string;
  body: string;
}

export interface MedidaDocumento {
  /** Altura do conteúdo (mm). */
  alturaMm: number;
  /** Do topo do último `inicioFinal` ao fim do último `fimFinal` (mm); null = não há. */
  finalMm: number | null;
}

const MM_POR_PX = 25.4 / 96;

export function medirDocumentosA4(
  docs: readonly DocumentoMedicao[],
  opcoes: { larguraMm: number; inicioFinal: string; fimFinal: string; cssExtra?: string },
): MedidaDocumento[] | null {
  if (typeof document === "undefined" || !document.body) return null;
  let iframe: HTMLIFrameElement | null = null;
  try {
    iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${opcoes.larguraMm}mm;height:50px;border:0;visibility:hidden;pointer-events:none;`;
    document.body.appendChild(iframe);
    const d = iframe.contentDocument;
    if (!d) return null;
    const medidas: MedidaDocumento[] = [];
    for (const doc of docs) {
      d.open();
      d.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${doc.css}</style><style>${opcoes.cssExtra ?? ""}</style></head><body>${doc.body}</body></html>`);
      d.close();
      const corpo = d.body;
      if (!corpo) return null;
      const topo = corpo.getBoundingClientRect().top;
      let fundo = topo;
      for (const el of Array.from(corpo.children)) fundo = Math.max(fundo, el.getBoundingClientRect().bottom);
      const inicios = d.querySelectorAll(opcoes.inicioFinal);
      const fins = d.querySelectorAll(opcoes.fimFinal);
      const finalPx = inicios.length && fins.length
        ? fins[fins.length - 1].getBoundingClientRect().bottom - inicios[inicios.length - 1].getBoundingClientRect().top
        : null;
      medidas.push({ alturaMm: (fundo - topo) * MM_POR_PX, finalMm: finalPx === null ? null : finalPx * MM_POR_PX });
    }
    return medidas;
  } catch {
    return null;
  } finally {
    iframe?.remove();
  }
}

/**
 * HTML A4 antigo do recibo / termo de garantia de dispositivo
 * (DialogReimprimirReciboVenda): mede nos níveis 0 a 3 e devolve o CSS e o
 * corpo do primeiro que cabe numa folha; nem o 3 cabe = nível 0 com o último
 * termo + assinaturas num bloco só. Cabe sem compactar ou medição falhou =
 * o MESMO objeto recebido (HTML e CSS de sempre).
 */
export function compactarReciboDispositivoA4(doc: DocumentoMedicao): DocumentoMedicao {
  const niveis = Array.from({ length: NIVEL_MAXIMO_COMPACTACAO + 1 }, (_, n) =>
    aplicarCompactacaoReciboDispositivoA4(doc, { nivel: n as NivelCompactacao, agruparFinal: false, motivo: "compactado" }),
  );
  const medidas = medirDocumentosA4(niveis, {
    larguraMm: 186, // @page A4 com margem de 12 mm dos lados
    inicioFinal: ".recibo-print-termo-box",
    fimFinal: ".recibo-print-assinaturas",
    cssExtra: ".recibo-print-logo-chip img { height: 44px; }",
  });
  const decisao = decidirCompactacao(medidas ? { alturasPorNivel: medidas.map((m) => m.alturaMm), alturaFinalMm: medidas[0].finalMm } : null, LIMITE_UMA_FOLHA_HTML_MM);
  return aplicarCompactacaoReciboDispositivoA4(doc, decisao);
}

/**
 * Recibo novo em A4 (só Dispositivos): não cabendo numa folha, primeiro o
 * espaçamento menor (CSS_COMPACTO_RECIBO_NOVO); nem assim cabendo, a última
 * garantia + assinaturas + rodapé vão num bloco só (html com o envoltório +
 * css a acrescentar). Cabe ou medição falhou = html de sempre e css vazio.
 */
export function agruparFimReciboNovoA4(htmlRecibo: string, cssImpressao: string): { html: string; css: string } {
  const cssMedicao = cssMedicaoReciboNovo(cssImpressao);
  const medidas = medirDocumentosA4(
    [
      { css: cssMedicao, body: htmlRecibo },
      { css: cssMedicao + cssMedicaoReciboNovo(CSS_COMPACTO_RECIBO_NOVO), body: htmlRecibo },
    ],
    {
      larguraMm: 190, // @page A4 com margem de 10 mm
      inicioFinal: ".rvn-garantia",
      fimFinal: ".rvn-assinaturas, .rvn-rodape",
      cssExtra: ".rvn-cab-logo img { height: 52px; }",
    },
  );
  const decisao = decidirCompactacaoReciboNovo(medidas?.[0].alturaMm, medidas?.[1].alturaMm, medidas?.[0].finalMm);
  if (decisao.nivel > 0) return { html: htmlRecibo, css: CSS_COMPACTO_RECIBO_NOVO };
  if (!decisao.agruparFinal) return { html: htmlRecibo, css: "" };
  const html = agruparGarantiaFinalReciboNovo(htmlRecibo);
  return html === htmlRecibo ? { html, css: "" } : { html, css: CSS_FINAL_JUNTO_RECIBO_NOVO };
}

/**
 * Recibo de venda A4 LEGADO de Vendas (DialogReimpressaoRecibo) e do PDV
 * (DialogReciboPDV): mede nos níveis 0 a 3 (com o @media print valendo, como na
 * impressão) e devolve o CSS e o corpo do primeiro que cabe numa folha; nem o 3
 * cabe = nível 3 com o último termo (ou o total) + assinaturas num bloco só.
 * Cabe sem compactar ou medição falhou = o MESMO objeto recebido.
 */
export function compactarReciboVendaLegadoA4(layout: LayoutReciboLegado, doc: DocumentoMedicao): DocumentoMedicao {
  const niveis = Array.from({ length: NIVEL_MAXIMO_COMPACTACAO + 1 }, (_, n) => {
    const d = aplicarCompactacaoReciboLegadoA4(layout, doc, { nivel: n as NivelCompactacao, agruparFinal: false, motivo: "compactado" });
    // O envoltório do bloco final sem a regra de quebra não muda a altura: serve só para medir o bloco.
    return { css: cssMedicaoReciboNovo(d.css), body: agruparFinalReciboLegado(layout, d.body) };
  });
  const medidas = medirDocumentosA4(niveis, {
    larguraMm: 190, // @page A4 com margem de 10 mm
    inicioFinal: `.${CLASSE_FINAL_JUNTO_LEGADO}`,
    fimFinal: `.${CLASSE_FINAL_JUNTO_LEGADO}`,
    // Logo ainda não carregado mede pela altura máxima do A4 (para cima, nunca para baixo).
    cssExtra: `.recibo-cab-logo img { height: ${LIMITES_LOGO_MM.a4.alturaMm}mm; }`,
  });
  const decisao = decidirCompactacaoReciboLegado(
    medidas ? { alturasPorNivel: medidas.map((m) => m.alturaMm), alturaFinalMm: medidas[NIVEL_MAXIMO_COMPACTACAO].finalMm } : null,
  );
  return aplicarCompactacaoReciboLegadoA4(layout, doc, decisao);
}
