// deno test -A --no-check scripts/testes-recibo-os-layout/
// CSS da compactação do recibo personalizado: nível 0 não acrescenta nada, os
// níveis são cumulativos e só alcançam o recibo do próprio nível, e nenhum
// passa dos mínimos aprovados (texto 8 pt, títulos 8 pt, termo 7,5 pt — 7 pt
// com endereço do cliente, exceção aprovada em 8fbd3fa —, ícones do checklist
// 3,2 mm, espaço entre cartões 1,5 mm, espaço interno ≥ 1 mm).
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  CSS_MEDICAO_RECIBO_PERSONALIZADO as cssMedicao,
  CSS_RECIBO_PERSONALIZADO,
  cssAjustesReciboPersonalizado as ajustes,
} from "../../src/components/ordens/recibo-personalizado/cssReciboPersonalizado.ts";
import { COMMIT_NIVEL_4, importarDaMain, importarDe } from "./daMain.ts";

const RECIBO = ".impressao-ordem-container.os-recibo-personalizado";

/**
 * O CSS como está na main de antes do recibo em uma folha (ed01264, fixo em
 * daMain.ts: a origin/main passa a conter o recibo novo depois do push).
 */
type ModCss = typeof import("../../src/components/ordens/recibo-personalizado/cssReciboPersonalizado.ts");
const cssDaMain = () => importarDaMain<ModCss>("src/components/ordens/recibo-personalizado/cssReciboPersonalizado.ts");

interface Regra { seletores: string[]; decl: Map<string, string> }
function regras(texto: string): Regra[] {
  const saida: Regra[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto.replace(/\/\*[\s\S]*?\*\//g, "")))) {
    const decl = new Map<string, string>();
    for (const d of m[2].split(";").map((x) => x.trim()).filter(Boolean)) {
      const i = d.indexOf(":");
      decl.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
    }
    saida.push({ seletores: m[1].split(",").map((s) => s.trim()), decl });
  }
  return saida;
}
/** Regras que só repetem o Tailwind do desenho das avarias (mesmos tamanhos de hoje), fora dos mínimos. */
const ehDesenho = (r: Regra) => r.seletores.every((s) => s.includes(".impressao-silhueta"));
const pt = (v: string) => (v.endsWith("pt") ? parseFloat(v) : v.endsWith("mm") ? parseFloat(v) * (72 / 25.4) : NaN);
const mm = (v: string) => parseFloat(v);
/** Valor que vale para um seletor (a última regra que o declara). */
function valor(css: string, fimSeletor: string, prop: string): string | undefined {
  let achado: string | undefined;
  for (const r of regras(css)) if (r.seletores.some((s) => s.endsWith(fimSeletor)) && r.decl.has(prop)) achado = r.decl.get(prop);
  return achado?.replace(/\s*!important$/, "");
}

Deno.test("o CSS de sempre do recibo continua byte a byte o da main de antes do recibo (ed01264)", async () => {
  const main = await cssDaMain();
  assertEquals(CSS_RECIBO_PERSONALIZADO, main.CSS_RECIBO_PERSONALIZADO);
});

Deno.test("níveis 0 a 3 (com e sem agrupamento) e a medição idênticos aos da main de antes do recibo (ed01264)", async () => {
  const main = await cssDaMain();
  for (const nivel of [0, 1, 2, 3]) for (const ag of [false, true]) {
    assertEquals(ajustes(nivel, ag), main.cssAjustesReciboPersonalizado(nivel, ag), `nível ${nivel} agrupado ${ag}`);
  }
  assertEquals(cssMedicao, main.CSS_MEDICAO_RECIBO_PERSONALIZADO);
});

Deno.test("nível 0 sem agrupamento: nenhum CSS (o recibo fica idêntico)", () => {
  assertEquals(ajustes(0, false), "");
  for (const ruim of [-1, 0.5, NaN]) assertEquals(ajustes(ruim, false), "", `nível ${ruim}`);
});

Deno.test("cada nível só alcança o recibo do próprio nível e é cumulativo", () => {
  for (let n = 1; n <= 4; n++) {
    const css = ajustes(n, false);
    assert(css.length > 0);
    for (const r of regras(css)) {
      for (const s of r.seletores) assert(s.startsWith(`html body ${RECIBO}.osr-compacto.osr-nivel-${n}`), `fora do nível ${n}: ${s}`);
      for (const [p, v] of r.decl) assert(v.endsWith("!important"), `sem !important: ${p}: ${v}`);
    }
  }
  const qtd = (n: number) => regras(ajustes(n, false)).length;
  assert(qtd(1) < qtd(2) && qtd(2) < qtd(3) && qtd(3) < qtd(4), "níveis cumulativos");
  assertEquals(ajustes(9, false), ajustes(5, false)); // acima do máximo = máximo (5, sem fator = sem zoom)
});

Deno.test("nível 1 só mexe em espaçamento (fonte igual)", () => {
  for (const r of regras(ajustes(1, false)).filter((r) => !ehDesenho(r))) for (const p of r.decl.keys()) assert(!p.startsWith("font"), `nível 1 mexeu em ${p}`);
  assertEquals(valor(ajustes(1, false), ".osr-compacto.osr-nivel-1", "gap"), "1.5mm");
});

Deno.test("nível 2 diminui os desenhos das avarias", () => {
  assertEquals(valor(ajustes(2, false), ".osr-avarias .impressao-silhueta", "max-width"), "24mm");
  assertEquals(valor(ajustes(1, false), ".osr-avarias .impressao-silhueta", "max-width"), undefined);
});

Deno.test("nível 3: fonte nos mínimos aprovados e não abaixo", () => {
  const css = ajustes(3, false);
  assertEquals(valor(css, ".osr-nivel-3", "font-size"), "8pt");
  assertEquals(valor(css, ".osr-card-titulo", "font-size"), "8pt");
  assertEquals(valor(css, ".osr-termo", "font-size"), "7.5pt");
  // Exceção aprovada (8fbd3fa, 2026-11-25): com endereço do cliente, o termo sai 0,5 pt menor.
  assertEquals(valor(css, ".osr-termo.osr-termo-com-endereco", "font-size"), "7pt");
  assertEquals(valor(css, ".osr-check-icone", "width"), "3.2mm");
  assertEquals(valor(css, ".osr-check-icone", "height"), "3.2mm");
  assertEquals(valor(ajustes(2, false), ".osr-nivel-2", "font-size"), undefined);
  for (const r of regras(css).filter((r) => !ehDesenho(r))) {
    const fs = r.decl.get("font-size");
    if (!fs) continue;
    const limite = r.seletores.some((s) => s.endsWith(".osr-termo-com-endereco")) ? 7
      : r.seletores.some((s) => s.endsWith(".osr-termo")) ? 7.5 : 8;
    assert(pt(fs.replace(/\s*!important$/, "")) >= limite, `fonte abaixo do mínimo: ${r.seletores[0]} ${fs}`);
  }
});

Deno.test("espaços nunca abaixo dos mínimos (1,5 mm entre cartões, ≥ 1 mm dentro)", () => {
  for (let n = 1; n <= 3; n++) {
    const css = ajustes(n, false);
    for (const r of regras(css).filter((r) => !ehDesenho(r))) {
      const gap = r.decl.get("gap");
      if (gap) assert(mm(gap) >= 1.5, `gap < 1,5 mm: ${r.seletores[0]} ${gap}`);
    }
    for (const alvo of [".osr-card-header", ".osr-card-body", ".impressao-block-header", ".impressao-block-content"]) {
      const pad = valor(css, alvo, "padding");
      assert(pad, `${alvo} sem padding no nível ${n}`);
      assert(mm(pad.split(/\s+/)[0]) >= 1, `espaço interno vertical < 1 mm em ${alvo}: ${pad}`);
    }
  }
});

Deno.test("agrupamento: termo + assinaturas (e anterior) inteiros, com o espaço do recibo", () => {
  const css = ajustes(0, true);
  assert(css.length > 0);
  for (const alvo of [".osr-bloco-final", ".osr-bloco-garantia"]) {
    assertEquals(valor(css, alvo, "break-inside"), "avoid");
    assertEquals(valor(css, alvo, "page-break-inside"), "avoid");
    assertEquals(valor(css, alvo, "gap"), "2.5mm");
  }
  for (const r of regras(css)) for (const s of r.seletores) assert(s.startsWith(`html body ${RECIBO}.osr-compacto.osr-nivel-0`), s);
  assertEquals(regras(ajustes(0, false)).length, 0);
  assert(!ajustes(3, false).includes("osr-bloco"), "agrupamento só quando pedido");
});

Deno.test("modo medição: medidas da impressão, só nas cópias .osr-medicao e mais fraco que a compactação", () => {
  const r = regras(cssMedicao);
  assert(r.length >= 3);
  for (const { seletores } of r) for (const s of seletores) assert(s.startsWith(`html ${RECIBO}.osr-medicao`), s);
  assertEquals(valor(cssMedicao, ".osr-medicao", "width"), "194mm");
  assertEquals(valor(cssMedicao, ".osr-medicao", "padding"), "0");
  assertEquals(valor(cssMedicao, ".osr-medicao", "font-size"), "9pt");
  assertEquals(valor(cssMedicao, ".osr-medicao .impressao-silhueta", "max-width"), "28mm"); // index.css @media print
  // "html" + 3 classes < "html body" + 4 classes: a compactação vence o modo medição.
  assert(!cssMedicao.includes("html body"));
});

Deno.test("desenho das avarias: mesmas regras do Tailwind em todo ajuste (Android não tem Tailwind)", () => {
  const esperado: [string, string, string][] = [
    [".impressao-silhueta .absolute", "position", "absolute"],
    [".impressao-silhueta .relative", "position", "relative"],
    [".impressao-silhueta .scale-\\[0\\.85\\]", "transform", "scale(.85)"],
    [".impressao-silhueta .origin-top-left", "transform-origin", "top left"],
    [".impressao-silhueta .p-2", "padding", ".5rem"],
    [".impressao-silhueta .w-2\\.5", "width", ".625rem"],
    [".impressao-silhueta .text-\\[6px\\]", "font-size", "6px"],
    [".impressao-silhueta .flex-wrap", "flex-wrap", "wrap"],
    [".impressao-silhueta .bg-red-500", "background-color", "rgb(239 68 68)"],
    [".impressao-silhueta .bg-blue-500", "background-color", "rgb(59 130 246)"],
  ];
  for (const css of [ajustes(1, false), ajustes(2, false), ajustes(3, false), ajustes(0, true)]) {
    for (const [sel, prop, v] of esperado) assertEquals(valor(css, sel, prop), v, `${sel} ${prop}`);
    assertEquals(valor(css, ".osr-captura .impressao-silhueta", "max-width"), "28mm");
  }
  // a escala escrita à mão não vale na cópia do iPhone (o html2canvas desenha errado; lá há Tailwind)
  for (const r of regras(ajustes(1, false))) {
    if (r.decl.has("transform")) for (const sel of r.seletores) assert(sel.includes(":not(.osr-captura)"), `transform na captura: ${sel}`);
  }
  // o nível 2 continua diminuindo o desenho (vence o limite de 28 mm da captura)
  const n2 = regras(ajustes(2, false));
  const ultimaLargura = n2.filter((r) => r.decl.has("max-width") && r.seletores.some((s) => s.endsWith(".impressao-silhueta"))).pop();
  assertEquals(ultimaLargura?.decl.get("max-width"), "24mm !important");
});

Deno.test("nível 4: nível 3 inteiro + fotos numa linha, caixas de 28 a 34 mm, foto inteira", () => {
  const n3 = ajustes(3, false).split("osr-nivel-3").join("osr-nivel-4");
  const n4 = ajustes(4, false);
  // tudo do nível 3 continua (cumulativo) — o nível 4 só acrescenta regras das fotos
  // regra = seletores + declarações: uma regra do nível 3 com outro valor também conta como acréscimo
  const chave = (r: Regra) => `${r.seletores.join()} {${[...r.decl].map(([p, v]) => `${p}:${v}`).join(";")}}`;
  const do3 = new Set(regras(n3).map(chave));
  const extras = regras(n4).filter((r) => !do3.has(chave(r)));
  assert(extras.length > 0);
  for (const r of extras) for (const s of r.seletores) assert(/\.osr-foto/.test(s), `nível 4 mexeu fora das fotos: ${s}`);
  const do4 = new Set(regras(n4).map(chave));
  for (const r of regras(n3)) assert(do4.has(chave(r)), `nível 4 perdeu: ${r.seletores[0]}`);
  // fontes do nível 4 nos mesmos mínimos do nível 3
  for (const r of regras(n4).filter((r) => !ehDesenho(r))) {
    const fs = r.decl.get("font-size");
    if (!fs) continue;
    const limite = r.seletores.some((s) => s.endsWith(".osr-termo-com-endereco")) ? 7 : r.seletores.some((s) => s.endsWith(".osr-termo")) ? 7.5 : 8;
    assert(pt(fs.replace(/\s*!important$/, "")) >= limite, `nível 4 abaixo do mínimo: ${r.seletores[0]} ${fs}`);
  }
  // nenhum nível abaixo do 4 mexe nas fotos
  for (let n = 1; n <= 3; n++) assertEquals(valor(ajustes(n, false), ".osr-foto-caixa", "height"), undefined, `nível ${n}`);

  // uma linha só: colunas implícitas lado a lado, até 34 mm cada, centralizadas
  assertEquals(valor(n4, ".osr-fotos", "grid-auto-flow"), "column");
  assertEquals(valor(n4, ".osr-fotos", "grid-template-columns"), "none");
  const maxColuna = mm(valor(n4, ".osr-fotos", "grid-auto-columns")!.replace(/^minmax\(0,\s*/, ""));
  assert(maxColuna >= 28 && maxColuna <= 34, `coluna máxima ${maxColuna} mm`);
  // caixa de 28 a 34 mm de altura, também na grade de 2 fotos (62 mm no recibo de sempre)
  for (const alvo of [".osr-foto-caixa", ".osr-fotos-2 .osr-foto-caixa"]) {
    const h = mm(valor(n4, alvo, "height")!);
    assert(h >= 28 && h <= 34, `${alvo}: ${h} mm`);
  }
  // com o máximo de fotos (6) a coluna ainda fica ≥ 28 mm: largura do corpo do
  // cartão = 194 − 2 × borda − 2 × padding lateral do corpo (nível 1)
  const borda = mm(valor(CSS_RECIBO_PERSONALIZADO, " .osr-card", "border")!);
  const padLateral = mm(valor(n4, ".osr-card-body", "padding")!.split(/\s+/)[1]);
  const gap = mm(valor(n4, ".osr-fotos", "gap")!);
  const coluna6 = Math.min(maxColuna, (194 - 2 * borda - 2 * padLateral - 5 * gap) / 6);
  assert(coluna6 >= 28, `6 fotos: coluna de ${coluna6.toFixed(1)} mm`);
  // foto inteira: o contain do CSS de sempre vale e o nível 4 não o troca
  assertEquals(valor(CSS_RECIBO_PERSONALIZADO, ".osr-foto-caixa img", "object-fit"), "contain");
  assertEquals(valor(n4, ".osr-foto-caixa img", "object-fit"), undefined);
  // legenda no mínimo de 8 pt
  assert(pt(valor(n4, ".osr-foto figcaption", "font-size")!) >= 8);
});

// ── nível 5 (zoom) ──
const SEM_DESENHO = (css: string) => regras(css).filter((r) => !ehDesenho(r));

Deno.test("níveis 0 a 4 idênticos aos do commit 2 (a9ea29f), com e sem agrupamento, e o fator não muda nada neles", async () => {
  const commit2 = await importarDe<ModCss>(COMMIT_NIVEL_4, "src/components/ordens/recibo-personalizado/cssReciboPersonalizado.ts");
  assertEquals(CSS_RECIBO_PERSONALIZADO, commit2.CSS_RECIBO_PERSONALIZADO);
  assertEquals(cssMedicao, commit2.CSS_MEDICAO_RECIBO_PERSONALIZADO);
  for (const nivel of [0, 1, 2, 3, 4]) for (const ag of [false, true]) {
    assertEquals(ajustes(nivel, ag), commit2.cssAjustesReciboPersonalizado(nivel, ag), `nível ${nivel} agrupado ${ag}`);
    for (const fator of [0.7, 0.85, 1]) assertEquals(ajustes(nivel, ag, fator), ajustes(nivel, ag), `nível ${nivel} com fator ${fator}`);
  }
});

Deno.test("nível 5: o nível 4 inteiro + só o zoom, centralizado, fora da cópia do iPhone", () => {
  const n4 = ajustes(4, false).split("osr-nivel-4").join("osr-nivel-5");
  const n5 = ajustes(5, false, 0.85);
  assert(n5.startsWith(n4), "nível 5 não começa pelo nível 4 inteiro");
  const extras = regras(n5.slice(n4.length));
  assertEquals(extras.length, 1);
  const [zoom] = extras;
  assertEquals(zoom.seletores, [`html body ${RECIBO}.osr-compacto.osr-nivel-5:not(.osr-captura)`]);
  assertEquals([...zoom.decl.keys()].sort(), ["margin-left", "margin-right", "zoom"]);
  assertEquals(zoom.decl.get("zoom"), "0.85 !important");
  assertEquals(zoom.decl.get("margin-left"), "auto !important");
  assertEquals(zoom.decl.get("margin-right"), "auto !important");
  // sem fator: nível 5 = nível 4, sem zoom
  assertEquals(ajustes(5, false), n4);
});

Deno.test("nível 5 só reduz: nada escondido, cortado ou com altura presa", () => {
  const extras = regras(ajustes(5, false, 0.85).slice(ajustes(4, false).length));
  for (const r of extras) for (const [p, v] of r.decl) {
    assert(!["overflow", "overflow-y", "max-height", "height", "display", "visibility", "clip-path", "opacity", "transform"].includes(p), `nível 5 com ${p}: ${v}`);
  }
  for (const r of SEM_DESENHO(ajustes(5, false, 0.85))) {
    assert(!/hidden/.test([...r.decl.values()].join(" ")) || r.seletores.every((s) => s.includes(".osr-foto-caixa")), `esconde: ${r.seletores[0]}`);
  }
});

Deno.test("nível 5: fator fora de [0,70; 1] não aplica zoom", () => {
  const semZoom = ajustes(5, false);
  for (const ruim of [0.69, 0.6, 0.5, 1.01, 2, 0, -1, NaN, Infinity, undefined]) {
    assertEquals(ajustes(5, false, ruim as number), semZoom, `fator ${ruim}`);
  }
  assert(ajustes(5, false, 0.7).includes("zoom: 0.7 !important"));
  assert(ajustes(5, false, 1).includes("zoom: 1 !important"));
});
