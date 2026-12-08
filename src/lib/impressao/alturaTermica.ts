/**
 * Recibo térmico (58 mm, 80 mm e personalizado sem altura) em UMA peça só.
 *
 * `@page { size: 80mm auto }` não existe na gramática do @page (`auto` só vale
 * sozinho): o Chrome/Edge descarta a declaração inteira. Aí vale o papel do
 * driver da impressora (ELGIN i8: 200/297 mm…) ou um `@page { size: A4 }`
 * declarado antes no mesmo documento — e o recibo sai em várias folhas.
 *
 * Correção: na hora do window.print() mede a altura real do conteúdo e põe um
 * @page com largura x altura em mm. Vale só para papel térmico sem altura
 * fixa; A4, personalizado com altura, iOS e a camada do app instalado não
 * mudam (o script nem é gerado, ou não faz nada).
 */
import type { PaperSizeResult } from "@/lib/paper-size-utils";

/** Margem do @page térmico (a mesma de getThermalPrintCSS). */
export const ALTURA_TERMICA_MARGEM_MM = 2;
/** Folga contra diferença de arredondamento entre a tela e a impressão. */
export const ALTURA_TERMICA_FOLGA_MM = 5;
/** Teto: comprimento máximo de rolo dos drivers térmicos comuns (ELGIN: 3276 mm). */
export const ALTURA_TERMICA_MAX_MM = 3200;

/**
 * Largura (mm) do papel térmico cuja altura fica por conta do conteúdo.
 * null = não se aplica: A4, ou personalizado com altura informada pelo usuário.
 */
export function larguraTermicaSemAltura(paper: PaperSizeResult): number | null {
  if (!paper.isThermal) return null;
  const m = /^(\d+(?:\.\d+)?)mm auto$/.exec(paper.pageSize);
  return m ? Number(m[1]) : null;
}

/**
 * Altura do @page (mm, inteiro arredondado para cima) para um conteúdo de
 * `alturaConteudoPx` px CSS (1 px = 1/96 pol). Soma as margens de cima e de
 * baixo e a folga; limita ao teto. null = medição inválida (0, NaN…).
 *
 * Fica sem nenhuma referência externa: o mesmo código é serializado
 * (toString) no script do documento de impressão.
 */
export function calcularAlturaTermicaMm(alturaConteudoPx: number, margemMm: number, folgaMm: number, maxMm: number): number | null {
  if (typeof alturaConteudoPx !== "number" || !isFinite(alturaConteudoPx) || alturaConteudoPx <= 0) return null;
  const mm = (alturaConteudoPx * 25.4) / 96 + 2 * margemMm + folgaMm;
  return Math.min(Math.ceil(mm - 1e-9), maxMm);
}

/**
 * CSS térmico sem quebra de página dentro dos blocos grandes: numa peça só
 * não há quebra, e o `avoid` só servia para jogar o bloco inteiro para a
 * folha seguinte quando o papel do driver era curto. Vazio fora do térmico
 * sem altura.
 */
export function cssTermicaSemQuebra(paper: PaperSizeResult): string {
  if (larguraTermicaSemAltura(paper) === null) return "";
  return `
    .recibo-section, .recibo-checklist, .assinaturas-container, .termos-garantia,
    .termo-garantia-pdv-section, .recibo-print-assinaturas, .recibo-print-termo-box {
      page-break-inside: auto !important;
      break-inside: auto !important;
    }
  `;
}

/**
 * `<script>` para o <head> do documento de impressão: embrulha window.print()
 * e, antes de imprimir, aplica `@page { size: <largura>mm <altura>mm }` com a
 * altura medida (aplicarAlturaTermica). String vazia fora do térmico sem
 * altura — o documento A4 fica idêntico.
 *
 * Não faz nada no iOS (Safari ignora o tamanho do @page) nem na camada do app
 * instalado (window.__imprimirOriginal, ver SCRIPT_CAMADA_IOS).
 */
export function scriptAlturaTermica(paper: PaperSizeResult): string {
  const largura = larguraTermicaSemAltura(paper);
  if (largura === null) return "";
  return `<script>(function () {
  if (window.__imprimirOriginal || /iphone|ipad|ipod/i.test(navigator.userAgent)) return;
  var calcular = ${calcularAlturaTermicaMm.toString()};
  function aplicarAlturaTermica() {
    var b = document.body;
    if (!b) return;
    // Fim do conteúdo, não do body: sem DOCTYPE (modo quirks) o body estica
    // até a altura da janela e o papel sairia do tamanho da janela.
    var r = document.createRange();
    r.selectNodeContents(b);
    var cs = window.getComputedStyle(b);
    var px = r.getBoundingClientRect().bottom + (window.pageYOffset || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0) + (parseFloat(cs.marginBottom) || 0);
    var mm = calcular(px, ${ALTURA_TERMICA_MARGEM_MM}, ${ALTURA_TERMICA_FOLGA_MM}, ${ALTURA_TERMICA_MAX_MM});
    if (mm === null) return;
    var s = document.getElementById("altura-termica");
    if (!s) {
      s = document.createElement("style");
      s.id = "altura-termica";
      (document.head || document.documentElement).appendChild(s);
    }
    s.textContent = "@page { size: ${largura}mm " + mm + "mm; margin: ${ALTURA_TERMICA_MARGEM_MM}mm; }";
  }
  var imprimir = window.print;
  window.print = function () {
    try { aplicarAlturaTermica(); } catch (e) { /* segue com o papel de sempre */ }
    return imprimir.apply(window, arguments);
  };
})();</script>`;
}
