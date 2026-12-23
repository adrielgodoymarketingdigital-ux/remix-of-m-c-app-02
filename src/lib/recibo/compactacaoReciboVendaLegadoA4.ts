/**
 * Recibo de venda A4 LEGADO (o que não é o recibo novo) do histórico de Vendas
 * (DialogReimpressaoRecibo) e do PDV (DialogReciboPDV) numa folha só.
 *
 * Mesma regra do recibo de Dispositivos (compactacaoReciboVendaA4.ts): mede o
 * documento nos níveis 0 a 3 e vale o PRIMEIRO que cabe em
 * LIMITE_UMA_FOLHA_HTML_MM (folha A4 com @page de 10 mm = 277 mm úteis, com
 * margem de segurança). Só a CSS e o corpo mudam; nada é escondido.
 *
 *   0 = documento de sempre (CSS e corpo idênticos, byte a byte);
 *   1 = menos espaçamento vertical (fonte igual);
 *   2 = nível 1 + fonte dos campos um pouco menor (campos nunca abaixo de 10px,
 *       termo de Vendas 10px → 9,5px ≈ 7,1 pt, nunca abaixo de 7 pt; o termo do
 *       PDV já é 8px e NÃO diminui);
 *   3 = espaçamento mínimo: cada item da venda numa linha só (Produto, SKU,
 *       IMEI, Quantidade, Valor continuam todos), checklist em 3 colunas, linhas
 *       em branco do termo viram um respiro curto e as duas assinaturas lado a
 *       lado (com o mesmo espaço para assinar do nível 1).
 *
 * Nem o nível 3 cabe: o documento sai em mais de uma folha NO NÍVEL 3 (o que
 * gasta menos papel), com o último termo (ou, sem termo, o total) e tudo o que
 * vem depois dele — assinaturas incluídas — num bloco que não se parte: a folha
 * das assinaturas nunca fica só com elas. Se esse bloco sozinho não couber numa
 * folha, ou se alguma medida faltar: documento de sempre (nível 0).
 *
 * Sem import de React nem de navegador (testado com Deno em
 * scripts/testes-recibo-venda-a4-uma-folha/).
 */
import {
  LIMITE_UMA_FOLHA_HTML_MM,
  NIVEL_MAXIMO_COMPACTACAO,
  decidirCompactacao,
  decisaoMudaDocumento,
  type DecisaoCompactacao,
  type MedidasCompactacao,
} from "./compactacaoReciboVendaA4.ts";

export type LayoutReciboLegado = "vendas" | "pdv";

/** Classe do bloco "último termo (ou total) + assinaturas" (só existe quando agruparFinal). */
export const CLASSE_FINAL_JUNTO_LEGADO = "recibo-legado-final-junto";
/** Classe do respiro que, no nível 3, ocupa o lugar das linhas em branco do termo. */
export const CLASSE_RESPIRO_TERMO_LEGADO = "recibo-legado-termo-respiro";

/** Menor fonte do termo de Vendas (px): 9,5px ≈ 7,1 pt (nunca abaixo de 7 pt). */
export const FONTE_TERMO_VENDAS_NIVEL2_PX = 9.5;
/** Menor fonte das linhas de campo (px) — a mesma do recibo de Dispositivos no nível 2. */
export const FONTE_MINIMA_CAMPO_PX = 10;
/** Espaço acima da linha de assinatura (px) a partir do nível 1 (antes 40px). */
export const ESPACO_ASSINATURA_COMPACTO_PX = 28;

/**
 * Decisão do recibo legado a partir das alturas medidas (mm) nos níveis 0 a 3
 * e da altura (mm) do bloco final NO NÍVEL 3. Igual à decidirCompactacao, menos
 * o fallback: não cabendo nem no nível 3, fica no nível 3 com o fim agrupado.
 */
export function decidirCompactacaoReciboLegado(
  medidas: MedidasCompactacao | null | undefined,
  limiteMm: number = LIMITE_UMA_FOLHA_HTML_MM,
): DecisaoCompactacao {
  const decisao = decidirCompactacao(medidas, limiteMm);
  if (decisao.motivo !== "duasFolhas") return decisao;
  return { nivel: NIVEL_MAXIMO_COMPACTACAO, agruparFinal: true, motivo: "duasFolhas" };
}

// ----------------------------------------------------------------- CSS por nível

const CSS_VENDAS: readonly string[] = [
  "",
  `
    /* Compactação nível 1: menos espaçamento */
    body { padding: 6px 12px; }
    .recibo-header { padding-bottom: 8px; margin-bottom: 8px; }
    .recibo-titulo-bloco { margin-top: 6px; padding-top: 6px; }
    .recibo-section { margin-bottom: 8px; }
    .recibo-section h3 { padding-bottom: 1mm; margin-bottom: 1mm; }
    .recibo-info { margin: 0.5mm 0; }
    .recibo-checklist { gap: 3px 14px; margin-top: 1mm; }
    .termos-garantia { line-height: 1.4; }
    .recibo-total { margin-top: 10px; padding-top: 8px; }
    .recibo-troca { margin: 6px 0 !important; }
    .recibo-assinaturas > div { margin-top: ${ESPACO_ASSINATURA_COMPACTO_PX}px !important; }`,
  `
    /* Compactação nível 2: fonte um pouco menor (campos >= ${FONTE_MINIMA_CAMPO_PX}px, termo >= 7 pt) */
    .recibo-info { font-size: 11px; }
    .recibo-section h3 { font-size: 12px; }
    .recibo-checklist-item { font-size: 10px; }
    .termos-garantia { font-size: ${FONTE_TERMO_VENDAS_NIVEL2_PX}px; line-height: 1.3; }
    .recibo-total { font-size: 17px; }
    .recibo-troca { font-size: 11px; }`,
  `
    /* Compactação nível 3: espaçamento mínimo, item numa linha (nenhum dado some) */
    .recibo-header { padding-bottom: 4px; margin-bottom: 5px; }
    .recibo-titulo-bloco { margin-top: 4px; padding-top: 4px; }
    .recibo-header h2 { margin: 0; }
    .recibo-section { margin-bottom: 5px; }
    .recibo-section h3 { padding-bottom: 0.5mm; margin-bottom: 0.5mm; }
    .recibo-info { margin: 0; }
    .recibo-item-vendido { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 14px; margin-bottom: 0; padding: 1px 0; border-bottom: 1px dashed #9ca3af; }
    .recibo-item-vendido h3 { border-bottom: 0; padding: 0; margin: 0; font-size: 11px; }
    .recibo-item-vendido .recibo-info { display: inline-flex; gap: 4px; }
    .recibo-checklist { grid-template-columns: 1fr 1fr 1fr; gap: 1px 10px; }
    .recibo-checklist-icon { font-size: 10px; }
    .termos-garantia { line-height: 1.25; }
    .${CLASSE_RESPIRO_TERMO_LEGADO} { display: block; height: 3px; }
    .recibo-total { margin-top: 6px; padding-top: 5px; }
    .recibo-assinaturas { display: flex; gap: 24px; }
    .recibo-assinaturas > div { flex: 1 1 0; min-width: 0; }`,
];

// O PDV usa estilos inline no JSX: as regras precisam de !important para valer.
const CSS_PDV: readonly string[] = [
  "",
  `
    /* Compactação nível 1: menos espaçamento */
    .recibo-header { padding-bottom: 8px; margin-bottom: 8px; }
    .recibo-titulo-bloco { margin-top: 6px; padding-top: 6px; }
    .recibo-section { margin-bottom: 8px; }
    .recibo-section h3 { padding-bottom: 3px !important; margin-bottom: 5px !important; }
    .recibo-info { margin: 2px 0 !important; }
    .item-venda { padding: 4px 0 !important; }
    .item-detalhes { margin-top: 1px !important; }
    .resumo-section { margin-top: 10px !important; padding-top: 8px !important; }
    .resumo-linha { margin: 4px 0 !important; }
    .resumo-linha.total { margin: 8px 0 4px !important; padding-top: 6px !important; }
    .recibo-troca { margin: 6px 0 !important; }
    .termo-garantia-pdv-section { margin-top: 10px !important; }
    .termo-garantia-pdv-texto { line-height: 1.4; }
    .recibo-assinaturas > div { margin-top: ${ESPACO_ASSINATURA_COMPACTO_PX}px !important; }`,
  `
    /* Compactação nível 2: fonte um pouco menor (campos >= ${FONTE_MINIMA_CAMPO_PX}px; o termo continua 8px) */
    .recibo-info { font-size: 11px; }
    .recibo-section h3 { font-size: 12px; }
    .item-nome { font-size: 12px; }
    .item-detalhes { font-size: 11px !important; }
    .resumo-linha { font-size: 12px; }
    .resumo-linha.total { font-size: 17px !important; }
    .recibo-troca { font-size: 11px; }
    .termo-garantia-pdv-texto { line-height: 1.3; }`,
  `
    /* Compactação nível 3: espaçamento mínimo, item numa linha (nenhum dado some) */
    .recibo-header { padding-bottom: 4px; margin-bottom: 5px; }
    .recibo-titulo-bloco { margin-top: 4px; padding-top: 4px; }
    .recibo-header h2 { margin: 0; }
    .recibo-section { margin-bottom: 5px; }
    .recibo-section h3 { padding-bottom: 1px !important; margin-bottom: 2px !important; }
    .recibo-info { margin: 0 !important; }
    .item-venda { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 1px 0 !important; }
    .item-detalhes { flex: 0 0 auto; gap: 24px; margin-top: 0 !important; }
    .resumo-section { margin-top: 6px !important; padding-top: 5px !important; }
    .resumo-linha { margin: 2px 0 !important; }
    .resumo-linha.total { margin: 5px 0 3px !important; padding-top: 4px !important; }
    .termo-garantia-pdv-section { margin-top: 6px !important; }
    .termo-garantia-pdv-texto { line-height: 1.25; }
    .${CLASSE_RESPIRO_TERMO_LEGADO} { display: block; height: 3px; }
    .recibo-assinaturas { display: flex; gap: 24px; }
    /* Lado a lado com a mesma letra (a do Vendedor, 12px): as duas linhas ficam na mesma altura. */
    .recibo-assinaturas > div { flex: 1 1 0; min-width: 0; font-size: 12px; }`,
];

/**
 * CSS a mais do recibo legado A4 para a decisão (vem DEPOIS do CSS de sempre e
 * ganha dele). Nível 0 sem agrupamento = "" (nada muda).
 */
export function cssCompactacaoReciboLegadoA4(layout: LayoutReciboLegado, decisao: DecisaoCompactacao | null | undefined): string {
  if (!decisaoMudaDocumento(decisao)) return "";
  const tabela = layout === "pdv" ? CSS_PDV : CSS_VENDAS;
  const partes = tabela.slice(1, decisao!.nivel + 1);
  if (decisao!.agruparFinal) {
    partes.push(`
    /* Último termo (ou total) + assinaturas na mesma folha */
    .${CLASSE_FINAL_JUNTO_LEGADO} { page-break-inside: avoid; break-inside: avoid; }`);
  }
  return partes.join("\n");
}

// ------------------------------------------------------------- corpo do recibo

/** Abertura da <div> do texto do termo em cada layout (texto puro com quebras de linha, white-space: pre-line). */
const TEXTO_TERMO: Record<LayoutReciboLegado, RegExp> = {
  vendas: /(<div class="termos-garantia">)([\s\S]*?)(<\/div>)/g,
  pdv: /(<div class="termo-garantia-pdv-texto">)([\s\S]*?)(<\/div>)/g,
};

/**
 * Nível 3: dentro do texto de cada termo, cada sequência de linhas em branco
 * vira um respiro curto, e as linhas em branco do começo e do fim somem (só o
 * espaço; nenhuma palavra muda).
 */
export function respirarLinhasEmBrancoTermoLegado(layout: LayoutReciboLegado, body: string): string {
  return body.replace(TEXTO_TERMO[layout], (_, abre: string, texto: string, fecha: string) =>
    abre +
    texto
      .replace(/^\s*\n/, "")
      .replace(/\n\s*$/, "")
      .replace(/[ \t]*\n(?:[ \t]*\n)+[ \t]*/g, `<span class="${CLASSE_RESPIRO_TERMO_LEGADO}"></span>`) +
    fecha,
  );
}

/**
 * Onde começa o bloco que vai junto das assinaturas, em ordem de preferência:
 * o último termo; sem termo, o total/resumo; sem eles, as próprias assinaturas.
 */
const INICIOS_FINAL: Record<LayoutReciboLegado, readonly string[]> = {
  vendas: ['<div class="recibo-section recibo-termo">', '<div class="recibo-total">', '<div class="recibo-assinaturas">'],
  pdv: ['<div class="termo-garantia-pdv-section"', '<div class="resumo-section"', '<div class="recibo-assinaturas">'],
};

/** Corpo com o bloco final (último termo / total + tudo até o fim) num envoltório que não se parte. */
export function agruparFinalReciboLegado(layout: LayoutReciboLegado, body: string): string {
  for (const marcador of INICIOS_FINAL[layout]) {
    const i = body.lastIndexOf(marcador);
    if (i >= 0) return `${body.slice(0, i)}<div class="${CLASSE_FINAL_JUNTO_LEGADO}">${body.slice(i)}</div>`;
  }
  return body;
}

/**
 * CSS e corpo finais do recibo legado A4 para a decisão. Nível 0 sem
 * agrupamento = o MESMO objeto recebido (documento de sempre, byte a byte).
 */
export function aplicarCompactacaoReciboLegadoA4(
  layout: LayoutReciboLegado,
  doc: { css: string; body: string },
  decisao: DecisaoCompactacao | null | undefined,
): { css: string; body: string } {
  if (!decisaoMudaDocumento(decisao)) return doc;
  const respirado = decisao!.nivel >= 3 ? respirarLinhasEmBrancoTermoLegado(layout, doc.body) : doc.body;
  return {
    css: doc.css + cssCompactacaoReciboLegadoA4(layout, decisao),
    body: decisao!.agruparFinal ? agruparFinalReciboLegado(layout, respirado) : respirado,
  };
}
