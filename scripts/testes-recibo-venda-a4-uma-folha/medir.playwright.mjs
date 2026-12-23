// Recibo de venda A4 LEGADO (DialogReimpressaoRecibo em Vendas e DialogReciboPDV no PDV), diálogos
// REAIS na página dev/recibos-dialogos.html, Supabase simulado, dados fictícios: clica em "A4",
// captura o documento que iria para a janela de impressão, mede a altura do conteúdo (mm, mídia de
// impressão, largura útil de 190 mm = A4 com @page de 10 mm), imprime em PDF A4 no Chromium e conta
// as folhas; diz em que folha ficam as assinaturas e se a folha delas tem mais alguma coisa; confere
// que nenhum dado sumiu (itens, SKU, IMEI, checklist, total) no texto do PDF.
//
//   npx vite --port 8197 --strictPort --host 127.0.0.1            (na árvore a testar)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> PDFINFO=<binário pdfinfo> \
//     [CHROME_PATH=<chrome>] node scripts/testes-recibo-venda-a4-uma-folha/medir.playwright.mjs <rotulo> <pasta-saida>
//
// SO_LUGAR (vendas,pdv) e SO_CENARIO (ids de src/dev/recibosDialogos/cenariosDialogos.ts) limitam a rodada.
// FORMATO=80mm|58mm: só captura o documento térmico e mede a altura (para provar que ele não mudou).
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TERMOS } from "../testes-assinaturas-termo-garantia/termosTeste.ts";
import { aplicarCompactacaoReciboLegadoA4, agruparFinalReciboLegado, decidirCompactacaoReciboLegado } from "../../src/lib/recibo/compactacaoReciboVendaLegadoA4.ts";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const [rotulo = "arvore", saidaArg = "saida-recibo-venda-a4"] = process.argv.slice(2);
const SAIDA = path.resolve(saidaArg);
mkdirSync(SAIDA, { recursive: true });
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8197/dev/recibos-dialogos.html";
const PDFINFO = process.env.PDFINFO ?? path.join(process.env.HOME, "Downloads/harness-os-a4/pdfinfo");
const FORMATO = process.env.FORMATO ?? "A4";
const so = (nome, todos) => (process.env[nome] ? process.env[nome].split(",") : todos);
// cenario@termo: o termo da loja trocado (curto | medio | longo de testes-assinaturas-termo-garantia) — só o PDV
// usa o termo da loja; o de Vendas é fixo (TERMOS_GARANTIA_CDC).
const CENARIOS = ["simples", "troca", "garantia", "itens-1", "itens-2", "itens-4", "itens-4-troca", "itens-4-sem-checklist", "itens-6-troca", "itens-10", "itens-10-troca", "itens-4@curto", "itens-4@longo", "itens-4-troca@longo", "itens-10-troca@longo"];

const USUARIO = { id: "00000000-0000-4000-8000-0000000000aa", email: "loja.teste@exemplo.test" };
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
const JWT = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USUARIO.id, email: USUARIO.email, role: "authenticated", aud: "authenticated", exp })}.assinatura-ficticia`;
const SESSAO = { access_token: JWT, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "refresh-ficticio", user: { id: USUARIO.id, email: USUARIO.email, aud: "authenticated", role: "authenticated" } };

function filtrar(linhas, params) {
  return linhas.filter((l) =>
    [...params.entries()].every(([col, cond]) => {
      if (["select", "order", "limit", "offset"].includes(col)) return true;
      const v = l[col];
      if (cond.startsWith("eq.")) return String(v) === cond.slice(3);
      if (cond === "is.null") return v == null;
      if (cond.startsWith("in.(")) return cond.slice(4, -1).split(",").map((s) => s.replace(/^"|"$/g, "")).includes(String(v));
      return true;
    }));
}

async function contexto(navegador, tabelas, semMedicao = false) {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "America/Sao_Paulo", locale: "pt-BR" });
  // semMedicao: o iframe da medição do app não tem documento -> medição falha -> o app imprime o nível 0.
  if (semMedicao) await ctx.addInitScript(() => Object.defineProperty(HTMLIFrameElement.prototype, "contentDocument", { get: () => null }));
  await ctx.addInitScript(({ sessao }) => {
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(sessao));
    window.__impressoes = [];
    window.open = () => ({ document: { write: (h) => window.__impressoes.push(h), close: () => {} }, focus: () => {}, print: () => {}, close: () => {} });
  }, { sessao: SESSAO });
  await ctx.route("**/*", async (rota) => {
    const req = rota.request();
    const url = new URL(req.url());
    if (["127.0.0.1", "localhost"].includes(url.hostname) || url.protocol === "data:") return rota.continue();
    if (url.hostname.endsWith(".supabase.co")) {
      if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ status: 200, json: SESSAO.user });
      if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ status: 200, json: SESSAO });
      const m = url.pathname.match(/\/rest\/v1\/([a-z_]+)/);
      if (m && req.method() === "GET") {
        const linhas = m[1] in tabelas ? filtrar(tabelas[m[1]], url.searchParams) : [];
        if ((req.headers()["accept"] ?? "").includes("vnd.pgrst.object")) {
          return linhas.length === 1 ? rota.fulfill({ status: 200, json: linhas[0] }) : rota.fulfill({ status: 406, json: { code: "PGRST116", message: "0 ou várias linhas" } });
        }
        return rota.fulfill({ status: 200, json: linhas, headers: { "content-range": `0-${Math.max(0, linhas.length - 1)}/${linhas.length}` } });
      }
      return rota.fulfill({ status: 404, json: {} });
    }
    return rota.abort();
  });
  return ctx;
}

const norm = (s) => s.replace(/\s+/g, " ").trim();

/** Textos que TÊM de sair no recibo (nada some): nomes, SKUs, IMEI, rótulos do checklist, total. */
function esperados(tabelas, lugar) {
  const e = [];
  for (const p of tabelas.produtos) {
    if (!tabelas.vendas.some((v) => v.produto_id === p.id)) continue;
    e.push(p.nome);
    if (lugar === "vendas" && p.sku) e.push(p.sku);
  }
  const disp = tabelas.dispositivos.find((d) => d.id === "disp-1");
  if (lugar === "vendas" && disp?.imei) e.push(disp.imei);
  if (lugar === "vendas" && disp?.checklist) e.push("Estado do Aparelho na Venda", "Face ID", "Touch Screen", "Conectores");
  e.push("Assinatura do Vendedor", "Assinatura do Comprador");
  return e;
}

async function medir(navegador, html, prefixo, semPdf = false) {
  const ctx = await navegador.newContext({ viewport: { width: 800, height: 1100 } });
  await ctx.addInitScript(() => { window.print = () => {}; window.close = () => {}; });
  await ctx.route("**/*", (r) => (["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname) || r.request().url().startsWith("data:") ? r.continue() : r.abort()));
  const pg = await ctx.newPage();
  await pg.setContent(html, { waitUntil: "load" });
  await pg.waitForTimeout(300);
  await pg.emulateMedia({ media: "print" });
  await pg.setViewportSize({ width: Math.round((190 * 96) / 25.4), height: 1100 });
  await pg.waitForTimeout(150);
  // Altura do conteúdo: topo do body até o fim do último filho (a mesma conta de medirDocumentosA4).
  const [alturaMm, finalMm] = await pg.evaluate(() => {
    const b = document.body;
    const topo = b.getBoundingClientRect().top;
    let fundo = topo;
    for (const el of b.children) if (el.tagName !== "SCRIPT") fundo = Math.max(fundo, el.getBoundingClientRect().bottom);
    const fim = document.querySelector(".recibo-legado-final-junto");
    return [((fundo - topo) * 25.4) / 96, fim ? (fim.getBoundingClientRect().height * 25.4) / 96 : null];
  });
  const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
  if (semPdf) { await ctx.close(); return { alturaMm: r1(alturaMm), finalMm: r1(finalMm) }; }
  const arqPdf = path.join(SAIDA, `${prefixo}.pdf`);
  writeFileSync(arqPdf, await pg.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
  await pg.screenshot({ path: path.join(SAIDA, `${prefixo}.png`), fullPage: true });
  await ctx.close();
  return { alturaMm: r1(alturaMm), finalMm: r1(finalMm), info: JSON.parse(execFileSync(PDFINFO, [arqPdf, "-"]).toString()) };
}

// Google Chrome instalado (o navegador do cliente); CHROME_PATH troca.
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const navegador = await chromium.launch({ executablePath: CHROME });
const ctx0 = await navegador.newContext();
await ctx0.route("**/*", (r) => (["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname) ? r.continue() : r.fulfill({ status: 404, json: {} })));
const pg0 = await ctx0.newPage();
await pg0.goto(`${BASE}?lugar=pdv&cenario=simples`, { waitUntil: "networkidle" });
const TODAS_TABELAS = await pg0.evaluate(() => window.__cenariosDialogos);
await ctx0.close();

/** Altura (mm) do documento térmico na largura do papel (mídia de impressão). */
async function medirTermico(navegador, html) {
  const ctx = await navegador.newContext({ viewport: { width: Math.round((Number.parseInt(FORMATO, 10) * 96) / 25.4), height: 1100 } });
  await ctx.addInitScript(() => { window.print = () => {}; window.close = () => {}; });
  await ctx.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.continue() : r.abort()));
  const pg = await ctx.newPage();
  await pg.emulateMedia({ media: "print" });
  await pg.setContent(html, { waitUntil: "load" });
  await pg.waitForTimeout(300);
  const mm = await pg.evaluate(() => (document.documentElement.scrollHeight * 25.4) / 96);
  await ctx.close();
  return Math.round(mm * 10) / 10;
}

/** Clica no botão do formato no diálogo real e devolve o documento que iria para a janela de impressão. */
async function capturar(navegador, tabelas, lugar, cenario, semMedicao) {
  const ctx = await contexto(navegador, { ...tabelas, user_roles: [] }, semMedicao);
  try {
    const pg = await ctx.newPage();
    await pg.goto(`${BASE}?lugar=${lugar}&cenario=${cenario}`, { waitUntil: "networkidle" });
    await pg.waitForSelector("[role=dialog]");
    const botao = pg.getByRole("button", { name: FORMATO, exact: true });
    await botao.waitFor();
    await pg.waitForFunction(() => [...document.querySelectorAll("button")].every((b) => !b.disabled || b.textContent.trim() !== "A4"), null, { timeout: 15000 });
    await pg.waitForTimeout(600);
    await botao.click();
    await pg.waitForFunction(() => window.__impressoes.length > 0, null, { timeout: 10000 });
    return (await pg.evaluate(() => window.__impressoes))[0];
  } finally {
    await ctx.close();
  }
}

/**
 * Documento nível 0 (medição do app desligada) -> aplica cada nível com o módulo puro, mede na
 * impressão (altura e, no nível 3, o bloco final) e passa pela mesma regra do app.
 */
async function medirNiveis(navegador, html0, lugar) {
  const iCss = html0.indexOf("<style>") + "<style>".length;
  const fCss = html0.indexOf("  </style>", iCss);
  const iBody = html0.indexOf("<body>\n  ") + "<body>\n  ".length;
  const fBody = html0.lastIndexOf("\n  <script>");
  if (iCss < 7 || fCss < 0 || iBody < 10 || fBody < iBody) return {};
  const doc = { css: html0.slice(iCss, fCss), body: html0.slice(iBody, fBody) };
  const alturas = [];
  let finalN3 = null;
  for (let n = 0; n <= 3; n++) {
    const d = aplicarCompactacaoReciboLegadoA4(lugar, doc, { nivel: n, agruparFinal: false, motivo: "compactado" });
    const html = html0.slice(0, iCss) + d.css + html0.slice(fCss, iBody) + agruparFinalReciboLegado(lugar, d.body) + html0.slice(fBody);
    const m = await medir(navegador, html, "", true);
    alturas.push(m.alturaMm);
    if (n === 3) finalN3 = m.finalMm;
  }
  return { alturasPorNivel: alturas, finalN3, decisao: decidirCompactacaoReciboLegado({ alturasPorNivel: alturas, alturaFinalMm: finalN3 }) };
}

const linhas = [];
const falhas = [];
for (const variante of so("SO_CENARIO", CENARIOS)) {
  const [cenario, termo] = variante.split("@");
  const base = TODAS_TABELAS[cenario];
  if (!base) { falhas.push(`${cenario}: cenário não existe nesta árvore`); continue; }
  const tabelas = termo
    ? { ...base, configuracoes_loja: base.configuracoes_loja.map((c) => ({ ...c, termo_garantia_dispositivo_config: { modo: "livre", termo_com_garantia: TERMOS[termo], termo_sem_garantia: "Venda sem garantia contratual." } })) }
    : base;
  for (const lugar of so("SO_LUGAR", ["vendas", "pdv"])) {
    if (termo && lugar !== "pdv") continue;
    const id = `${lugar}-${cenario}${termo ? `-termo-${termo}` : ""}`;
    if (FORMATO !== "A4") {
      const html = await capturar(navegador, tabelas, lugar, cenario, false);
      writeFileSync(path.join(SAIDA, `${rotulo}-${FORMATO}-${id}.html`), html);
      const altura = await medirTermico(navegador, html);
      linhas.push({ id, formato: FORMATO, alturaMm: altura });
      console.log(`${id} ${FORMATO}: ${altura} mm`);
      continue;
    }
    try {
      const html = await capturar(navegador, tabelas, lugar, cenario, false);
      const porNivel = await medirNiveis(navegador, await capturar(navegador, tabelas, lugar, cenario, true), lugar);
      writeFileSync(path.join(SAIDA, `${rotulo}-${id}.html`), html);
      const { alturaMm, info } = await medir(navegador, html, `${rotulo}-${id}`);
      const textos = info.textos.map(norm);
      const tudo = textos.join(" ");
      const folhaAss = textos.findIndex((t) => t.includes("Assinatura do Vendedor")) + 1;
      // Folha das assinaturas com algo além delas (termo, total...)? Tira as linhas de assinatura e vê o que sobra.
      const restoFolhaAss = folhaAss ? norm(textos[folhaAss - 1].replace(/_+/g, "").replace(/Assinatura do (Vendedor|Comprador)/g, "")) : "";
      const sumiram = esperados(tabelas, lugar).filter((t) => !tudo.includes(norm(t)));
      const nivel = Number((html.match(/Compactação nível (\d)/g) ?? []).pop()?.slice(-1) ?? 0);
      const agrupado = html.includes('class="recibo-legado-final-junto"');
      const r = { id, alturaMm, folhas: info.paginas, nivel, agrupado, folhaAssinaturas: folhaAss, assinaturasSozinhas: folhaAss > 1 && restoFolhaAss.length < 20, sumiram, ...porNivel };
      linhas.push(r);
      // A regra aplicada às alturas medidas na impressão tem de dar o mesmo que o app escolheu medindo na tela.
      if (porNivel.decisao && (porNivel.decisao.nivel !== nivel || porNivel.decisao.agruparFinal !== agrupado)) {
        falhas.push(`${id}: app escolheu nível ${nivel}${agrupado ? "+junto" : ""}, a regra com as alturas da impressão dá ${porNivel.decisao.nivel}${porNivel.decisao.agruparFinal ? "+junto" : ""}`);
      }
      if (sumiram.length) falhas.push(`${id}: sumiu ${sumiram.join(", ")}`);
      if (r.assinaturasSozinhas) falhas.push(`${id}: assinaturas sozinhas na folha ${folhaAss}`);
      console.log(`${id}: níveis 0-3 = ${porNivel.alturasPorNivel?.join(" / ")} mm (fim no 3: ${porNivel.finalN3} mm) -> app: ${alturaMm} mm, ${info.paginas} folha(s), nível ${nivel}${agrupado ? " + fim junto" : ""}, assinaturas na folha ${folhaAss}${r.assinaturasSozinhas ? "  <- SOZINHAS" : ""}${sumiram.length ? `  <- SUMIU: ${sumiram.join(", ")}` : ""}`);
    } catch (e) {
      falhas.push(`${id}: ${e.message.split("\n")[0]}`);
      console.log(`${id}: ERRO ${e.message.split("\n")[0]}`);
    }
  }
}
await navegador.close();
writeFileSync(path.join(SAIDA, `resumo-${rotulo}.json`), JSON.stringify({ linhas, falhas }, null, 1));
console.log(falhas.length ? `${falhas.length} falha(s):\n${falhas.join("\n")}` : "OK");
process.exit(falhas.length ? 1 : 0);
