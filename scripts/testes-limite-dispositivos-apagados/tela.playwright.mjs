// Lixeira de Dispositivos: a página REAL (dev/limite-dispositivos-apagados.html) com o
// Supabase simulado DENTRO da página (src/dev/limiteDispositivosApagados/mock.ts).
// Dados 100% fictícios; o CSP da página bloqueia rede externa; gravação é recusada.
//
//   npx vite --port 8243 --strictPort --host 127.0.0.1        (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-limite-dispositivos-apagados/tela.playwright.mjs <pasta-capturas> [chromium|webkit|ambos]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-limite-dispositivos-apagados");
const NAVEGADORES = (process.argv[3] ?? "chromium") === "ambos" ? ["chromium", "webkit"] : [process.argv[3] ?? "chromium"];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8243/dev/limite-dispositivos-apagados.html";
mkdirSync(SAIDA, { recursive: true });

const ID = {
  comVenda: "d0000000-0000-4000-8000-000000000001",
  comTroca: "d0000000-0000-4000-8000-000000000002",
  livreAntigo: "d0000000-0000-4000-8000-000000000003",
  livreRecente: "d0000000-0000-4000-8000-000000000004",
  comImeiVendido: "d0000000-0000-4000-8000-000000000005",
};
const BLOQUEIO = "Este aparelho tem venda ou OS ligada e fica na lixeira para preservar o histórico.";

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 400)); } };
// + o 403 do DELETE: o mock recusa toda gravação de propósito (o hook registra o erro).
const ruido = (t) => /onesignal|Content Security Policy|ERR_NETWORK_CHANGED|Download the React DevTools|403 \(Forbidden\)|bloqueado na página de teste/i.test(t);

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
  await page.getByRole("tab", { name: "Excluídos" }).click({ timeout: 30000 });
  await page.waitForSelector("[data-aviso-vaga-lixeira]", { timeout: 15000 });
  await page.waitForTimeout(300);
  return { ctx, page, erros };
}

const semRolagemHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 0.5);
async function capturar(page, nome) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SAIDA, `${nome}.png`), fullPage: false });
  console.log("  📷", `${nome}.png`);
}
async function dialogo(page) {
  await page.waitForFunction(() => {
    const d = document.querySelector("[data-dialogo-exclusao]");
    return d && d.getAttribute("data-dialogo-exclusao") !== "verificando";
  }, null, { timeout: 10000 });
  return page.$eval("[data-dialogo-exclusao]", (d) => ({
    estado: d.getAttribute("data-dialogo-exclusao"),
    texto: d.textContent.replace(/\s+/g, " ").trim(),
    botoes: [...d.querySelectorAll("button")].map((b) => b.textContent.trim()),
  }));
}
async function fechar(page) {
  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-dialogo-exclusao]", { state: "detached", timeout: 5000 });
}
const gravacoes = (page) => page.evaluate(() => window.__lixeira.gravacoes.slice());

for (const tipo of NAVEGADORES) {
  const navegador = await pw[tipo].launch();
  for (const [rotulo, largura, altura] of [["desktop", 1280, 800], ["celular", 390, 844]]) {
    for (const tema of ["claro", "escuro"]) {
      console.log(`\n${tipo} ${rotulo} ${largura}×${altura} ${tema}`);
      const { ctx, page, erros } = await abrir(navegador, tipo, { largura, altura, query: tema === "escuro" ? "tema=escuro" : "" });
      const pre = `${tipo}-${rotulo}-${tema}`;

      const aviso = await page.textContent("[data-aviso-vaga-lixeira]");
      ok(/Excluir permanentemente não libera vaga do plano\./.test(aviso), "aviso da vaga na lixeira", aviso);
      ok((await page.$$("[data-item-lixeira]")).length === 5, "5 aparelhos na lixeira");
      ok(await semRolagemHorizontal(page), "sem rolagem horizontal (lista)");
      if (rotulo === "celular") {
        const alturas = await page.$$eval("[data-item-lixeira] button", (bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
        ok(alturas.every((h) => h >= 44), "botões da lixeira com 44 px no celular", alturas);
      }
      await capturar(page, `${pre}-1-lixeira`);

      // Teclado: foco visível no "Excluir" do aparelho com venda, Enter abre o diálogo.
      await page.focus(`[data-excluir-permanente="${ID.comVenda}"]`);
      // WebKit (como o Safari) só passa por botões no Tab com Option.
      await page.keyboard.press(tipo === "webkit" ? "Alt+Shift+Tab" : "Shift+Tab");
      await page.keyboard.press(tipo === "webkit" ? "Alt+Tab" : "Tab");
      const foco = await page.evaluate((id) => {
        const el = document.activeElement;
        const st = getComputedStyle(el);
        return { certo: el?.getAttribute("data-excluir-permanente") === id, visivel: el.matches(":focus-visible"), anel: st.boxShadow !== "none" || st.outlineStyle !== "none" };
      }, ID.comVenda);
      ok(foco.certo && foco.visivel && foco.anel, "foco por teclado visível no Excluir", foco);
      await capturar(page, `${pre}-2-foco-teclado`);
      await page.keyboard.press("Enter");
      const bloq = await dialogo(page);
      ok(bloq.estado === "bloqueado" && bloq.texto.includes(BLOQUEIO), "aparelho com venda: mensagem de bloqueio", bloq);
      ok(!bloq.botoes.some((b) => /Excluir/i.test(b)), "bloqueado: sem botão de excluir no diálogo", bloq.botoes);
      ok(await semRolagemHorizontal(page), "sem rolagem horizontal (diálogo)");
      await capturar(page, `${pre}-3-bloqueado`);
      await fechar(page);
      const focoVoltou = await page.evaluate((id) => document.activeElement?.getAttribute("data-excluir-permanente") === id, ID.comVenda);
      ok(focoVoltou, "Esc fecha e o foco volta ao botão");

      for (const [nome, id] of [["troca", ID.comTroca], ["IMEI vendido", ID.comImeiVendido]]) {
        await page.click(`[data-excluir-permanente="${id}"]`);
        const d = await dialogo(page);
        ok(d.estado === "bloqueado" && d.texto.includes(BLOQUEIO), `aparelho com ${nome}: bloqueado`, d);
        await fechar(page);
      }

      await page.click(`[data-excluir-permanente="${ID.livreRecente}"]`);
      const rec = await dialogo(page);
      ok(rec.estado === "liberado" && rec.texto.includes("Cadastrado há menos de 30 minutos: a exclusão não conta no limite do plano."), "cadastrado há 10 min: texto da carência", rec);
      await capturar(page, `${pre}-4-carencia`);
      await fechar(page);

      await page.click(`[data-excluir-permanente="${ID.livreAntigo}"]`);
      const liv = await dialogo(page);
      ok(liv.estado === "liberado" && liv.texto.includes("A vaga que ele ocupa no limite do plano não é liberada."), "aparelho livre antigo: confirma e avisa que não libera vaga", liv);
      ok(await semRolagemHorizontal(page), "sem rolagem horizontal (confirmação)");
      await capturar(page, `${pre}-5-confirmacao`);
      ok((await gravacoes(page)).length === 0, "nenhuma gravação antes de confirmar");
      await page.getByRole("button", { name: "Excluir Permanentemente" }).click();
      await page.waitForTimeout(600);
      const g = await gravacoes(page);
      ok(g.length === 1 && g[0].startsWith("DELETE dispositivos") && g[0].includes(`id=eq.${ID.livreAntigo}`), "confirmar: tenta o DELETE só do aparelho livre", g);
      ok(!g.some((x) => [ID.comVenda, ID.comTroca, ID.comImeiVendido].some((id) => x.includes(id))), "nunca tenta apagar aparelho ligado");

      ok(erros.length === 0, "sem erro no console", erros);
      await ctx.close();
    }
  }

  console.log(`\n${tipo} conferência com falha (?falha=1)`);
  {
    const { ctx, page } = await abrir(navegador, tipo, { largura: 390, altura: 844, query: "falha=1" });
    await page.click(`[data-excluir-permanente="${ID.livreAntigo}"]`);
    const d = await dialogo(page);
    ok(d.estado === "erro" && /Não foi possível conferir o histórico/.test(d.texto) && !d.botoes.some((b) => /Excluir/i.test(b)), "falha na conferência: não oferece excluir", d);
    await capturar(page, `${tipo}-celular-claro-6-falha-conferencia`);
    ok((await gravacoes(page)).length === 0, "falha na conferência: nenhuma gravação");
    await ctx.close();
  }
  await navegador.close();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo ok");
process.exit(falhas ? 1 : 0);
