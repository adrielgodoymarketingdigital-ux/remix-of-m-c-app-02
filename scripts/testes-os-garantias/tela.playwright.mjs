// Aba Garantias da OS: a página REAL de OS (dev/os-garantias.html) com o Supabase
// simulado DENTRO da página (src/dev/osGarantias/mock.ts). Dados 100% fictícios;
// o CSP da página bloqueia rede externa; qualquer gravação é recusada e conta como falha.
//
//   npx vite --port 8241 --strictPort --host 127.0.0.1        (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-os-garantias/tela.playwright.mjs <pasta-capturas> [chromium|webkit|ambos]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-os-garantias");
const NAVEGADORES = (process.argv[3] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [process.argv[3]];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8241/dev/os-garantias.html";
mkdirSync(SAIDA, { recursive: true });

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 400)); } };
// Ruído conhecido da página de teste (não é da aba): SDK externo barrado pelo CSP de propósito.
const ruido = (t) => /onesignal|Content Security Policy|ERR_NETWORK_CHANGED|Download the React DevTools/i.test(t);

async function abrir(navegador, tipo, { largura, altura, query = "" }) {
  const movel = largura < 600;
  const ctx = await navegador.newContext({
    viewport: { width: largura, height: altura }, deviceScaleFactor: 2,
    isMobile: movel && tipo === "chromium", hasTouch: movel, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  const page = await ctx.newPage();
  const erros = [];
  page.on("console", (m) => { if (m.type() === "error" && !ruido(m.text())) erros.push(m.text().slice(0, 300)); });
  page.on("pageerror", (e) => erros.push(String(e).slice(0, 300)));
  await page.goto(`${BASE}${query ? `?${query}` : ""}`);
  await page.waitForSelector("[data-aba-garantias]", { timeout: 30000 });
  return { ctx, page, erros };
}

async function esperarLista(page) {
  await page.waitForFunction(() => !document.querySelector("[data-garantias-carregando]"), null, { timeout: 15000 });
  await page.waitForTimeout(250);
}

const numeros = (page, desktop) =>
  page.$$eval(desktop ? "[data-linha-garantia] td:first-child button" : "[data-cartao-garantia] .font-mono", (els) => els.map((e) => e.textContent.trim()));
const selos = (page) => page.$$eval("[data-selo-garantia]", (els) => els.map((e) => `${e.dataset.seloGarantia}:${e.textContent.trim()}`));
const contadores = (page) => page.$$eval("[data-filtro-garantia]", (els) => els.map((e) => `${e.dataset.filtroGarantia}=${e.lastElementChild.textContent.trim()}`));
const semRolagemHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 0.5);

async function capturar(page, nome) {
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SAIDA, `${nome}.png`), fullPage: true });
  console.log("  📷", `${nome}.png`);
}

async function filtro(page, f) {
  await page.click(`[data-filtro-garantia="${f}"]`);
  await esperarLista(page);
}

async function alvosDeToque(page) {
  return page.evaluate(() => {
    const pequenos = [];
    const sel = "[data-aba-garantias] button, [data-aba-garantias] input, [data-aba-garantias] [role=combobox]";
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.height < 43.5) pequenos.push(`${el.tagName}.${(el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 30)}=${r.height}`);
    }
    // Aba "Garantias" do celular: 28 px visíveis, área de toque de 44 px (after:-inset-y-2).
    const aba = document.querySelector('[data-aba-os="garantias"]');
    const r = aba.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cobre = [r.top + r.height / 2 - 21, r.top + r.height / 2 + 21].every((y) => aba.contains(document.elementFromPoint(cx, y)));
    return { pequenos, abaCobre44: cobre, abaAltura: r.height };
  });
}

async function main() {
  for (const tipo of NAVEGADORES) {
    console.log(`\n### ${tipo}`);
    const navegador = await pw[tipo].launch();
    const sufixo = tipo === "chromium" ? "" : `-${tipo}`;

    // ── Computador, claro ────────────────────────────────────────────────
    {
      const { ctx, page, erros } = await abrir(navegador, tipo, { largura: 1280, altura: 800 });
      await esperarLista(page);
      ok((await contadores(page)).join(" ") === "ativas=10 ate7=3 ate30=5 encerradas=5", "contadores por filtro", await contadores(page));
      const n = await numeros(page, true);
      ok(n[0] === "#4100" && n.at(-1) === "#4109" && n.length === 10, "ativas: vence hoje no topo, sem data no fim", n);
      const s = await selos(page);
      ok(s[0] === "vermelho:Vence hoje" && s[1] === "laranja:Falta 1 dia" && s[2] === "laranja:Faltam 3 dias" && s[3] === "amarelo:Faltam 12 dias" && s[4] === "verde:Faltam 20 dias", "selos com texto e faixa", s);
      ok(s.includes("verde:Faltam 365 dias") && s.at(-1) === "neutra:Sem data de entrega", "365 dias e sem data", s);
      ok((await page.locator("[data-estimada]").count()) === 2, "2 datas estimadas (data no caixa e histórico)");
      ok(await semRolagemHorizontal(page), "sem rolagem horizontal");
      await capturar(page, `desktop-claro-ativas${sufixo}`);

      await filtro(page, "ate7");
      ok((await numeros(page, true)).join() === "#4100,#4101,#4102", "até 7 dias", await numeros(page, true));
      await capturar(page, `desktop-claro-ate7${sufixo}`);
      await filtro(page, "ate30");
      ok((await numeros(page, true)).length === 5, "até 30 dias = 5");
      await capturar(page, `desktop-claro-ate30${sufixo}`);
      await filtro(page, "encerradas");
      const enc = await selos(page);
      ok(enc[0] === "vermelho:Venceu há 1 dia" && enc.includes("vermelho:Venceu há 3 dias") && enc.some((x) => x.startsWith("cinza:Encerrada em")), "encerradas: recente vermelha, antiga cinza com data", enc);
      ok((await numeros(page, true)).length === 5, "encerradas = 5 (4 do servidor + 1 da fronteira)");
      await capturar(page, `desktop-claro-encerradas${sufixo}`);

      await filtro(page, "ativas");
      await page.click("[data-ordem-garantia]");
      await page.getByRole("option", { name: "Entregue mais recente" }).click();
      await esperarLista(page);
      ok((await numeros(page, true))[0] === "#4106", "ordenação: entregue mais recente", await numeros(page, true));
      await page.click("[data-ordem-garantia]");
      await page.getByRole("option", { name: "Vencimento mais próximo" }).click();

      await page.fill('input[aria-label="Buscar nas garantias"]', "Galaxy");
      await esperarLista(page);
      const galaxy = await numeros(page, true);
      ok(galaxy.length === 2 && galaxy.every((x) => ["#4101", "#4106"].includes(x)), "busca por aparelho", galaxy);
      await page.fill('input[aria-label="Buscar nas garantias"]', "351000000015838");
      await esperarLista(page);
      ok((await numeros(page, true)).join() === "#4102", "busca por IMEI");
      await page.fill('input[aria-label="Buscar nas garantias"]', "não existe");
      await esperarLista(page);
      ok((await page.locator("[data-garantias-vazio]").count()) === 1, "busca sem resultado mostra estado vazio");
      await capturar(page, `desktop-claro-busca-vazia${sufixo}`);
      await page.click('button[aria-label="Limpar busca"]');
      await esperarLista(page);

      // Teclado: Tab chega aos filtros com anel de foco visível.
      await page.locator('[data-filtro-garantia="ativas"]').focus();
      // Safari/WebKit só passa por botões com Option+Tab (preferência padrão do sistema).
      await page.keyboard.press(tipo === "webkit" ? "Alt+Tab" : "Tab");
      const foco = await page.evaluate(() => {
        const el = document.activeElement;
        return { filtro: el?.dataset?.filtroGarantia, anel: getComputedStyle(el).boxShadow };
      });
      ok(foco.filtro === "ate7" && foco.anel !== "none", "foco por teclado visível no filtro", foco);
      await page.keyboard.press("Enter");
      await esperarLista(page);
      ok((await numeros(page, true)).length === 3, "Enter no filtro focado aplica o filtro");
      await capturar(page, `desktop-claro-foco-teclado${sufixo}`);

      // Abrir a OS: mesmo diálogo de visualização das outras abas.
      await page.click("[data-linha-garantia] td:first-child button >> nth=0");
      const dialogo = await page.waitForSelector("[role=dialog]", { timeout: 10000 }).then(() => true).catch(() => false);
      ok(dialogo, "clicar abre a OS no diálogo de visualização");
      await capturar(page, `desktop-claro-abrir-os${sufixo}`);

      const reg = await page.evaluate(() => window.__garantias);
      ok(reg.gravacoes.length === 0, "nenhuma gravação", reg.gravacoes);
      ok(reg.consultas.filter((c) => c.includes("tempo_garantia=gt.0")).every((c) => c.includes("status=eq.entregue") && c.includes("user_id=eq.") && c.includes("deleted_at=is.null")), "consultas filtram loja, status e apagadas");
      ok(reg.consultas.some((c) => c.startsWith("GET os_audit_log") && c.includes("os-g-8") && !c.includes("os-g-7")), "histórico só das OS sem data_saida e sem data_caixa");
      ok(erros.length === 0, "sem erro no console", erros);
      await ctx.close();
    }

    // ── Computador, escuro ───────────────────────────────────────────────
    {
      const { ctx, page, erros } = await abrir(navegador, tipo, { largura: 1280, altura: 800, query: "tema=escuro" });
      await esperarLista(page);
      await capturar(page, `desktop-escuro-ativas${sufixo}`);
      await filtro(page, "encerradas");
      await capturar(page, `desktop-escuro-encerradas${sufixo}`);
      ok(erros.length === 0, "escuro: sem erro no console", erros);
      await ctx.close();
    }

    // ── Celular, claro e escuro ──────────────────────────────────────────
    for (const tema of ["claro", "escuro"]) {
      const { ctx, page, erros } = await abrir(navegador, tipo, { largura: 390, altura: 844, query: tema === "escuro" ? "tema=escuro" : "" });
      await esperarLista(page);
      ok((await page.locator("[data-cartao-garantia]").count()) === 10, `celular ${tema}: 10 cartões`);
      ok(await semRolagemHorizontal(page), `celular ${tema}: sem rolagem horizontal`);
      const toque = await alvosDeToque(page);
      ok(toque.pequenos.length === 0, `celular ${tema}: alvos de toque ≥ 44 px`, toque.pequenos);
      ok(toque.abaCobre44, `celular ${tema}: aba Garantias com área de toque de 44 px`, toque);
      await capturar(page, `celular-${tema}-ativas${sufixo}`);
      for (const f of ["ate7", "ate30", "encerradas"]) {
        await filtro(page, f);
        ok(await semRolagemHorizontal(page), `celular ${tema} ${f}: sem rolagem horizontal`);
        await capturar(page, `celular-${tema}-${f}${sufixo}`);
      }
      ok(erros.length === 0, `celular ${tema}: sem erro no console`, erros);
      await ctx.close();
    }

    // ── Estados: vazio, carregando, espanhol, muitas encerradas, 22h30 ─────
    for (const [largura, altura, nome] of [[1280, 800, "desktop"], [390, 844, "celular"]]) {
      {
        const { ctx, page, erros } = await abrir(navegador, tipo, { largura, altura, query: "cenario=vazio" });
        await esperarLista(page);
        ok((await page.locator("[data-garantias-vazio]").count()) === 1 && (await contadores(page)).join(" ") === "ativas=0 ate7=0 ate30=0 encerradas=0", `${nome}: estado vazio`);
        await capturar(page, `${nome}-claro-vazio${sufixo}`);
        ok(erros.length === 0, `${nome} vazio: sem erro no console`, erros);
        await ctx.close();
      }
      {
        const { ctx, page } = await abrir(navegador, tipo, { largura, altura, query: "carregando=1" });
        await page.waitForTimeout(800);
        ok((await page.locator("[data-garantias-carregando]").count()) === 1, `${nome}: carregando`);
        await capturar(page, `${nome}-claro-carregando${sufixo}`);
        await ctx.close();
      }
      {
        const { ctx, page, erros } = await abrir(navegador, tipo, { largura, altura, query: "idioma=es" });
        await page.waitForFunction(() => document.querySelector('[data-filtro-garantia="ativas"]')?.textContent?.includes("Todas activas"), null, { timeout: 15000 }).catch(() => {});
        await esperarLista(page);
        const s = await selos(page);
        ok(s[0] === "vermelho:Vence hoy" && s.includes("laranja:Faltan 3 días"), `${nome}: espanhol`, s);
        ok(await semRolagemHorizontal(page), `${nome} espanhol: sem rolagem horizontal`);
        await capturar(page, `${nome}-claro-espanhol${sufixo}`);
        ok(erros.length === 0, `${nome} espanhol: sem erro no console`, erros);
        await ctx.close();
      }
    }
    {
      const { ctx, page, erros } = await abrir(navegador, tipo, { largura: 1280, altura: 800, query: "muitas=1" });
      await esperarLista(page);
      await filtro(page, "encerradas");
      ok((await numeros(page, true)).length === 50, "encerradas: 50 por vez");
      await page.click("[data-mostrar-mais-garantias]");
      await page.waitForFunction(() => document.querySelectorAll("[data-linha-garantia]").length >= 75, null, { timeout: 10000 }).catch(() => {});
      const total = await page.locator("[data-linha-garantia]").count();
      ok(total === 75, "Carregar mais traz a 2ª página (offset 50): 74 do servidor + 1 da fronteira", total);
      const reg = await page.evaluate(() => window.__garantias);
      ok(reg.consultas.some((c) => c.includes("offset=50&limit=50")), "2ª página pedida com offset=50");
      ok(erros.length === 0, "muitas: sem erro no console", erros);
      await ctx.close();
    }
    {
      // 22h30 de Brasília (UTC já é 02/12): continua "Vence hoje".
      const { ctx, page } = await abrir(navegador, tipo, { largura: 1280, altura: 800, query: "agora=2026-12-01T22:30:00-03:00" });
      await esperarLista(page);
      ok((await selos(page))[0] === "vermelho:Vence hoje", "22h30: ainda vence hoje (dia de Brasília)", await selos(page));
      await ctx.close();
    }
    await navegador.close();
  }
  console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
