// deno test -A --no-check --config scripts/testes-assinaturas-termo-garantia/deno.json scripts/testes-assinaturas-termo-garantia/
// Regra pura que escolhe o nível de compactação do recibo / termo de garantia
// de dispositivo em A4 (ou o agrupamento do fim do termo com as assinaturas).
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  AREA_CONTEUDO_PDF_MM,
  CLASSE_FINAL_JUNTO,
  CLASSE_RESPIRO_TERMO,
  ESCALAS_PDF_A4,
  FONTE_MINIMA_TERMO_NIVEL3_PT,
  FONTE_MINIMA_TERMO_PT,
  LIMITE_UMA_FOLHA_HTML_MM,
  LIMITE_UMA_FOLHA_PDF_MM,
  NIVEL_MAXIMO_COMPACTACAO,
  SEM_COMPACTACAO,
  agruparTermoFinalEAssinaturas,
  aplicarCompactacaoReciboDispositivoA4,
  cssCompactacaoReciboDispositivoA4,
  decidirCompactacao,
  decisaoMudaDocumento,
  linhasDoBlocoFinal,
  respirarLinhasEmBrancoDoTermo,
  type MedidasCompactacao,
  CLASSE_FINAL_JUNTO_RECIBO_NOVO,
  CSS_COMPACTO_RECIBO_NOVO,
  CSS_FINAL_JUNTO_RECIBO_NOVO,
  agruparGarantiaFinalReciboNovo,
  cssMedicaoReciboNovo,
  decidirCompactacaoReciboNovo,
} from "../../src/lib/recibo/compactacaoReciboVendaA4.ts";

const L = LIMITE_UMA_FOLHA_PDF_MM;
const med = (alturas: (number | null | undefined)[], final: number | null | undefined = 40): MedidasCompactacao => ({ alturasPorNivel: alturas, alturaFinalMm: final });

Deno.test("constantes: 4 níveis, limites com folga, termo nunca abaixo de 7 pt (8 pt no nível 3)", () => {
  assertEquals(NIVEL_MAXIMO_COMPACTACAO, 3);
  assertEquals(ESCALAS_PDF_A4.length, 4);
  assert(LIMITE_UMA_FOLHA_PDF_MM < 280 && AREA_CONTEUDO_PDF_MM === 280 - 15);
  assert(LIMITE_UMA_FOLHA_HTML_MM < 277 - 8);
  for (const e of ESCALAS_PDF_A4) assert(e.fonteTermoPt >= FONTE_MINIMA_TERMO_PT);
  assert(ESCALAS_PDF_A4[3].fonteTermoPt >= FONTE_MINIMA_TERMO_NIVEL3_PT && FONTE_MINIMA_TERMO_NIVEL3_PT === 8);
  // Níveis 0 a 2 = os números de antes (linha em branco do termo = passo de sempre).
  assertEquals(ESCALAS_PDF_A4[0], { passoLinha: 5, fonteLinhaPt: 9, passoTermo: 4, passoBrancoTermo: 4, fonteTermoPt: 8, avancoTitulo: 9, aposFaixa: 6, aposSecao: 3, aposTermo: 6, aposTotal: 10, antesAssinaturas: 10, margemTopo: 15, aposAssinaturas: 12 });
  assertEquals(ESCALAS_PDF_A4[1], { passoLinha: 4.4, fonteLinhaPt: 9, passoTermo: 3.5, passoBrancoTermo: 3.5, fonteTermoPt: 8, avancoTitulo: 8.5, aposFaixa: 4, aposSecao: 1.5, aposTermo: 3, aposTotal: 8, antesAssinaturas: 7, margemTopo: 15, aposAssinaturas: 12 });
  assertEquals(ESCALAS_PDF_A4[2], { passoLinha: 4, fonteLinhaPt: 8.5, passoTermo: 3.1, passoBrancoTermo: 3.1, fonteTermoPt: 7, avancoTitulo: 8.2, aposFaixa: 4, aposSecao: 1.5, aposTermo: 3, aposTotal: 8, antesAssinaturas: 7, margemTopo: 15, aposAssinaturas: 12 });
  // Cada nível ocupa menos (ou igual) que o anterior. Exceção de propósito: no
  // nível 3 o termo volta a 8 pt (entrelinha 3,25 mm em vez dos 3,1 mm do nível 2,
  // compensada pela linha em branco de 1,2 mm) e o título volta ao avanço do nível 0.
  const excecoes = new Set(["3:fonteTermoPt", "3:passoTermo", "3:avancoTitulo"]);
  for (let n = 1; n < ESCALAS_PDF_A4.length; n++) {
    for (const k of Object.keys(ESCALAS_PDF_A4[0]) as (keyof (typeof ESCALAS_PDF_A4)[0])[]) {
      if (excecoes.has(`${n}:${k}`)) continue;
      assert(ESCALAS_PDF_A4[n][k] <= ESCALAS_PDF_A4[n - 1][k], `${k} nível ${n}`);
    }
  }
  // Entrelinha do termo no nível 3 nunca menor que 1,15 × a letra (o padrão do jsPDF; 1 pt = 0,3528 mm).
  assert(ESCALAS_PDF_A4[3].passoTermo >= 1.15 * ESCALAS_PDF_A4[3].fonteTermoPt * 0.3528 - 1e-9);
  // Título de seção (caixa de 6 mm): a 1ª linha não encosta na caixa (8,2 mm só serve até 7 pt).
  for (const e of ESCALAS_PDF_A4) assert(e.avancoTitulo >= (e.fonteTermoPt > 7 || e.fonteLinhaPt > 8.5 ? 8.5 : 8.2), JSON.stringify(e));
  // Depois da linha das assinaturas o rótulo fica 5 mm abaixo: sobra pelo menos 2 mm.
  for (const e of ESCALAS_PDF_A4) assert(e.aposAssinaturas >= 7);
});

Deno.test("cabe sem compactar: nível 0, sem agrupamento (documento de sempre)", () => {
  const d = decidirCompactacao(med([200, 180, 170, 160]), L);
  assertEquals(d, { nivel: 0, agruparFinal: false, motivo: "cabe" });
  assertEquals(decisaoMudaDocumento(d), false);
  // Exatamente no limite ainda cabe.
  assertEquals(decidirCompactacao(med([L, 250, 240, 230]), L).nivel, 0);
});

Deno.test("cabe no nível 1", () => {
  // Medidas reais do PDF: termo padrão, 1 aparelho (Y final 308,3 / 271 / 252,5).
  assertEquals(decidirCompactacao(med([308.3, 271, 252.5, 240]), L), { nivel: 1, agruparFinal: false, motivo: "compactado" });
  assertEquals(decidirCompactacao(med([L + 0.1, L, 240, 230]), L).nivel, 1);
});

Deno.test("cabe só no nível 2", () => {
  assertEquals(decidirCompactacao(med([310, 280, 268, 250]), L), { nivel: 2, agruparFinal: false, motivo: "compactado" });
  assert(decisaoMudaDocumento(decidirCompactacao(med([310, 280, 268, 250]), L)));
});

Deno.test("cabe só no nível 3", () => {
  // Medidas reais do PDF: termo padrão + troca, 1 aparelho (nível 2 = 278,2 mm).
  assertEquals(decidirCompactacao(med([340.3, 298.6, 278.2, 260]), L), { nivel: 3, agruparFinal: false, motivo: "compactado" });
  assertEquals(decidirCompactacao(med([L + 3, L + 2, L + 1, L]), L).nivel, 3);
});

Deno.test("não cabe nem no nível 3: volta ao nível 0 e agrupa fim do termo + assinaturas", () => {
  const d = decidirCompactacao(med([500, 430, 400, 390], 45), L, AREA_CONTEUDO_PDF_MM);
  assertEquals(d, { nivel: 0, agruparFinal: true, motivo: "duasFolhas" });
  assert(decisaoMudaDocumento(d));
  // Bloco final maior que uma folha: não há o que agrupar → documento de sempre.
  assertEquals(decidirCompactacao(med([500, 430, 400, 390], 300), L, AREA_CONTEUDO_PDF_MM), { nivel: 0, agruparFinal: false, motivo: "finalMaiorQueFolha" });
  // Sem área informada, vale o próprio limite.
  assertEquals(decidirCompactacao(med([500, 430, 400, 390], L + 1), L).agruparFinal, false);
});

Deno.test("medida inválida ou ausente = nível 0 sem agrupamento", () => {
  for (const m of [
    null,
    undefined,
    med([]),
    med([200, 180, 170]),
    med([200, 180, 170, 160, 150]),
    med([null, 180, 170, 160]),
    med([200, undefined, 170, 160]),
    med([200, 180, NaN, 160]),
    med([200, 180, 170, NaN]),
    med([Infinity, 180, 170, 160]),
    med([0, 180, 170, 160]),
    med([-5, 180, 170, 160]),
    med([500, 430, 400, 390], null),
    { alturasPorNivel: [500, 430, 400, 390], alturaFinalMm: undefined },
    med([500, 430, 400, 390], NaN),
    med([500, 430, 400, 390], 0),
  ]) {
    assertEquals(decidirCompactacao(m, L), SEM_COMPACTACAO, JSON.stringify(m));
    assertEquals(decisaoMudaDocumento(decidirCompactacao(m, L)), false);
  }
  assertEquals(decidirCompactacao(med([200, 180, 170, 160]), NaN), SEM_COMPACTACAO);
  assertEquals(decidirCompactacao(med([200, 180, 170, 160]), L, 0), SEM_COMPACTACAO);
});

Deno.test("linhasDoBlocoFinal: último bloco, estendido até 3 linhas com texto, limitado ao que cabe", () => {
  const termo = ["TERMO", "", "1. A", "  • a1", "", "4. EXCLUSÕES", "  • x", "  • y", "  • z", "", "Para acionamento."];
  // Último bloco tem 1 linha → leva o bloco de antes junto (4. EXCLUSÕES): 6 linhas (com a em branco).
  assertEquals(linhasDoBlocoFinal(termo, 100), 6);
  // Bloco final já com 3 linhas basta.
  assertEquals(linhasDoBlocoFinal(["a", "", "b", "c", "d"], 100), 3);
  // Sem linha em branco: o termo inteiro.
  assertEquals(linhasDoBlocoFinal(["a", "b"], 100), 2);
  // Linhas em branco no fim não contam como bloco.
  assertEquals(linhasDoBlocoFinal(["a", "", "b", "c", "d", "", ""], 100), 5);
  // Termo curto inteiro com menos de 3 linhas: tudo.
  assertEquals(linhasDoBlocoFinal(["a", "", "b"], 100), 3);
  // Limite do que cabe na folha.
  assertEquals(linhasDoBlocoFinal(termo, 4), 4);
  assertEquals(linhasDoBlocoFinal(termo, 4.9), 4);
  // Nada cabe / termo vazio = nada a agrupar.
  assertEquals(linhasDoBlocoFinal(termo, 0), 0);
  assertEquals(linhasDoBlocoFinal(termo, NaN), 0);
  assertEquals(linhasDoBlocoFinal([], 10), 0);
});

Deno.test("HTML antigo: nível 0 sem agrupamento = CSS e corpo idênticos (mesmo objeto)", () => {
  const doc = { css: "body{}", body: '<div class="recibo-print-termo-box">T</div><div class="recibo-print-assinaturas">A</div>' };
  assertEquals(cssCompactacaoReciboDispositivoA4(decidirCompactacao(med([200, 180, 170, 160]), LIMITE_UMA_FOLHA_HTML_MM)), "");
  assertEquals(cssCompactacaoReciboDispositivoA4(null), "");
  assert(aplicarCompactacaoReciboDispositivoA4(doc, { nivel: 0, agruparFinal: false, motivo: "cabe" }) === doc);
  assert(aplicarCompactacaoReciboDispositivoA4(doc, SEM_COMPACTACAO) === doc);
  assert(aplicarCompactacaoReciboDispositivoA4(doc, undefined) === doc);
});

Deno.test("HTML antigo: CSS por nível só mexe em espaçamento/fonte, termo continua 9px, nada escondido", () => {
  const n1 = cssCompactacaoReciboDispositivoA4({ nivel: 1, agruparFinal: false, motivo: "compactado" });
  const n2 = cssCompactacaoReciboDispositivoA4({ nivel: 2, agruparFinal: false, motivo: "compactado" });
  const n3 = cssCompactacaoReciboDispositivoA4({ nivel: 3, agruparFinal: false, motivo: "compactado" });
  const g = cssCompactacaoReciboDispositivoA4({ nivel: 0, agruparFinal: true, motivo: "duasFolhas" });
  assert(n1 && n2.startsWith(n1) && n2.length > n1.length);
  assert(n3.startsWith(n2) && n3.length > n2.length);
  // O nível 3 só acrescenta espaçamento: nenhuma letra muda.
  assert(!/font-size/.test(n3.slice(n2.length)), n3.slice(n2.length));
  assert(n3.includes(`.${CLASSE_RESPIRO_TERMO} { display: block; height: 3px; }`));
  assert(!n1.includes(CLASSE_FINAL_JUNTO) && !n2.includes(CLASSE_FINAL_JUNTO) && !n3.includes(CLASSE_FINAL_JUNTO));
  assert(g.includes(`.${CLASSE_FINAL_JUNTO} { page-break-inside: avoid; break-inside: avoid; }`));
  assert(!g.includes("padding") && !g.includes("font-size"));
  for (const css of [n1, n2, n3, g]) {
    assert(!/display\s*:\s*none|visibility|opacity|overflow\s*:\s*hidden|height\s*:\s*0/.test(css), css);
    // Todo seletor é recibo-print-* (o CSS do #print-root vai para a página viva).
    for (const sel of css.replace(/\/\*[^*]*\*\//g, "").match(/[^{}]+(?=\{)/g) ?? []) {
      for (const s of sel.split(",")) assert(s.trim().startsWith(".recibo-print-"), s);
    }
  }
  // Fonte do termo nunca muda no HTML (já é 9px ≈ 6,75 pt).
  for (const css of [n1, n2, n3]) assert(!/recibo-print-termo-body[^}]*font-size/.test(css));
  // Assinaturas: espaço para assinar (altura da linha) intocado.
  for (const css of [n1, n2, n3]) assert(!css.includes("assinatura-linha"));
});

Deno.test("HTML antigo nível 3: linhas em branco do termo viram respiro; nenhuma palavra muda", () => {
  const termo = "TERMO<br><br>Loja: X<br>CNPJ: Y<br><br><br>1. GARANTIA<br>   • a<br> <br>Fim";
  const corpo = `<div class="recibo-print-field-value">a<br><br>b</div><div class="recibo-print-termo-box"><div class="recibo-print-termo-body">${termo}</div></div><div class="recibo-print-termo-body">A<br><br>B</div>`;
  const r = respirarLinhasEmBrancoDoTermo(corpo);
  const resp = `<span class="${CLASSE_RESPIRO_TERMO}"></span>`;
  assertEquals(r, `<div class="recibo-print-field-value">a<br><br>b</div><div class="recibo-print-termo-box"><div class="recibo-print-termo-body">TERMO${resp}Loja: X<br>CNPJ: Y${resp}1. GARANTIA<br>   • a${resp}Fim</div></div><div class="recibo-print-termo-body">A${resp}B</div>`);
  // O texto (sem tags) é o mesmo, palavra por palavra.
  const palavras = (h: string) => h.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean);
  assertEquals(palavras(r), palavras(corpo));
  // Termo sem linha em branco: igual.
  assertEquals(respirarLinhasEmBrancoDoTermo('<div class="recibo-print-termo-body">a<br>b</div>'), '<div class="recibo-print-termo-body">a<br>b</div>');
  // Só o nível 3 mexe no corpo.
  const doc = { css: "c", body: corpo };
  for (const nivel of [1, 2] as const) assertEquals(aplicarCompactacaoReciboDispositivoA4(doc, { nivel, agruparFinal: false, motivo: "compactado" }).body, corpo);
  assertEquals(aplicarCompactacaoReciboDispositivoA4(doc, { nivel: 3, agruparFinal: false, motivo: "compactado" }).body, r);
  // Agrupamento (nível 0) também não mexe nas linhas em branco.
  assert(!aplicarCompactacaoReciboDispositivoA4(doc, { nivel: 0, agruparFinal: true, motivo: "duasFolhas" }).body.includes(CLASSE_RESPIRO_TERMO));
});

Deno.test("HTML antigo: agrupamento envolve o ÚLTIMO termo + assinaturas num bloco", () => {
  const corpo = 'X<div class="recibo-print-termo-box" style="margin-bottom: 12px;">T1</div>\n<div class="recibo-print-termo-box" style="margin-bottom: 12px;">T2</div>\n<!-- ASSINATURAS -->\n<div class="recibo-print-assinaturas">A</div>';
  const agrupado = agruparTermoFinalEAssinaturas(corpo);
  assertEquals(agrupado, `X<div class="recibo-print-termo-box" style="margin-bottom: 12px;">T1</div>\n<div class="${CLASSE_FINAL_JUNTO}"><div class="recibo-print-termo-box" style="margin-bottom: 12px;">T2</div>\n<!-- ASSINATURAS -->\n<div class="recibo-print-assinaturas">A</div></div>`);
  // Tirando o envoltório, o corpo é o mesmo (nada some).
  assertEquals(agrupado.replace(`<div class="${CLASSE_FINAL_JUNTO}">`, "").replace(/<\/div>$/, ""), corpo);
  // Sem termo: corpo de sempre.
  assertEquals(agruparTermoFinalEAssinaturas("<div>sem termo</div>"), "<div>sem termo</div>");
  const r = aplicarCompactacaoReciboDispositivoA4({ css: "c", body: corpo }, { nivel: 0, agruparFinal: true, motivo: "duasFolhas" });
  assertEquals(r.body, agrupado);
  assert(r.css.startsWith("c") && r.css.includes(CLASSE_FINAL_JUNTO));
});

Deno.test("recibo novo: agrupa a ÚLTIMA garantia + textos + assinaturas + rodapé", () => {
  const g = (n: string) => `<section class="rvn-painel rvn-garantia"><svg></svg><div>${n}</div></section>`;
  const ass = '<section class="rvn-assinaturas"><div class="rvn-assinatura">A</div></section>';
  const rod = '<footer class="rvn-rodape"><div>R</div></footer>';
  const textos = '<section class="rvn-textos"><div>T</div></section>';
  const html = `<div class="rvn"><div class="rvn-corpo">${g("1")}${g("2")}${textos}${ass}${rod}</div></div>`;
  assertEquals(
    agruparGarantiaFinalReciboNovo(html),
    `<div class="rvn"><div class="rvn-corpo">${g("1")}<div class="${CLASSE_FINAL_JUNTO_RECIBO_NOVO}">${g("2")}${textos}${ass}${rod}</div></div></div>`,
  );
  // Sem rodapé logo depois: só até as assinaturas.
  const semRodape = `<div class="rvn-corpo">${g("1")}${ass}</div>`;
  assertEquals(agruparGarantiaFinalReciboNovo(semRodape), `<div class="rvn-corpo"><div class="${CLASSE_FINAL_JUNTO_RECIBO_NOVO}">${g("1")}${ass}</div></div>`);
  // Sem garantia ou sem assinaturas: HTML de sempre.
  assertEquals(agruparGarantiaFinalReciboNovo(`<div>${ass}${rod}</div>`), `<div>${ass}${rod}</div>`);
  assertEquals(agruparGarantiaFinalReciboNovo(`<div>${g("1")}${rod}</div>`), `<div>${g("1")}${rod}</div>`);
  // Nada some: tirando o envoltório, igual.
  assertEquals(agruparGarantiaFinalReciboNovo(html).replace(`<div class="${CLASSE_FINAL_JUNTO_RECIBO_NOVO}">`, "").replace(`${rod}</div></div></div>`, `${rod}</div></div>`), html);
  assert(CSS_FINAL_JUNTO_RECIBO_NOVO.includes(`.${CLASSE_FINAL_JUNTO_RECIBO_NOVO} { page-break-inside: avoid; break-inside: avoid; }`));
});

Deno.test("recibo novo: cabe = nada muda; só compacto cabe = compacta; nenhum = agrupa o fim", () => {
  assertEquals(decidirCompactacaoReciboNovo(250, 240, 80), { nivel: 0, agruparFinal: false, motivo: "cabe" });
  // Medidas reais: termo padrão + troca (275,7 → 258,6 mm).
  const c = decidirCompactacaoReciboNovo(275.7, 258.6, 90.6);
  assert(c.nivel > 0 && !c.agruparFinal && c.motivo === "compactado");
  // Termo longo + troca (306,8 → 286,8 mm): agrupa no espaçamento de sempre.
  assertEquals(decidirCompactacaoReciboNovo(306.8, 286.8, 121.6), { nivel: 0, agruparFinal: true, motivo: "duasFolhas" });
  assertEquals(decidirCompactacaoReciboNovo(500, 480, 300).agruparFinal, false);
  assertEquals(decidirCompactacaoReciboNovo(undefined, 240, 80), SEM_COMPACTACAO);
  assertEquals(decidirCompactacaoReciboNovo(296, undefined, 80), SEM_COMPACTACAO);
  assertEquals(decidirCompactacaoReciboNovo(296, 280, null), SEM_COMPACTACAO);
  assertEquals(decidirCompactacaoReciboNovo(NaN, 240, 80), SEM_COMPACTACAO);
  assertEquals(cssMedicaoReciboNovo("a @media print { x } @media (max-width: 600px) { y } @media print{z}"), "a @media all { x } @media (max-width: 600px) { y } @media all{z}");
});

Deno.test("recibo novo: CSS compacto só espaçamento, só no @media print, só classes rvn-*", () => {
  const css = CSS_COMPACTO_RECIBO_NOVO.trim();
  assert(css.startsWith("@media print {") && css.endsWith("}"));
  assert(!/font-size|display|visibility|opacity|overflow|column/.test(css), css);
  const interno = css.slice("@media print {".length, -1);
  for (const sel of interno.match(/[^{}]+(?=\{)/g) ?? []) for (const s of sel.split(",")) assert(s.trim().startsWith(".rvn-"), s);
  // Medição: vira @media all, como o resto do CSS de impressão.
  assert(cssMedicaoReciboNovo(CSS_COMPACTO_RECIBO_NOVO).includes("@media all {"));
});
