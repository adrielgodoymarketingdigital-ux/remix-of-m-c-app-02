// Fotos de dispositivo: o UploadFotosDispositivo REAL (dev/foto-dispositivo-branca.html)
// com o storage do Supabase simulado DENTRO da página (src/dev/fotoDispositivoBranca/mock.ts).
// Fotos 100% fictícias geradas por código; o CSP da página bloqueia rede externa.
//
//   npx vite --port 8251 --strictPort --host 127.0.0.1        (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-foto-dispositivo-branca/tela.playwright.mjs <pasta-capturas> [chromium|webkit|ambos]
//
// Casos: JPEG normal, PNG com transparência, JPEG de 12 MP, JPEG com EXIF de
// rotação (6), arquivo corrompido, "HEIC" (bytes que nenhum navegador abre),
// drawImage que não desenha (canvas em branco simulado) e navegador sem
// createImageBitmap. Para cada um: o que foi enviado (miniatura, principal ou
// original), content-type, e que NENHUM JPEG enviado é branco.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-foto-dispositivo-branca");
const NAVEGADORES = (process.argv[3] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [process.argv[3]];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8251/dev/foto-dispositivo-branca.html";
mkdirSync(SAIDA, { recursive: true });

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 500)); } };
const ruido = (t) => /Content Security Policy|Download the React DevTools|Failed to load resource|ERR_FILE_NOT_FOUND|blob:.*inexistente/i.test(t);

// ---------- fotos fictícias (geradas uma vez, no Chromium) ----------
async function gerarFixtures() {
  const nav = await pw.chromium.launch();
  const page = await nav.newPage();
  const r = await page.evaluate(async () => {
    const toB64 = async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
    const blob = (c, tipo, q) => new Promise((res) => c.toBlob(res, tipo, q));
    function cena(w, h) {
      const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#c0392b"); g.addColorStop(1, "#2980b9"); x.fillStyle = g; x.fillRect(0, 0, w, h);
      // ruído de "foto de verdade"
      const im = x.getImageData(0, 0, w, h); for (let i = 0; i < im.data.length; i += 4) { const n = (Math.random() * 50) | 0; im.data[i] = Math.min(255, im.data[i] + n); } x.putImageData(im, 0, 0);
      return c;
    }
    // JPEG com EXIF Orientation=6 (girar 90° horário): metade ESQUERDA preta, direita amarela.
    const e = document.createElement("canvas"); e.width = 300; e.height = 200; const ex = e.getContext("2d");
    ex.fillStyle = "#ffeb3b"; ex.fillRect(0, 0, 300, 200); ex.fillStyle = "#000"; ex.fillRect(0, 0, 150, 200);
    const exBuf = new Uint8Array(await (await blob(e, "image/jpeg", 0.95)).arrayBuffer());
    const tiff = [0x4D, 0x4D, 0, 0x2A, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]; const len = exif.length + 2;
    const app1 = [0xFF, 0xE1, (len >> 8) & 255, len & 255, ...exif];
    const comExif = new Uint8Array(exBuf.length + app1.length); comExif.set(exBuf.subarray(0, 2), 0); comExif.set(app1, 2); comExif.set(exBuf.subarray(2), 2 + app1.length);
    // PNG com transparência: metade esquerda transparente
    const p = cena(800, 600); p.getContext("2d").clearRect(0, 0, 400, 600);
    const aleatorio = (n) => Array.from({ length: n }, () => (Math.random() * 256) | 0);
    return {
      normal: await toB64(await blob(cena(1200, 900), "image/jpeg", 0.92)),
      png: await toB64(await blob(p, "image/png")),
      grande: await toB64(await blob(cena(4000, 3000), "image/jpeg", 0.9)),
      exif6: await toB64(new Blob([comExif])),
      corrompido: await toB64(new Blob([new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, ...aleatorio(6000)])])),
      heic: await toB64(new Blob([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, ...aleatorio(6000)])])),
    };
  });
  await nav.close();
  const b = (k) => Buffer.from(r[k], "base64");
  return {
    normal: { name: "foto-normal.jpg", mimeType: "image/jpeg", buffer: b("normal") },
    png: { name: "transparente.png", mimeType: "image/png", buffer: b("png") },
    grande: { name: "grande-12mp.jpg", mimeType: "image/jpeg", buffer: b("grande") },
    exif6: { name: "girada-exif6.jpg", mimeType: "image/jpeg", buffer: b("exif6") },
    corrompido: { name: "corrompido.jpg", mimeType: "image/jpeg", buffer: b("corrompido") },
    heic: { name: "IMG_0001.HEIC", mimeType: "image/heic", buffer: b("heic") },
  };
}

// ---------- página ----------
async function abrir(navegador, tipo, { largura = 1280, altura = 800, tema = "" } = {}) {
  const movel = largura < 600;
  const ctx = await navegador.newContext({
    viewport: { width: largura, height: altura }, deviceScaleFactor: 2,
    isMobile: movel && tipo === "chromium", hasTouch: movel, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  const page = await ctx.newPage();
  const erros = [];
  const consoleFotos = [];
  page.on("console", (m) => {
    if (m.text().includes("[fotos-dispositivo]")) consoleFotos.push(m.text());
    if (m.type() === "error" && !ruido(m.text())) erros.push(m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => erros.push(String(e).slice(0, 300)));
  await page.goto(`${BASE}${tema ? `?tema=${tema}` : ""}`);
  await page.waitForSelector("html[data-pronto='1'] [data-secao='cadastro']", { timeout: 30000 });
  await page.waitForTimeout(400);
  return { ctx, page, erros, consoleFotos };
}

/** Analisa os arquivos enviados a partir do índice `desde`. */
function analisarEnvios(page, desde) {
  return page.evaluate(async (desde) => {
    const reg = window.__fotos;
    const desenharReal = window.__drawImageReal ?? CanvasRenderingContext2D.prototype.drawImage;
    const bitmapReal = window.__createImageBitmapReal ?? window.createImageBitmap;
    const out = [];
    for (const e of reg.envios.slice(desde)) {
      const blob = reg.arquivos.get(e.caminho);
      const item = { ...e };
      if (e.contentType === "image/jpeg" && blob) {
        try {
          const bm = await bitmapReal(blob);
          const c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height;
          const x = c.getContext("2d"); desenharReal.call(x, bm, 0, 0);
          const d = x.getImageData(0, 0, c.width, c.height).data;
          let min = 255; for (let i = 0; i < d.length; i += 4) min = Math.min(min, d[i], d[i + 1], d[i + 2]);
          const px = (xx, yy) => Array.from(x.getImageData(xx, yy, 1, 1).data.slice(0, 3));
          item.largura = bm.width; item.altura = bm.height;
          item.branco = min >= 245; // todo pixel quase branco = JPEG em branco
          item.topo = px(Math.floor(bm.width / 2), 5); item.base = px(Math.floor(bm.width / 2), bm.height - 5);
          item.esquerda = px(5, Math.floor(bm.height / 2));
        } catch (err) { item.erroAnalise = String(err); }
      }
      out.push(item);
    }
    return out;
  }, desde);
}

async function enviarArquivo(page, arquivo) {
  const desde = await page.evaluate(() => window.__fotos.envios.length);
  const antesToasts = await page.locator("li[role='status']").count();
  await page.locator("input[type='file'][multiple]").setInputFiles(arquivo);
  await page.waitForFunction(() => /Fotos enviadas|Erro ao enviar/.test(document.body.innerText), null, { timeout: 30000 });
  await page.waitForTimeout(400);
  const toasts = await page.locator("li[role='status']").allInnerTexts();
  return { envios: await analisarEnvios(page, desde), toasts, novosToasts: toasts.length - antesToasts };
}

const ehV2 = (c) => /^v2-\d+-[a-z0-9]+\.jpg$/.test(c);
const ehThumb = (c) => /^v2-\d+-[a-z0-9]+_thumb\.jpg$/.test(c);
const ehOriginal = (c, ext) => new RegExp(`^0\\.\\d+\\.${ext}$`).test(c);
// Nada enviado pode ser um JPEG em branco. (O original corrompido nem decodifica: não é branco.)
const nenhumBranco = (envios) => envios.every((e) => e.branco !== true);
// O que o pipeline gera precisa decodificar E ter conteúdo.
const comprimidosComFoto = (envios) => envios.every((e) => e.branco === false);

async function casoComprimido(navegador, tipo, nome, arquivo, conferir, preparar) {
  console.log(`\n[${tipo}] ${nome}`);
  const { ctx, page, erros } = await abrir(navegador, tipo);
  if (preparar) await page.evaluate(preparar);
  const r = await enviarArquivo(page, arquivo);
  const [thumb, princ] = r.envios;
  ok(r.envios.length === 2, "enviou 2 arquivos (miniatura e principal)", r.envios);
  ok(thumb && ehThumb(thumb.caminho) && thumb.contentType === "image/jpeg", "1º = miniatura v2-…_thumb.jpg image/jpeg", thumb);
  ok(princ && ehV2(princ.caminho) && princ.contentType === "image/jpeg", "2º = principal v2-….jpg image/jpeg", princ);
  ok(comprimidosComFoto(r.envios), "nenhum JPEG branco (os dois decodificam e têm conteúdo)", r.envios);
  ok(princ && Math.max(princ.largura, princ.altura) <= 1600 && thumb && Math.max(thumb.largura, thumb.altura) <= 400, "principal ≤1600, miniatura ≤400", r.envios);
  ok(!r.toasts.some((t) => /confira/.test(t)), "sem aviso de HEIC/arquivo");
  conferir?.(r);
  // a nova foto aparece no grid como imagem (não como "Foto não carregou")
  const imgs = await page.locator("[data-secao='cadastro'] img").count();
  const quebradas = await page.locator("[data-secao='cadastro'] [data-foto-quebrada]").count();
  ok(imgs === 3 && quebradas === 1, "grid: 3 imagens + 1 quebrada (a semeada)", { imgs, quebradas });
  ok(erros.length === 0, "sem erro no console", erros);
  await ctx.close();
}

async function casoOriginal(navegador, tipo, nome, arquivo, { ext, contentType, aviso, preparar }) {
  console.log(`\n[${tipo}] ${nome}`);
  const { ctx, page, erros, consoleFotos } = await abrir(navegador, tipo);
  if (preparar) await page.evaluate(preparar);
  const r = await enviarArquivo(page, arquivo);
  ok(r.envios.length === 1 && ehOriginal(r.envios[0].caminho, ext), `enviou só o original 0.<n>.${ext}`, r.envios);
  ok(r.envios[0]?.contentType === contentType, `content-type ${contentType}`, r.envios[0]);
  ok(r.envios[0]?.bytes === arquivo.buffer.length, "bytes iguais ao arquivo escolhido (original intacto)", r.envios[0]);
  ok(nenhumBranco(r.envios), "nenhum JPEG branco", r.envios);
  const temAviso = r.toasts.some((t) => aviso && aviso.test(t));
  ok(aviso ? temAviso : !r.toasts.some((t) => /confira/.test(t)), aviso ? `aviso ao usuário (${aviso})` : "sem aviso (original é foto normal)", r.toasts);
  ok(consoleFotos.length > 0 && consoleFotos.every((t) => !/foto-normal|IMG_0001|corrompido|girada/.test(t)), "console: etapa/tipo/bytes, sem nome de arquivo", consoleFotos);
  ok(erros.length === 0, "sem erro no console", erros);
  await ctx.close();
  return r;
}

async function testar(tipo, fx) {
  const navegador = await pw[tipo].launch();
  await casoComprimido(navegador, tipo, "JPEG normal", fx.normal, (r) => {
    ok(r.envios[1].largura === 1200 && r.envios[1].altura === 900, "principal 1200×900 (não amplia)", r.envios[1]);
  });
  await casoComprimido(navegador, tipo, "PNG com transparência", fx.png, (r) => {
    const esq = r.envios[1].esquerda;
    ok(esq.every((v) => v >= 245), "área transparente virou branca (não preta)", esq);
  });
  await casoComprimido(navegador, tipo, "JPEG grande (12 MP, 4000×3000)", fx.grande, (r) => {
    ok(r.envios[1].largura === 1600 && r.envios[1].altura === 1200, "principal 1600×1200", r.envios[1]);
  });
  await casoComprimido(navegador, tipo, "JPEG com EXIF Orientation=6", fx.exif6, (r) => {
    const p = r.envios[1];
    ok(p.largura === 200 && p.altura === 300, "principal em pé 200×300 (EXIF aplicado)", p);
    ok(p.topo.every((v) => v < 60) && p.base[0] > 200 && p.base[1] > 200, "metade preta foi para o topo (giro de 90° horário)", { topo: p.topo, base: p.base });
  });
  await casoOriginal(navegador, tipo, "arquivo corrompido", fx.corrompido, { ext: "jpg", contentType: "image/jpeg", aviso: /não pôde ser aberta/ });
  await casoOriginal(navegador, tipo, "HEIC que o navegador não abre", fx.heic, { ext: "heic", contentType: "image/heic", aviso: /HEIC/ });
  await casoOriginal(navegador, tipo, "HEIC sem tipo informado (Chrome no Windows)", { ...fx.heic, mimeType: "" }, { ext: "heic", contentType: "image/heic", aviso: /HEIC/ });
  await casoOriginal(navegador, tipo, "canvas em branco simulado (drawImage não desenha)", fx.normal, {
    ext: "jpg", contentType: "image/jpeg", aviso: null,
    preparar: () => { window.__drawImageReal = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function () {}; },
  });
  await casoComprimido(navegador, tipo, "sem createImageBitmap (cai no <img>) + EXIF", fx.exif6, (r) => {
    const p = r.envios[1];
    ok(p.largura === 200 && p.altura === 300 && p.topo.every((v) => v < 60), "<img> também aplica o EXIF", p);
  }, () => { window.__createImageBitmapReal = window.createImageBitmap; window.createImageBitmap = undefined; }).catch((e) => { falhas++; console.log("  ✗", String(e)); });
  await navegador.close();
}

async function telaEAcessibilidade(tipo, fx) {
  const navegador = await pw[tipo].launch();
  for (const [vp, largura, altura] of [["desktop", 1280, 800], ["celular", 390, 844]]) {
    for (const tema of ["claro", "escuro"]) {
      console.log(`\n[${tipo}] tela ${vp} ${tema}`);
      const { ctx, page, erros } = await abrir(navegador, tipo, { largura, altura, tema: tema === "escuro" ? "escuro" : "" });
      await page.waitForFunction(() => [...document.querySelectorAll("img")].every((i) => i.complete), null, { timeout: 10000 });
      const sem = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 0.5);
      ok(sem, "sem rolagem horizontal");
      ok(await page.locator("[data-foto-quebrada='reenviar']").count() === 1, "cadastro: foto quebrada vira 'Toque para reenviar'");
      ok(await page.locator("[data-foto-quebrada='aviso']").count() === 1, "lista: foto quebrada mostra 'Foto não carregou'");
      const carregadas = await page.evaluate(() => [...document.querySelectorAll("img")].filter((i) => i.naturalWidth > 0).map((i) => i.dataset.srcOriginal?.split("/").pop()));
      ok(carregadas.filter((n) => /_thumb\.jpg$/.test(n)).length === 2 && carregadas.includes("0.123456789.jpg"), "v2 usa a miniatura; foto antiga usa a própria URL", carregadas);
      await page.screenshot({ path: path.join(SAIDA, `${tipo}-${vp}-${tema}.png`), fullPage: true });
      console.log("  📷", `${tipo}-${vp}-${tema}.png`);
      if (vp === "desktop" && tema === "claro") {
        // foco por teclado: seletor de fotos e botão "Toque para reenviar"
        let achouInput = false; let achouReenvio = false; let anelInput = ""; let anelReenvio = "";
        for (let i = 0; i < 25 && !(achouInput && achouReenvio); i++) {
          // WebKit (como o Safari) só passa por botões no Tab com Option.
          await page.keyboard.press(tipo === "webkit" ? "Alt+Tab" : "Tab");
          const info = await page.evaluate(() => {
            const a = document.activeElement;
            if (!a) return {};
            if (a.matches("input[type='file'][multiple]")) {
              const l = document.querySelector(`label[for="${CSS.escape(a.id)}"]`);
              return { qual: "input", anel: l ? getComputedStyle(l).boxShadow : "" };
            }
            if (a.matches("[data-foto-quebrada='reenviar']")) return { qual: "reenvio", anel: getComputedStyle(a).boxShadow };
            return {};
          });
          if (info.qual === "input" && !achouInput) { achouInput = true; anelInput = info.anel; await page.screenshot({ path: path.join(SAIDA, `${tipo}-foco-adicionar.png`) }); }
          if (info.qual === "reenvio" && !achouReenvio) { achouReenvio = true; anelReenvio = info.anel; await page.screenshot({ path: path.join(SAIDA, `${tipo}-foco-reenviar.png`) }); }
        }
        ok(achouReenvio && anelReenvio && anelReenvio !== "none", "Tab chega no 'Toque para reenviar' com anel visível", anelReenvio);
        ok(achouInput && anelInput && anelInput !== "none", "Tab chega no 'Adicionar fotos' com anel visível", anelInput);
        // reenviar troca só a foto quebrada
        const desde = await page.evaluate(() => window.__fotos.envios.length);
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator("[data-foto-quebrada='reenviar']").click()]);
        await chooser.setFiles(fx.normal);
        await page.waitForFunction(() => /Foto reenviada/.test(document.body.innerText), null, { timeout: 20000 });
        await page.waitForTimeout(400);
        const envios = await analisarEnvios(page, desde);
        ok(envios.length === 2 && ehV2(envios[1].caminho) && nenhumBranco(envios), "reenvio: miniatura + principal v2, nada branco", envios);
        ok(await page.locator("[data-secao='cadastro'] [data-foto-quebrada]").count() === 0 && await page.locator("[data-secao='cadastro'] img").count() === 3, "reenvio: a 3ª posição agora mostra a foto");
        const remocoes = await page.evaluate(() => window.__fotos.remocoes.length);
        ok(remocoes === 0, "reenvio não apaga o arquivo antigo (cadastro ainda não salvo)");
        await page.screenshot({ path: path.join(SAIDA, `${tipo}-desktop-claro-apos-reenvio.png`), fullPage: true });
      }
      const bloqueadas = await page.evaluate(() => window.__fotos.bloqueadas);
      ok(bloqueadas.length === 0, "nenhuma requisição externa", bloqueadas);
      ok(erros.length === 0, "sem erro no console", erros);
      await ctx.close();
    }
  }
  await navegador.close();
}

const fx = await gerarFixtures();
for (const tipo of NAVEGADORES) {
  await testar(tipo, fx);
  await telaEAcessibilidade(tipo, fx);
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
