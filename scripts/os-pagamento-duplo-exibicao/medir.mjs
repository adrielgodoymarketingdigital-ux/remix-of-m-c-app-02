// Mede no Chromium (Playwright, mídia de impressão) as impressões geradas por gerar.tsx e imprime em PDF.
// Nenhuma requisição sai da máquina (tudo que não for file:/data: é abortado).
//
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> [CHROME_PATH=<chrome>] node medir.mjs <pasta-gerada> <css-do-app> <ImpressaoOrdemServico.tsx>
//
// A4 (Padrão, Tech, Personalizado): os dois caminhos do app —
//   desktop  window.print() com o CSS do app (OS limitada a 277 mm, o excesso é cortado: mede o corte);
//   android  documento isolado com as regras filtradas + "Essential resets" do ImpressaoOrdemServico.tsx
//            (aqui pode virar 2 folhas: conta as folhas).
// Cupom 80 mm: os dois passos de print80mm() — documento de prova com a altura de fallback, mede o
//   .cupom-80mm-container, e documento final com @page 80 mm × (altura + 10 mm). Conta as folhas
//   e confere que nenhuma linha passa da largura.
// Saída: <pasta>/medidas.json, <pasta>/pdf-html/*.pdf e <pasta>/png/*.png (amostra *-08).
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

// Mesma conta de resolverAlturaCupom80mm (paper-size-utils.ts): medida + 10 mm, entre 30 e 500 mm.
const alturaCupomMm = (px) => {
  const mm = px / PX_POR_MM;
  return Number.isFinite(mm) && mm >= 30 && mm <= 500 ? Math.min(mm + 10, 500) : 400;
};

const saidaPdf = path.join(pasta, "pdf-html");
const saidaPng = path.join(pasta, "png");
mkdirSync(saidaPdf, { recursive: true });
mkdirSync(saidaPng, { recursive: true });
const docDesktop = (corpo) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div id="print-root" class="print-root">${corpo}</div></body></html>`;
const contarPaginas = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const navegador = await chromium.launch({ executablePath: CHROME });
const contexto = await navegador.newContext({ viewport: { width: Math.round(194 * PX_POR_MM), height: 1200 } });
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

// Recorte só do bloco da forma de pagamento (amostra), para ver o antes/depois de perto.
async function recorteForma(arquivo) {
  const bloco = pagina.locator("[data-bloco-forma]");
  if (await bloco.count()) await bloco.first().screenshot({ path: arquivo });
}

// Texto do bloco da forma de pagamento + se alguma linha do bloco passa da largura.
async function medir(seletor) {
  return pagina.evaluate(([sel, pxmm]) => {
    const c = document.querySelector(sel);
    if (!c) return null;
    const mm = (px) => Math.round((px / pxmm) * 100) / 100;
    const titulo = Array.from(c.querySelectorAll("h2, .cupom-section-title")).find((el) =>
      /^(forma de pagamento|pagamento)$/i.test(el.textContent.trim()),
    );
    const bloco = titulo ? titulo.closest(".impressao-block, .osr-card, .cupom-section") : null;
    if (bloco) bloco.setAttribute("data-bloco-forma", "");
    // Cupom com duas formas não tem .cupom-line-between: o próprio bloco é o conteúdo.
    const conteudoForma = bloco ? (bloco.querySelector(".impressao-block-content, .osr-card-body, .cupom-line-between") ?? bloco) : null;
    const caixa = conteudoForma?.getBoundingClientRect();
    const estouro = bloco
      ? Array.from(bloco.querySelectorAll("*")).some((el) => el.scrollWidth > el.clientWidth + 0.5 && getComputedStyle(el).overflow !== "visible")
        || (caixa && Array.from(bloco.querySelectorAll("span, p, div")).some((el) => el.getBoundingClientRect().right > caixa.right + 0.5 || el.scrollWidth > el.clientWidth + 0.5))
      : false;
    return {
      textoForma: conteudoForma ? conteudoForma.innerText.replace(/\s+/g, " ").trim() : null,
      alturaBlocoFormaMm: bloco ? mm(bloco.getBoundingClientRect().height) : null,
      estouroLargura: !!estouro,
      alturaConteudoMm: mm(c.scrollHeight),
      cortadoMm: mm(Math.max(0, c.scrollHeight - c.clientHeight)),
      alturaPx: c.getBoundingClientRect().height,
    };
  }, [seletor, PX_POR_MM]);
}

const medidas = {};
const arquivos = readdirSync(path.join(pasta, "html")).filter((f) => f.endsWith(".html") && !f.startsWith("osprint__")).sort();
for (const arquivo of arquivos) {
  const nome = arquivo.replace(/\.html$/, "");
  const corpo = readFileSync(path.join(pasta, "html", arquivo), "utf8");
  const amostra = /-08$/.test(nome);
  if (nome.startsWith("cupom__")) {
    await abrir(path.join(saidaPdf, `${nome}.prova.html`), corpo);
    const prova = await medir(".cupom-80mm-container");
    const alturaMm = alturaCupomMm(prova.alturaPx);
    const final = corpo.replace(/@page \{ size: 80mm [\d.]+mm; margin: 0; \}/, `@page { size: 80mm ${alturaMm}mm; margin: 0; }`);
    if (final === corpo) throw new Error("@page do cupom não encontrado");
    await abrir(path.join(saidaPdf, `${nome}.html`), final);
    const finalMedido = await medir(".cupom-80mm-container"); // marca o bloco no documento final (recorte)
    const pdf = await pagina.pdf({ preferCSSPageSize: true, printBackground: true });
    writeFileSync(path.join(saidaPdf, `${nome}.pdf`), pdf);
    medidas[nome] = { cupom: { ...prova, estouroLargura: prova.estouroLargura || finalMedido.estouroLargura, alturaPaginaMm: Math.round(alturaMm * 100) / 100, paginas: contarPaginas(pdf) } };
    if (amostra) {
      await pagina.setViewportSize({ width: Math.round(80 * PX_POR_MM), height: 1200 });
      await pagina.locator(".cupom-80mm-container").screenshot({ path: path.join(saidaPng, `${nome}.png`) });
      await recorteForma(path.join(saidaPng, `${nome}.forma.png`));
      await pagina.setViewportSize({ width: Math.round(194 * PX_POR_MM), height: 1200 });
    }
    continue;
  }
  const entrada = {};
  await abrir(path.join(saidaPdf, `${nome}.desktop.html`), docDesktop(corpo));
  entrada.desktop = await medir(".impressao-ordem-container");
  const pdfDesk = await pagina.pdf({ preferCSSPageSize: true, printBackground: true });
  entrada.desktop.paginas = contarPaginas(pdfDesk);
  writeFileSync(path.join(saidaPdf, `${nome}.desktop.pdf`), pdfDesk);
  if (amostra) {
    await pagina.locator(".impressao-ordem-container").screenshot({ path: path.join(saidaPng, `${nome}.png`) });
    await recorteForma(path.join(saidaPng, `${nome}.forma.png`));
  }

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
await navegador.close();
writeFileSync(path.join(pasta, "medidas.json"), JSON.stringify(medidas, null, 1));
console.log(`medidos: ${arquivos.length} documentos em ${pasta}`);
