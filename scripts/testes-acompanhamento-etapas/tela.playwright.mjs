// Linha do tempo do link de acompanhamento: a tela de verdade (dev/tracking-etapas.html),
// supabase.rpc trocado dentro da página por dados 100% fictícios. Toda requisição que
// não seja do próprio vite local é abortada (nada sai da máquina, nada é gravado).
//
//   npx vite --port 8232 --strictPort --host 127.0.0.1        (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-acompanhamento-etapas/tela.playwright.mjs <pasta> [antes|depois] [chromium|webkit|ambos]
//
// "antes" = mesma página com CardStatusOS/AcompanharCliente da origin/main (só fotos e
// leitura das etapas; as verificações de correção valem só para "depois").
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-tracking-etapas");
const FASE = process.argv[3] ?? "depois";
const NAVEGADORES = (process.argv[4] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [process.argv[4]];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8232/dev/tracking-etapas.html";
mkdirSync(SAIDA, { recursive: true });

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 500)); } };
const depois = FASE === "depois";

// Etapa acesa esperada (rótulo em negrito) por status, depois da correção.
const ESPERADO = {
  aguardando_aprovacao: "Recebida", em_andamento: "Em Reparo", finalizado: "Pronto", aguardando_retirada: "Pronto",
  entregue: "Entregue", garantia: "Pronto", cancelada: null, estornado: "(nenhuma)", aguardando_peca: "Em Reparo",
  minha_etapa: "Recebida",
};

async function abrir(nav, tipo, { largura, altura, query }) {
  const ctx = await nav.newContext({
    viewport: { width: largura, height: altura }, deviceScaleFactor: 2,
    isMobile: largura < 600 && tipo === "chromium", hasTouch: largura < 600, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  const externas = [];
  await ctx.route("**/*", (rota) => {
    const u = new URL(rota.request().url());
    if (u.hostname === "127.0.0.1" || u.protocol === "data:" || u.protocol === "blob:") return rota.continue();
    externas.push(`${rota.request().method()} ${u.host}${u.pathname}`);
    return rota.abort();
  });
  const page = await ctx.newPage();
  const erros = [];
  page.on("console", (m) => { if (m.type() === "error") erros.push(m.text()); });
  page.on("pageerror", (e) => erros.push(String(e)));
  await page.goto(`${BASE}?${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  return { ctx, page, erros, externas };
}

// Lê, de cada card, os rótulos da linha do tempo e qual está aceso (negrito).
const lerCards = (page) => page.$$eval("[data-status]", (els) => els.map((el) => {
  const rotulos = [...el.querySelectorAll("span.text-\\[9px\\]")];
  const aceso = rotulos.find((s) => s.style.fontWeight === "700");
  const linha = el.querySelector(".absolute.left-0.top-3\\.5.transition-all");
  return {
    status: el.getAttribute("data-status"),
    etapas: rotulos.map((s) => s.textContent),
    aceso: rotulos.length ? (aceso?.textContent ?? "(nenhuma)") : null,
    largura: linha ? linha.style.width : null,
    selo: el.querySelector("span.whitespace-nowrap")?.textContent ?? null,
  };
}));

const semRolagemH = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const tipo of NAVEGADORES) {
  console.log(`\n== ${tipo} (${FASE})`);
  const nav = await pw[tipo].launch();
  const relatorio = {};
  for (const tema of ["escuro", "claro"]) {
    for (const [disp, largura, altura] of [["celular", 390, 844], ["computador", 1280, 800]]) {
      const { ctx, page, erros, externas } = await abrir(nav, tipo, { largura, altura, query: `cena=cards&tema=${tema}` });
      const cards = await lerCards(page);
      relatorio[`${tema}-${disp}`] = cards;
      await page.screenshot({ path: path.join(SAIDA, `${FASE}-${tipo}-cards-${disp}-${tema}.png`), fullPage: true });
      ok(await semRolagemH(page), `${tema}/${disp}: sem rolagem horizontal`);
      ok(erros.length === 0, `${tema}/${disp}: sem erro no console`, erros);
      ok(externas.length === 0, `${tema}/${disp}: nenhuma requisição externa`, externas);
      if (depois) {
        for (const c of cards) {
          if (c.status === "cancelada") { ok(c.aceso === null, `cancelada: sem linha do tempo (aviso de cancelada)`); continue; }
          ok(JSON.stringify(c.etapas) === JSON.stringify(["Recebida", "Em Reparo", "Pronto", "Entregue"]), `${c.status}: 4 etapas, sem "Aguard. Peça"`, c.etapas);
          ok(c.aceso === ESPERADO[c.status], `${c.status}: etapa acesa = ${ESPERADO[c.status]}`, c.aceso);
          const w = parseFloat(c.largura ?? "");
          ok(w >= 0 && w <= 100, `${c.status}: largura da linha ${c.largura} entre 0 e 100%`);
        }
        const antigo = cards.find((c) => c.status === "aguardando_peca");
        ok(antigo?.selo === "Aguardando Peça", "OS antiga aguardando_peca: selo mostra o rótulo normalmente", antigo?.selo);
        const pers = cards.find((c) => c.status === "minha_etapa");
        ok(pers?.selo === "Em teste na bancada", "status personalizado: selo com o nome da loja", pers?.selo);
      } else {
        console.log("  etapas/aceso:", cards.map((c) => `${c.status}→${c.aceso}`).join(", "));
      }
      if (disp === "celular" && tema === "escuro") {
        const el = await page.$('[data-status="aguardando_peca"]');
        await el.screenshot({ path: path.join(SAIDA, `${FASE}-${tipo}-os-antiga-aguardando-peca-celular.png`) });
        const fin = await page.$('[data-status="finalizado"]');
        await fin.screenshot({ path: path.join(SAIDA, `${FASE}-${tipo}-finalizado-celular.png`) });
      }
      await ctx.close();
    }

    // Link por cliente: filtro de status (o <select> vira lista aberta só para a foto).
    for (const [disp, largura, altura] of [["celular", 390, 844], ["computador", 1280, 800]]) {
      const { ctx, page, erros, externas } = await abrir(nav, tipo, { largura, altura, query: `cena=cliente&tema=${tema}` });
      await page.waitForSelector("select");
      const selStatus = page.locator("select").first();
      const opcoes = await selStatus.locator("option").evaluateAll((os) => os.map((o) => `${o.value}=${o.textContent}`));
      relatorio[`filtro-${tema}-${disp}`] = opcoes;
      if (depois) {
        const slugs = opcoes.map((o) => o.split("=")[0]);
        ok(JSON.stringify(slugs.slice(0, 9)) === JSON.stringify(["todos", "aberta", "aguardando_aprovacao", "em_andamento", "finalizado", "aguardando_retirada", "entregue", "garantia", "cancelada"]),
          `filtro ${tema}/${disp}: opções fixas sem aguardando_peca`, slugs);
        ok(slugs.includes("aguardando_peca") && slugs.indexOf("aguardando_peca") > 8, "OS antiga aguardando_peca presente → vira opção no fim (status existente)", slugs);
        ok(opcoes.includes("minha_etapa=Em teste na bancada"), "personalizado aparece com o nome da loja", opcoes);
      } else {
        console.log("  filtro:", opcoes.join(" | "));
      }
      await selStatus.evaluate((s) => { s.size = s.options.length; s.style.height = "auto"; });
      await selStatus.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SAIDA, `${FASE}-${tipo}-filtro-opcoes-${disp}-${tema}.png`), fullPage: false });
      await selStatus.evaluate((s) => { s.size = 0; s.style.height = ""; });
      if (depois) {
        await selStatus.selectOption("aguardando_peca");
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(SAIDA, `${FASE}-${tipo}-filtro-aguardando-peca-${disp}-${tema}.png`), fullPage: true });
        const texto = await page.textContent("body");
        ok(texto.includes("#1009") && !texto.includes("#1001"), `filtro aguardando_peca: só a OS antiga (#1009)`);
      }
      ok(await semRolagemH(page), `cliente ${tema}/${disp}: sem rolagem horizontal`);
      ok(erros.length === 0, `cliente ${tema}/${disp}: sem erro no console`, erros);
      ok(externas.length === 0, `cliente ${tema}/${disp}: nenhuma requisição externa`, externas);
      await ctx.close();
    }
  }
  writeFileSync(path.join(SAIDA, `${FASE}-${tipo}-leitura.json`), JSON.stringify(relatorio, null, 2));
  await nav.close();
}
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
