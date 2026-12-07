// Busca de produto/peça da OS: dialogs REAIS (assistente e OS simplificada) na página de teste
// teste.local/app.html, Supabase simulado (pagina/mock.ts), dados fictícios, nada sai de localhost.
//
//   cp -R scripts/testes-os-busca-produto/pagina teste.local          (teste.local é ignorado pelo git)
//   npx vite --config teste.local/vite.config.ts --force               (porta 8116)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-os-busca-produto/tela.playwright.mjs <pasta> [porta] [esperado=branch|base]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const pasta = process.argv[2] ?? "capturas-busca-produto";
const porta = process.argv[3] ?? "8116";
const esperado = process.argv[4] ?? "branch";
mkdirSync(pasta, { recursive: true });
const BASE = `http://localhost:${porta}/teste.local/app.html?porta=${porta}`;
const DESKTOP = { width: 1280, height: 800 };
const CELULAR = { width: 390, height: 844 };

let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log(`${cond ? "ok  " : "FALHA"} ${msg}${!cond && extra !== undefined ? " " + JSON.stringify(extra) : ""}`);
  if (!cond) falhas++;
};
const navegador = await pw.chromium.launch();

async function abrir(params, viewport) {
  const celular = viewport.width < 768;
  const ctx = await navegador.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: "reduce", hasTouch: celular, isMobile: celular });
  const page = await ctx.newPage();
  const externas = []; const erros = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith("http://localhost:") || u.startsWith("data:") || u.startsWith("blob:")) return r.continue();
    externas.push(u); return r.abort();
  });
  page.on("pageerror", (e) => erros.push(e.message));
  await page.goto(`${BASE}&${params}`, { timeout: 180000, waitUntil: "domcontentloaded" });
  await page.waitForSelector('[role="dialog"]', { timeout: 60000 });
  await page.waitForTimeout(800);
  return { ctx, page, externas, erros };
}

const gatilho = (page) => page.getByRole("combobox").filter({ hasText: /buscar produto ou peça|Carregando/ });
async function irAoProduto(page, dialog) {
  if (dialog === "assistente") {
    for (let i = 0; i < 8 && !(await gatilho(page).isVisible()); i++) {
      await page.getByRole("button", { name: /Próximo/ }).click();
      await page.waitForTimeout(300);
    }
  }
  await gatilho(page).scrollIntoViewIfNeeded();
}
// Espera o botão sair de "Carregando..." (withRetry pode levar ~3 s).
async function esperarPronto(page) {
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll('[role="combobox"]')].find((x) => /buscar produto ou peça|Carregando/.test(x.textContent ?? ""));
    return b && !b.disabled;
  }, null, { timeout: 15000 });
}
const lista = (page) => page.locator("[cmdk-list]");
const itens = (page) => page.locator("[cmdk-item]");
const consultas = (page) => page.evaluate(() => window.__consultasProdutos);

for (const dialog of ["simplificada", "assistente"]) {
  for (const vp of [CELULAR, DESKTOP]) {
    const tag = `${dialog} ${vp.width}`;
    const extraDialog = dialog === "assistente" ? "&defeito=Tela%20quebrada" : "";

    // 1. Normal: lista chega, busca filtra, reabrir NÃO consulta de novo
    {
      const { ctx, page, externas, erros } = await abrir(`dialog=${dialog}${extraDialog}`, vp);
      await irAoProduto(page, dialog); await esperarPronto(page);
      const antes = await consultas(page);
      await gatilho(page).click();
      await lista(page).waitFor();
      ok((await itens(page).count()) === 4, `${tag} normal: 4 itens`, await itens(page).count());
      await page.locator("[cmdk-input]").fill("tela");
      await page.waitForTimeout(200);
      ok((await itens(page).first().textContent()).includes("Tela iPhone 13"), `${tag} normal: "tela" acha a Tela`);
      await page.screenshot({ path: `${pasta}/${esperado}-${dialog}-${vp.width}-normal.png` });
      await page.keyboard.press("Escape"); await page.waitForTimeout(200);
      await gatilho(page).click(); await page.waitForTimeout(400);
      ok((await consultas(page)) === antes, `${tag} normal: reabrir não consulta de novo`, { antes, depois: await consultas(page) });
      ok(externas.length === 0 && erros.length === 0, `${tag} normal: sem rede externa/erro`, { externas, erros });
      await ctx.close();
    }

    // 2. Rede caiu ao montar → mensagem + "Tentar de novo" → rede volta → lista
    {
      const { ctx, page } = await abrir(`dialog=${dialog}${extraDialog}&falha=rede`, vp);
      await irAoProduto(page, dialog); await esperarPronto(page);
      const tentativasMontagem = await consultas(page);
      await gatilho(page).click();
      await lista(page).waitFor();
      if (esperado === "base") {
        await page.waitForTimeout(400);
        ok(await page.getByText("Nenhum produto ou peça encontrado.").isVisible(), `${tag} rede (base): "Nenhum produto ou peça encontrado."`);
        ok((await consultas(page)) === tentativasMontagem, `${tag} rede (base): abrir não recarrega (sem nova tentativa)`, { tentativasMontagem, agora: await consultas(page) });
        await page.screenshot({ path: `${pasta}/${esperado}-${dialog}-${vp.width}-rede.png` });
      } else {
        // 3 da chamada atual (withRetry) + no máximo 1 de chamada anterior já em voo, que para ao ser substituída
        ok(tentativasMontagem >= 3 && tentativasMontagem <= 4, `${tag} rede: 3 tentativas ao montar (+1 de chamada substituída)`, tentativasMontagem);
        await page.getByText("Não foi possível carregar os produtos.").waitFor({ timeout: 15000 });
        ok((await consultas(page)) - tentativasMontagem === 3, `${tag} rede: abrir com erro recarrega (mais 3)`, { tentativasMontagem, agora: await consultas(page) });
        ok(!(await page.getByText("Nenhum produto ou peça encontrado.").isVisible()), `${tag} rede: sem "Nenhum produto..."`);
        const botao = page.getByRole("button", { name: "Tentar de novo" });
        ok(await botao.isVisible(), `${tag} rede: botão "Tentar de novo"`);
        await page.screenshot({ path: `${pasta}/${esperado}-${dialog}-${vp.width}-rede.png` });
        await page.evaluate(() => window.__consertar());
        await botao.click();
        await itens(page).first().waitFor({ timeout: 10000 });
        ok((await itens(page).count()) === 4, `${tag} rede: "Tentar de novo" traz os 4 itens`, await itens(page).count());
        ok(!(await page.getByText("Não foi possível carregar os produtos.").isVisible()), `${tag} rede: mensagem some`);
      }
      await ctx.close();
    }

    // 3. JWT vencido na 1ª carga → renova sessão → lista sem mensagem
    {
      const { ctx, page } = await abrir(`dialog=${dialog}${extraDialog}&falha=jwt`, vp);
      await irAoProduto(page, dialog); await esperarPronto(page);
      await page.waitForTimeout(800);
      await gatilho(page).click(); await lista(page).waitFor(); await page.waitForTimeout(500);
      const n = await itens(page).count();
      const refreshes = await page.evaluate(() => window.__refreshes);
      if (esperado === "base") {
        ok(n === 0 && (await page.getByText("Nenhum produto ou peça encontrado.").isVisible()), `${tag} jwt (base): lista vazia "Nenhum produto..."`, { n });
      } else {
        ok(n === 4, `${tag} jwt: renovou a sessão e trouxe 4 itens`, { n, refreshes });
        ok(refreshes >= 1, `${tag} jwt: refreshSession chamado`, refreshes);
      }
      await ctx.close();
    }

    // 4. JWT segue vencido mesmo renovando → mensagem, sem toast
    if (esperado === "branch") {
      const { ctx, page } = await abrir(`dialog=${dialog}${extraDialog}&falha=jwt-sempre`, vp);
      await irAoProduto(page, dialog); await esperarPronto(page);
      await page.waitForTimeout(800);
      await gatilho(page).click(); await lista(page).waitFor();
      await page.getByText("Não foi possível carregar os produtos.").waitFor({ timeout: 15000 });
      ok(true, `${tag} jwt-sempre: mensagem com "Tentar de novo"`);
      ok(!(await page.getByText("Erro ao carregar itens").isVisible()), `${tag} jwt-sempre: sem toast (erro de sessão segue sem toast)`);
      await page.screenshot({ path: `${pasta}/${esperado}-${dialog}-${vp.width}-jwt-sempre.png` });
      await ctx.close();
    }
  }
}
await navegador.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
