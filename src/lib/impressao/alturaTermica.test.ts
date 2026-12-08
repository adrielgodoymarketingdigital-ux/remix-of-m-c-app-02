// deno test -A --no-check src/lib/impressao/alturaTermica.test.ts
// Recibo térmico em uma peça só: altura do @page medida na hora do print().
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  ALTURA_TERMICA_FOLGA_MM,
  ALTURA_TERMICA_MARGEM_MM,
  ALTURA_TERMICA_MAX_MM,
  calcularAlturaTermicaMm,
  cssTermicaSemQuebra,
  larguraTermicaSemAltura,
  scriptAlturaTermica,
} from "./alturaTermica.ts";

// Mesmos objetos que resolvePaperSize devolve (paper-size-utils.ts).
const P58 = { isThermal: true, pageSize: "58mm auto", bodyWidth: "54mm", bodyMaxWidth: "54mm" };
const P80 = { isThermal: true, pageSize: "80mm auto", bodyWidth: "76mm", bodyMaxWidth: "76mm" };
const PERS_SEM_ALTURA = { isThermal: true, pageSize: "72mm auto", bodyWidth: "68mm", bodyMaxWidth: "68mm" };
const PERS_COM_ALTURA = { isThermal: true, pageSize: "80mm 150mm", bodyWidth: "76mm", bodyMaxWidth: "76mm" };
const A4 = { isThermal: false, pageSize: "A4", bodyWidth: "auto", bodyMaxWidth: "800px" };

const PX_POR_MM = 96 / 25.4;

test("largura: 58, 80 e personalizado sem altura; null no A4 e no personalizado com altura", () => {
  assert.equal(larguraTermicaSemAltura(P58), 58);
  assert.equal(larguraTermicaSemAltura(P80), 80);
  assert.equal(larguraTermicaSemAltura(PERS_SEM_ALTURA), 72);
  assert.equal(larguraTermicaSemAltura(PERS_COM_ALTURA), null);
  assert.equal(larguraTermicaSemAltura(A4), null);
});

test("altura em mm: conteúdo + 2 margens + folga, arredondada para cima", () => {
  // 100 mm exatos de conteúdo → 100 + 2×2 + 5 = 109
  assert.equal(calcularAlturaTermicaMm(100 * PX_POR_MM, 2, 5, 3200), 109);
  // 100,1 mm → 109,1 → 110
  assert.equal(calcularAlturaTermicaMm(100.1 * PX_POR_MM, 2, 5, 3200), 110);
  // 1 px ≈ 0,26 mm → 9,26 → 10
  assert.equal(calcularAlturaTermicaMm(1, 2, 5, 3200), 10);
  // 1 polegada = 96 px = 25,4 mm → 34,4 → 35
  assert.equal(calcularAlturaTermicaMm(96, 2, 5, 3200), 35);
});

test("altura: teto do rolo e medição inválida", () => {
  assert.equal(calcularAlturaTermicaMm(5000 * PX_POR_MM, 2, 5, 3200), 3200);
  for (const ruim of [0, -10, NaN, Infinity]) assert.equal(calcularAlturaTermicaMm(ruim, 2, 5, 3200), null);
});

test("A4 e personalizado com altura: nenhum script, nenhum CSS (documento idêntico)", () => {
  assert.equal(scriptAlturaTermica(A4), "");
  assert.equal(scriptAlturaTermica(PERS_COM_ALTURA), "");
  assert.equal(cssTermicaSemQuebra(A4), "");
  assert.equal(cssTermicaSemQuebra(PERS_COM_ALTURA), "");
});

test("térmico sem altura: CSS tira o avoid dos blocos grandes", () => {
  const css = cssTermicaSemQuebra(P80);
  for (const sel of [".recibo-checklist", ".assinaturas-container", ".termos-garantia", ".recibo-print-assinaturas", ".termo-garantia-pdv-section"]) {
    assert.ok(css.includes(sel), sel);
  }
  assert.match(css, /break-inside: auto !important/);
  assert.match(css, /page-break-inside: auto !important/);
});

/** Roda o <script> gerado num "documento" de mentira e chama window.print(). */
function rodarScript(paper: typeof P80, o: { conteudoPx: number; ua?: string; camadaIOS?: boolean }) {
  const estilos: { id: string; textContent: string }[] = [];
  let impressoes = 0;
  const body = {};
  const janela: Record<string, unknown> = {
    print: () => { impressoes++; },
    pageYOffset: 0,
    navigator: { userAgent: o.ua ?? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0" },
    getComputedStyle: () => ({ paddingBottom: `${2 * PX_POR_MM}px`, borderBottomWidth: "0px", marginBottom: "0px" }), // 2 mm
    document: {
      body,
      head: { appendChild: (s: { id: string; textContent: string }) => estilos.push(s) },
      getElementById: (id: string) => estilos.find((s) => s.id === id) ?? null,
      createElement: () => ({ id: "", textContent: "" }),
      createRange: () => ({ selectNodeContents: () => {}, getBoundingClientRect: () => ({ bottom: o.conteudoPx }) }),
    },
  };
  if (o.camadaIOS) janela.__imprimirOriginal = () => {};
  janela.window = janela;
  const codigo = scriptAlturaTermica(paper).replace(/^<script>/, "").replace(/<\/script>$/, "");
  vm.runInNewContext(codigo, janela);
  (janela.print as () => void)();
  return { estilos, impressoes };
}

test("script: antes do print põe @page largura × altura medida e imprime uma vez", () => {
  // conteúdo termina em 300 mm; + padding 2 mm = 302 → +4 margem +5 folga = 311
  const r = rodarScript(P80, { conteudoPx: 300 * PX_POR_MM });
  assert.equal(r.impressoes, 1);
  assert.equal(r.estilos.length, 1);
  assert.equal(r.estilos[0].textContent, `@page { size: 80mm 311mm; margin: ${ALTURA_TERMICA_MARGEM_MM}mm; }`);
  assert.equal(302 + 2 * ALTURA_TERMICA_MARGEM_MM + ALTURA_TERMICA_FOLGA_MM, 311);

  const r58 = rodarScript(P58, { conteudoPx: 300 * PX_POR_MM });
  assert.match(r58.estilos[0].textContent, /size: 58mm 311mm/);
  const rPers = rodarScript(PERS_SEM_ALTURA, { conteudoPx: 300 * PX_POR_MM });
  assert.match(rPers.estilos[0].textContent, /size: 72mm 311mm/);
});

test("script: recibo maior que o rolo fica no teto", () => {
  const r = rodarScript(P80, { conteudoPx: 10000 * PX_POR_MM });
  assert.match(r.estilos[0].textContent, new RegExp(`size: 80mm ${ALTURA_TERMICA_MAX_MM}mm`));
});

test("script: medição inválida não mexe no @page, mas imprime", () => {
  const r = rodarScript(P80, { conteudoPx: NaN });
  assert.equal(r.estilos.length, 0);
  assert.equal(r.impressoes, 1);
});

test("script: iOS e camada do app instalado ficam como estão", () => {
  const ios = rodarScript(P80, { conteudoPx: 300 * PX_POR_MM, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
  assert.deepEqual([ios.estilos.length, ios.impressoes], [0, 1]);
  const camada = rodarScript(P80, { conteudoPx: 300 * PX_POR_MM, camadaIOS: true });
  assert.deepEqual([camada.estilos.length, camada.impressoes], [0, 1]);
});
