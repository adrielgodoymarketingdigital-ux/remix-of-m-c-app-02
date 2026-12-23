// deno test -A scripts/testes-recibo-venda-a4-uma-folha/
// Regra pura do recibo de venda A4 LEGADO (Vendas e PDV) numa folha: escolha do
// nível, CSS por nível (fonte mínima), nada some do texto, fim agrupado com as
// assinaturas quando nem o nível 3 cabe. Os corpos abaixo reproduzem a
// estrutura (classes) que DialogReimpressaoRecibo e DialogReciboPDV geram; a
// medição de verdade, no Chrome, está em medir.playwright.mjs.
import { assert, assertEquals, assertStrictEquals } from "jsr:@std/assert@1";
import {
  LIMITE_UMA_FOLHA_HTML_MM,
  NIVEL_MAXIMO_COMPACTACAO,
  SEM_COMPACTACAO,
  type DecisaoCompactacao,
  type NivelCompactacao,
} from "../../src/lib/recibo/compactacaoReciboVendaA4.ts";
import {
  CLASSE_FINAL_JUNTO_LEGADO,
  CLASSE_RESPIRO_TERMO_LEGADO,
  ESPACO_ASSINATURA_COMPACTO_PX,
  FONTE_MINIMA_CAMPO_PX,
  agruparFinalReciboLegado,
  aplicarCompactacaoReciboLegadoA4,
  cssCompactacaoReciboLegadoA4,
  decidirCompactacaoReciboLegado,
  respirarLinhasEmBrancoTermoLegado,
  type LayoutReciboLegado,
} from "../../src/lib/recibo/compactacaoReciboVendaLegadoA4.ts";

// ------------------------------------------------------------------ cenários

const TERMO_CURTO = "TERMO DE GARANTIA\n\nLoja: Loja Exemplo\nAparelho: Apple iPhone 15 (IMEI 350000000000015)\n\nGarantia de 3 meses.\nNão cobre quedas, líquidos ou mau uso.";
const TERMO_LONGO = `
TERMOS DE GARANTIA

1. GARANTIA LEGAL (Código de Defesa do Consumidor - Lei 8.078/90)
   • Este produto possui garantia legal de 90 (noventa) dias, conforme Art. 26, II do CDC.
   • Cobre defeitos de fabricação ou vícios que comprometam o funcionamento do produto.

2. GARANTIA CONTRATUAL (3 meses)
   • Este produto possui garantia contratual adicional de 3 meses a partir da data desta venda.


3. DIREITOS DO CONSUMIDOR
   • Em caso de vício do produto, o consumidor pode exigir: substituição, devolução do valor pago ou abatimento.
   • Conserve este recibo como comprovante de compra.

4. EXCLUSÕES
   • Danos causados por quedas, impactos, contato com líquidos, uso inadequado ou modificações não autorizadas.

5. ATENDIMENTO
   Para exercer seus direitos de garantia, entre em contato através dos dados desta loja.
`;
const CHECKLIST = ["Tela", "Alto-falante", "Microfone", "Câmera Frontal", "Face ID", "Bateria", "Wi-Fi", "Touch Screen"];
const ACESSORIOS = ["Carregador USB-C 20W", "Película 3D", "Capinha Silicone", "Fone TWS", "Cabo USB-C", "Suporte", "Power Bank", "Película de Lente", "Capa Carteira"];

interface Caso {
  itens: number;
  troca: boolean;
  checklist: boolean;
  termo: "curto" | "longo";
}

const TROCA = `<div class="recibo-troca" style="margin:8px 0;padding:6px 8px"><div>TROCA DE APARELHO</div><div><strong>Aparelho recebido na troca:</strong> Apple iPhone 13 Pro Max</div><div>IMEI: 350000000000013</div></div>`;
const ASSINATURAS = (pdv: boolean) =>
  `<div class="recibo-assinaturas"><div${pdv ? ' class="assinatura-section"' : ""} style="margin-top:40px;text-align:center"><p>_________________________________________</p><p>Assinatura do Vendedor</p></div><div style="margin-top:40px;text-align:center"><p>_________________________________________</p><p>Assinatura do Comprador</p></div></div>`;
const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Corpo do DialogReimpressaoRecibo (Vendas). O termo de Vendas é fixo; "curto" usa um texto menor só para variar. */
function corpoVendas(c: Caso): string {
  const itens = [`<div class="recibo-section recibo-item-vendido"><h3>Produto Vendido (1/${c.itens})</h3><div class="recibo-info"><span>Produto:</span><span>Apple iPhone 15</span></div><div class="recibo-info"><span>IMEI:</span><span>350000000000015</span></div><div class="recibo-info"><span>Quantidade:</span><span>1</span></div><div class="recibo-info"><span>Valor Unitário:</span><span>R$ 4.900,00</span></div></div>`];
  for (let i = 1; i < c.itens; i++) {
    itens.push(`<div class="recibo-section recibo-item-vendido"><h3>Produto Vendido (${i + 1}/${c.itens})</h3><div class="recibo-info"><span>Produto:</span><span>${ACESSORIOS[i - 1]}</span></div><div class="recibo-info"><span>SKU:</span><span>SKU-${i}</span></div><div class="recibo-info"><span>Quantidade:</span><span>1</span></div><div class="recibo-info"><span>Valor Unitário:</span><span>R$ ${i}0,00</span></div></div>`);
  }
  const checklist = c.checklist
    ? `<div class="recibo-section"><h3>Estado do Aparelho na Venda</h3><div class="recibo-checklist">${CHECKLIST.map((l) => `<div class="recibo-checklist-item"><span class="recibo-checklist-icon">✅</span><span class="recibo-checklist-label">${l}</span></div>`).join("")}</div></div>`
    : "";
  const termo = `<div class="recibo-section recibo-termo"><h3>Termos de Garantia e Direitos do Consumidor</h3><div class="termos-garantia">${escapar(c.termo === "curto" ? TERMO_CURTO : TERMO_LONGO)}</div></div>`;
  return `<div class="recibo-header"><div class="recibo-cab"><div class="recibo-cab-nome">Loja Exemplo</div></div><div class="recibo-titulo-bloco"><h2>RECIBO DE VENDA</h2><p>Nº VD-000555</p></div></div><div class="recibo-section"><h3>Dados do Comprador</h3><div class="recibo-info"><span>Nome:</span><span>Cliente Teste</span></div></div>${itens.join("")}${checklist}${termo}<div class="recibo-total"><div>VALOR TOTAL: R$ 5.160,00</div></div>${c.troca ? TROCA : ""}${ASSINATURAS(false)}`;
}

/** Corpo do DialogReciboPDV. */
function corpoPDV(c: Caso): string {
  const nomes = ["Apple iPhone 15", ...ACESSORIOS].slice(0, c.itens);
  const itens = nomes.map((n, i) => `<div class="item-venda" style="padding:8px 0"><div class="item-nome" style="font-weight:500">${i + 1}. ${n}</div><div class="item-detalhes" style="display:flex;justify-content:space-between;font-size:12px;margin-top:4px"><span>1x R$ ${i + 1}0,00</span><span style="font-weight:500">R$ ${i + 1}0,00</span></div></div>`).join("");
  const termo = `<div class="termo-garantia-pdv-section" style="margin-top:20px;page-break-inside:avoid"><h3>Termo de Garantia — Apple iPhone 15</h3><div class="termo-garantia-pdv-texto">${escapar(c.termo === "curto" ? TERMO_CURTO : TERMO_LONGO)}</div></div>`;
  return `<div class="recibo-header"><div class="recibo-titulo-bloco"><h2>RECIBO DE VENDA</h2></div></div><div class="recibo-section"><h3 style="border-bottom:1px solid #9ca3af">Dados do Cliente</h3><div class="recibo-info" style="display:flex;margin:5px 0"><span>Nome:</span><span>Cliente Teste</span></div></div><div class="recibo-section"><h3>Itens da Venda (${c.itens} itens)</h3>${itens}</div><div class="resumo-section" style="margin-top:20px"><div class="resumo-linha"><span>Subtotal:</span><span>R$ 5.160,00</span></div>${c.troca ? TROCA : ""}<div class="resumo-linha total"><span>TOTAL:</span><span>R$ 5.160,00</span></div></div>${termo}${ASSINATURAS(true)}`;
}

const CASOS: Caso[] = [];
for (const itens of [1, 2, 4, 6, 10]) {
  for (const troca of [false, true]) {
    for (const checklist of [false, true]) {
      for (const termo of ["curto", "longo"] as const) CASOS.push({ itens, troca, checklist, termo });
    }
  }
}
const nome = (l: LayoutReciboLegado, c: Caso) => `${l} ${c.itens} item(ns)${c.troca ? " +troca" : ""}${c.checklist ? " +checklist" : ""} termo ${c.termo}`;
const corpo = (l: LayoutReciboLegado, c: Caso) => (l === "vendas" ? corpoVendas(c) : corpoPDV(c));
const CSS_BASE = "body { font-size: 13px; }";
const decisao = (nivel: NivelCompactacao, agruparFinal = false): DecisaoCompactacao => ({ nivel, agruparFinal, motivo: agruparFinal ? "duasFolhas" : "compactado" });

/** Texto visível do corpo (sem tags, espaços colapsados): o que a pessoa lê no papel. */
function textoVisivel(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

// ------------------------------------------------------------ escolha do nível

/**
 * Alturas (mm) por nível e do bloco final no nível 3, MEDIDAS no Google Chrome
 * (medir.playwright.mjs, mídia de impressão, 190 mm de largura, diálogos reais
 * com dados fictícios, rodada de 2026-12-23). O nível esperado é o que o app
 * escolheu nessa rodada e o PDF confirmou.
 */
const MEDIDAS_REAIS: { caso: string; alturas: [number, number, number, number]; finalN3: number; esperado: DecisaoCompactacao["motivo"]; nivel: number; agrupa: boolean }[] = [
  { caso: "pdv 1 item, termo curto da loja (venda curta: nada muda)", alturas: [230.8, 190.9, 184.2, 144.2], finalN3: 42.8, esperado: "cabe", nivel: 0, agrupa: false },
  { caso: "vendas 1 item sem checklist", alturas: [306.3, 258.4, 241.9, 169.5], finalN3: 96.1, esperado: "compactado", nivel: 1, agrupa: false },
  { caso: "vendas 1 item com checklist", alturas: [357.6, 300.8, 284, 196.6], finalN3: 96.1, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "pdv 2 itens", alturas: [311.2, 262, 250.4, 193.1], finalN3: 86.5, esperado: "compactado", nivel: 1, agrupa: false },
  { caso: "vendas 2 itens com checklist", alturas: [391.7, 329.3, 310.6, 205.6], finalN3: 96.1, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "vendas 4 itens + iPhone com checklist + termo (caso do vídeo)", alturas: [459.8, 386.2, 363.7, 215.3], finalN3: 96.1, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "vendas 4 itens sem checklist", alturas: [408.5, 343.7, 321.7, 188.2], finalN3: 96.1, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "vendas 4 itens + troca", alturas: [503.5, 429.4, 401.8, 254.9], finalN3: 135.8, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "pdv 4 itens + troca", alturas: [384.6, 329, 310.7, 241.9], finalN3: 86.5, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "pdv 4 itens, termo curto", alturas: [275.3, 226.6, 217.7, 159.9], finalN3: 42.8, esperado: "compactado", nivel: 1, agrupa: false },
  { caso: "pdv 4 itens, termo longo", alturas: [419.5, 356.9, 338.7, 259.7], finalN3: 142.6, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "vendas 6 itens + troca", alturas: [571.7, 486.3, 455, 264.6], finalN3: 135.8, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "pdv 6 itens + troca", alturas: [414.2, 352.9, 333, 252.3], finalN3: 86.5, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "vendas 10 itens", alturas: [664.2, 556.9, 523.3, 244.5], finalN3: 96.1, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "pdv 10 itens", alturas: [429.7, 357.2, 339.7, 235], finalN3: 86.5, esperado: "compactado", nivel: 3, agrupa: false },
  { caso: "vendas 10 itens + troca (duas folhas)", alturas: [708, 600.1, 561.3, 284.1], finalN3: 135.8, esperado: "duasFolhas", nivel: 3, agrupa: true },
  { caso: "pdv 10 itens + troca (margem de segurança: agrupa)", alturas: [473.5, 400.5, 377.7, 273.3], finalN3: 86.5, esperado: "duasFolhas", nivel: 3, agrupa: true },
  { caso: "pdv 4 itens + troca, termo longo (duas folhas)", alturas: [463.3, 400.1, 376.7, 297.9], finalN3: 142.6, esperado: "duasFolhas", nivel: 3, agrupa: true },
  { caso: "pdv 10 itens + troca, termo longo (duas folhas)", alturas: [552.1, 471.5, 443.7, 329.4], finalN3: 142.6, esperado: "duasFolhas", nivel: 3, agrupa: true },
];

for (const m of MEDIDAS_REAIS) {
  Deno.test(`nível escolhido: ${m.caso}`, () => {
    const d = decidirCompactacaoReciboLegado({ alturasPorNivel: m.alturas, alturaFinalMm: m.finalN3 });
    assertEquals(d, { nivel: m.nivel as NivelCompactacao, agruparFinal: m.agrupa, motivo: m.esperado });
  });
}

Deno.test("decisão: exatamente no limite cabe; 0,1 mm acima vai para o próximo nível", () => {
  assertEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [LIMITE_UMA_FOLHA_HTML_MM, 1, 1, 1], alturaFinalMm: 10 }).nivel, 0);
  assertEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [LIMITE_UMA_FOLHA_HTML_MM + 0.1, LIMITE_UMA_FOLHA_HTML_MM, 1, 1], alturaFinalMm: 10 }).nivel, 1);
  assertEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [300, 280, LIMITE_UMA_FOLHA_HTML_MM, 1], alturaFinalMm: 10 }).nivel, 2);
});

Deno.test("decisão: bloco final maior que uma folha = documento de sempre (nível 0, sem agrupar)", () => {
  assertEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [900, 800, 700, 600], alturaFinalMm: LIMITE_UMA_FOLHA_HTML_MM + 1 }), { nivel: 0, agruparFinal: false, motivo: "finalMaiorQueFolha" });
});

Deno.test("decisão: medida ausente ou inválida = documento de sempre", () => {
  assertStrictEquals(decidirCompactacaoReciboLegado(null), SEM_COMPACTACAO);
  assertStrictEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [300, 280, 270], alturaFinalMm: 50 }), SEM_COMPACTACAO);
  assertStrictEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [300, Number.NaN, 270, 260], alturaFinalMm: 50 }), SEM_COMPACTACAO);
  assertStrictEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [300, 290, 280, 270], alturaFinalMm: null }), SEM_COMPACTACAO);
  assertStrictEquals(decidirCompactacaoReciboLegado({ alturasPorNivel: [0, 290, 280, 270], alturaFinalMm: 50 }), SEM_COMPACTACAO);
});

// --------------------------------------------- corpo e CSS por nível, cada caso

for (const layout of ["vendas", "pdv"] as const) {
  for (const c of CASOS) {
    Deno.test(`nada some e fim junto das assinaturas: ${nome(layout, c)}`, () => {
      const doc = { css: CSS_BASE, body: corpo(layout, c) };
      const textoAntes = textoVisivel(doc.body);
      // Nível 0 sem agrupar: o MESMO objeto (documento de sempre, byte a byte).
      assertStrictEquals(aplicarCompactacaoReciboLegadoA4(layout, doc, decisao(0)), doc);
      assertStrictEquals(aplicarCompactacaoReciboLegadoA4(layout, doc, SEM_COMPACTACAO), doc);
      for (let n = 1; n <= NIVEL_MAXIMO_COMPACTACAO; n++) {
        for (const agrupa of [false, true]) {
          const r = aplicarCompactacaoReciboLegadoA4(layout, doc, decisao(n as NivelCompactacao, agrupa));
          assertEquals(textoVisivel(r.body), textoAntes.replace(/\s+/g, " "), `texto mudou no nível ${n}${agrupa ? " agrupado" : ""}`);
          assert(r.css.startsWith(CSS_BASE), "o CSS de sempre continua na frente");
          assert(r.css.includes(`Compactação nível ${n}`));
          assertEquals(r.body.includes(CLASSE_FINAL_JUNTO_LEGADO), agrupa);
          assertEquals(r.body.includes(CLASSE_RESPIRO_TERMO_LEGADO), n >= 3 && /\n[ \t]*\n/.test(c.termo === "curto" ? TERMO_CURTO : TERMO_LONGO));
          if (agrupa) {
            // O envoltório começa no ÚLTIMO termo e vai até o fim (assinaturas incluídas).
            const i = r.body.indexOf(`<div class="${CLASSE_FINAL_JUNTO_LEGADO}">`);
            const bloco = r.body.slice(i);
            assert(bloco.includes("Assinatura do Comprador") && bloco.includes("Assinatura do Vendedor"));
            assert(bloco.includes(layout === "vendas" ? "recibo-termo" : "termo-garantia-pdv-section"), "o termo vai junto das assinaturas");
            assert(bloco.endsWith("</div></div>"));
            assert(r.css.includes(`.${CLASSE_FINAL_JUNTO_LEGADO} { page-break-inside: avoid; break-inside: avoid; }`));
          }
        }
      }
    });
  }
}

Deno.test("fim junto sem termo: começa no total (Vendas) / resumo (PDV); sem nada = corpo igual", () => {
  const vendas = `<div class="recibo-section">x</div><div class="recibo-total">T</div>${ASSINATURAS(false)}`;
  assertEquals(agruparFinalReciboLegado("vendas", vendas), `<div class="recibo-section">x</div><div class="${CLASSE_FINAL_JUNTO_LEGADO}"><div class="recibo-total">T</div>${ASSINATURAS(false)}</div>`);
  const pdv = `<div class="recibo-section">x</div><div class="resumo-section" style="margin-top:20px">T</div>${ASSINATURAS(true)}`;
  assertEquals(agruparFinalReciboLegado("pdv", pdv), `<div class="recibo-section">x</div><div class="${CLASSE_FINAL_JUNTO_LEGADO}"><div class="resumo-section" style="margin-top:20px">T</div>${ASSINATURAS(true)}</div>`);
  assertEquals(agruparFinalReciboLegado("vendas", "<p>nada</p>"), "<p>nada</p>");
});

Deno.test("dois termos no PDV: só o ÚLTIMO vai junto das assinaturas", () => {
  const t = (n: string) => `<div class="termo-garantia-pdv-section" style="margin-top:20px"><h3>${n}</h3></div>`;
  const r = agruparFinalReciboLegado("pdv", `<div class="resumo-section">R</div>${t("A")}${t("B")}${ASSINATURAS(true)}`);
  assert(r.indexOf("<h3>A</h3>") < r.indexOf(CLASSE_FINAL_JUNTO_LEGADO));
  assert(r.indexOf(CLASSE_FINAL_JUNTO_LEGADO) < r.indexOf("<h3>B</h3>"));
});

Deno.test("respiro do termo: só dentro do texto do termo, sem palavra a menos", () => {
  const fora = "<p>a</p>\n\n<p>b</p>";
  const vendas = `${fora}<div class="termos-garantia">\nA\n\nB\n   • c\n\n\nD\n</div>`;
  assertEquals(respirarLinhasEmBrancoTermoLegado("vendas", vendas), `${fora}<div class="termos-garantia">A<span class="${CLASSE_RESPIRO_TERMO_LEGADO}"></span>B\n   • c<span class="${CLASSE_RESPIRO_TERMO_LEGADO}"></span>D</div>`);
  const pdv = `<div class="termo-garantia-pdv-texto">X\n\nY</div><div class="termos-garantia">\n\nZ</div>`;
  assertEquals(respirarLinhasEmBrancoTermoLegado("pdv", pdv), `<div class="termo-garantia-pdv-texto">X<span class="${CLASSE_RESPIRO_TERMO_LEGADO}"></span>Y</div><div class="termos-garantia">\n\nZ</div>`);
});

// --------------------------------------------------------- limites de fonte

/** [seletor, font-size em px] de cada regra com font-size do CSS. */
function fontes(css: string): [string, number][] {
  return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap(([, sel, corpo]) => {
    const m = corpo.match(/font-size:\s*([\d.]+)px/);
    return m ? [[sel.trim().replace(/\/\*[\s\S]*?\*\/\s*/g, ""), Number(m[1])] as [string, number]] : [];
  });
}
const PX_POR_PT = 96 / 72;

for (const layout of ["vendas", "pdv"] as const) {
  Deno.test(`${layout}: termo nunca abaixo de 7 pt, campos nunca abaixo de ${FONTE_MINIMA_CAMPO_PX}px, espaço para assinar`, () => {
    for (let n = 0; n <= NIVEL_MAXIMO_COMPACTACAO; n++) {
      const css = cssCompactacaoReciboLegadoA4(layout, decisao(n as NivelCompactacao, true));
      for (const [sel, px] of fontes(css)) {
        if (/termo/.test(sel)) assert(px >= 7 * PX_POR_PT, `${sel}: ${px}px < 7 pt`);
        else assert(px >= FONTE_MINIMA_CAMPO_PX, `${sel}: ${px}px < ${FONTE_MINIMA_CAMPO_PX}px`);
      }
      // Termo do PDV já é 8px no documento de sempre: a compactação nunca mexe na letra dele.
      if (layout === "pdv") assert(!fontes(css).some(([sel]) => sel.includes("termo")), "fonte do termo do PDV mudou");
      for (const m of css.matchAll(/\.recibo-assinaturas > div \{[^}]*margin-top:\s*(\d+)px/g)) assert(Number(m[1]) >= ESPACO_ASSINATURA_COMPACTO_PX);
    }
    assertEquals(cssCompactacaoReciboLegadoA4(layout, decisao(0)), "");
  });
}

Deno.test("níveis cumulativos: o CSS do nível n contém o do nível n-1", () => {
  for (const layout of ["vendas", "pdv"] as const) {
    for (let n = 2; n <= NIVEL_MAXIMO_COMPACTACAO; n++) {
      assert(cssCompactacaoReciboLegadoA4(layout, decisao(n as NivelCompactacao)).startsWith(cssCompactacaoReciboLegadoA4(layout, decisao((n - 1) as NivelCompactacao))));
    }
  }
});
