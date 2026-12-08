// Mede no Chromium (Playwright, mídia de impressão) o que gerar.tsx produziu e imprime em PDF.
// Nenhuma requisição sai da máquina (tudo que não for file:/data: é abortado).
//
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> [CHROME_PATH=<chrome>] node medir.mjs <pasta> <css-do-app> <ImpressaoOrdemServico.tsx>
//
// os/*.html  (A4 da OS): os dois caminhos do app, como em scripts/os-pagamento-duplo-exibicao —
//            desktop (window.print com o CSS do app; a OS é limitada a 277 mm, mede o corte) e
//            android (documento isolado com as regras filtradas + bloco inline do ImpressaoOrdemServico.tsx).
// doc/*.html documentos completos (cupom, recibos): altura do conteúdo e folhas no PDF.
// Também guarda o texto (para conferir o CNPJ) e as cores de borda usadas (para conferir as divisórias).
// Saída: <pasta>/medidas.json, <pasta>/pdf-html/*.pdf, <pasta>/png/*.png
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? "playwright");

const [pasta, cssApp, arquivoImpressao] = process.argv.slice(2);
const css = readFileSync(cssApp, "utf8");
const PX_POR_MM = 96 / 25.4;

function blocoAndroid() {
  const fonte = readFileSync(arquivoImpressao, "utf8");
  const ini = fonte.indexOf("/* Essential resets */");
  const fim = fonte.indexOf("</style>", ini);
  if (ini < 0 || fim < 0) throw new Error("bloco do Android não encontrado em ImpressaoOrdemServico.tsx");
  return fonte.slice(ini, fim)
    .replace(/\$\{isHorizontalMode[\s\S]*?\}mm; \}`\}/, "@page { size: A4 portrait; margin: 8mm; }")
    .replace(/\$\{layoutConfig\.duas_os_por_folha \? '0' : '4mm'\}/, "4mm")
    .replace(/\$\{[^}]*\}/g, "0");
}
const CSS_ANDROID = blocoAndroid();
if (CSS_ANDROID.includes("${")) throw new Error("sobrou interpolação no bloco do Android");
const FILTRO_ANDROID = ["impressao-", "cupom-", "print-", "@media print", "@page", "checklist", "silhueta", "avaria", ".text-xs", ".text-sm", ":root"];

const saidaPdf = path.join(pasta, "pdf-html");
const saidaPng = path.join(pasta, "png");
mkdirSync(saidaPdf, { recursive: true });
mkdirSync(saidaPng, { recursive: true });
const docDesktop = (corpo) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="print-root" class="print-root">${corpo}</div></body></html>`;
const contarPaginas = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const navegador = await chromium.launch({ executablePath: CHROME });
const contexto = await navegador.newContext({ viewport: { width: Math.round(194 * PX_POR_MM), height: 1200 }, deviceScaleFactor: 2 });
await contexto.route("**/*", (rota) => {
  const u = rota.request().url();
  return u.startsWith("file:") || u.startsWith("data:") ? rota.continue() : rota.abort();
});
const pagina = await contexto.newPage();
pagina.setDefaultTimeout(90000);
await pagina.emulateMedia({ media: "print" });
async function abrir(caminho, html) {
  writeFileSync(caminho, html);
  await pagina.goto(pathToFileURL(caminho).href);
  await pagina.evaluate(() => document.fonts.ready);
}

// Altura, corte, texto e as cores de borda visíveis (lado, estilo, largura, cor → quantos elementos).
async function medir(seletor) {
  return pagina.evaluate(([sel, pxmm]) => {
    const c = sel ? document.querySelector(sel) : document.body;
    if (!c) return null;
    const mm = (px) => Math.round((px / pxmm) * 100) / 100;
    const bordas = {};
    for (const el of [c, ...c.querySelectorAll("*")]) {
      const st = getComputedStyle(el);
      if (st.display === "none") continue;
      for (const lado of ["top", "right", "bottom", "left"]) {
        const w = parseFloat(st.getPropertyValue(`border-${lado}-width`));
        const estilo = st.getPropertyValue(`border-${lado}-style`);
        if (!w || estilo === "none" || estilo === "hidden") continue;
        const k = `${estilo} ${Math.round(w * 100) / 100}px ${st.getPropertyValue(`border-${lado}-color`)}`;
        bordas[k] = (bordas[k] ?? 0) + 1;
      }
    }
    const alturaPx = sel ? c.scrollHeight : Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    return {
      alturaConteudoMm: mm(alturaPx),
      cortadoMm: sel ? mm(Math.max(0, c.scrollHeight - c.clientHeight)) : 0,
      texto: c.innerText.replace(/\s+/g, " ").trim(),
      bordas,
    };
  }, [seletor, PX_POR_MM]);
}

const medidas = {};
const amostra = (nome) => /com-cnpj(-08)?$/.test(nome);

for (const arquivo of readdirSync(path.join(pasta, "os")).filter((f) => f.endsWith(".html")).sort()) {
  const nome = arquivo.replace(/\.html$/, "");
  const corpo = readFileSync(path.join(pasta, "os", arquivo), "utf8");
  const entrada = {};
  await abrir(path.join(saidaPdf, `${nome}.desktop.html`), docDesktop(corpo));
  entrada.desktop = await medir(".impressao-ordem-container");
  const pdfDesk = await pagina.pdf({ preferCSSPageSize: true, printBackground: true });
  entrada.desktop.paginas = contarPaginas(pdfDesk);
  writeFileSync(path.join(saidaPdf, `${nome}.desktop.pdf`), pdfDesk);
  if (amostra(nome)) await pagina.locator(".impressao-ordem-container").screenshot({ path: path.join(saidaPng, `${nome}.png`) });

  const printCSS = await pagina.evaluate((filtro) => {
    let saida = "";
    for (const folha of Array.from(document.styleSheets)) {
      for (const regra of Array.from(folha.cssRules || [])) {
        const t = regra.cssText;
        if (filtro.some((f) => t.includes(f))) saida += t + "\n";
      }
    }
    return saida;
  }, FILTRO_ANDROID);
  await abrir(
    path.join(saidaPdf, `${nome}.android.html`),
    `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${printCSS}\n${CSS_ANDROID}</style></head><body><div id="print-root">${corpo}</div></body></html>`,
  );
  entrada.android = await medir(".impressao-ordem-container");
  const pdfAnd = await pagina.pdf({ preferCSSPageSize: true, printBackground: true });
  entrada.android.paginas = contarPaginas(pdfAnd);
  writeFileSync(path.join(saidaPdf, `${nome}.android.pdf`), pdfAnd);
  medidas[nome] = entrada;
}

for (const arquivo of readdirSync(path.join(pasta, "doc")).filter((f) => f.endsWith(".html")).sort()) {
  const nome = arquivo.replace(/\.html$/, "");
  const termica = /80mm|cupom/.test(nome);
  // Janela baixa: com 1200 px o scrollHeight seria a altura da janela, não a do conteúdo.
  await pagina.setViewportSize({ width: Math.round((termica ? 80 : 210) * PX_POR_MM), height: 50 });
  const html = readFileSync(path.join(pasta, "doc", arquivo), "utf8");
  await abrir(path.join(saidaPdf, `${nome}.html`), html);
  const m = await medir(nome.startsWith("cupom-os") ? ".cupom-80mm-container" : null);
  const pdf = await pagina.pdf({ preferCSSPageSize: true, printBackground: true, ...(termica ? {} : { format: "A4" }) });
  m.paginas = contarPaginas(pdf);
  writeFileSync(path.join(saidaPdf, `${nome}.pdf`), pdf);
  if (amostra(nome)) {
    const largura = Math.round((termica ? 80 : 210) * PX_POR_MM);
    await pagina.setViewportSize({ width: largura, height: Math.ceil(m.alturaConteudoMm * PX_POR_MM) + 4 });
    await pagina.screenshot({ path: path.join(saidaPng, `${nome}.png`) });
  }
  medidas[nome] = { doc: m };
}
await navegador.close();
writeFileSync(path.join(pasta, "medidas.json"), JSON.stringify(medidas, null, 1));
console.log(`medidos: ${Object.keys(medidas).length} documentos em ${pasta}`);
