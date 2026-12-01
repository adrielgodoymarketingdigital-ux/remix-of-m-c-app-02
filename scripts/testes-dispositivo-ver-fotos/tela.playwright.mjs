// "Ver fotos" do cartão de Dispositivos: componentes REAIS em dev/dispositivo-ver-fotos.html,
// Supabase simulado aqui (sessão fictícia, leituras vazias, QUALQUER escrita = falha),
// rede externa bloqueada, fotos fictícias geradas em canvas.
//
//   npx vite --port 8252 --strictPort --host 127.0.0.1        (na árvore a testar)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-dispositivo-ver-fotos/tela.playwright.mjs <pasta-saida> [completo|comparacao|prints] [chromium|webkit|ambos]
//   node scripts/testes-dispositivo-ver-fotos/tela.playwright.mjs comparar <pasta-main> <pasta-branch>
//
// "comparacao" só roda catálogo e acompanhamento (serve também na origin/main) e grava
// as capturas do visualizador; "comparar" confere se as da main e da branch são iguais byte a byte.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const [, , acao, ...resto] = process.argv;
if (acao === "comparar") {
  const [a, b] = resto;
  const nomes = readdirSync(a).filter((n) => n.startsWith("cmp-") && n.endsWith(".png")).sort();
  let dif = 0;
  for (const n of nomes) {
    let igual = false;
    try { igual = readFileSync(path.join(a, n)).equals(readFileSync(path.join(b, n))); } catch { igual = false; }
    console.log(`${igual ? "IGUAL    " : "DIFERENTE"} ${n}`);
    if (!igual) dif++;
  }
  const ja = JSON.parse(readFileSync(path.join(a, "comparacao.json"), "utf8"));
  const jb = JSON.parse(readFileSync(path.join(b, "comparacao.json"), "utf8"));
  for (const k of Object.keys(ja).sort()) {
    const igual = JSON.stringify(ja[k]) === JSON.stringify(jb[k]);
    console.log(`${igual ? "IGUAL    " : "DIFERENTE"} ${k}${igual ? "" : `\n   main:   ${JSON.stringify(ja[k])}\n   branch: ${JSON.stringify(jb[k])}`}`);
    if (!igual) dif++;
  }
  console.log(`${nomes.length} capturas + ${Object.keys(ja).length} comportamentos, ${dif} diferente(s)`);
  process.exit(dif ? 1 : 0);
}

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(acao ?? "capturas-dispositivo-ver-fotos");
const MODO = resto[0] ?? "completo";
const NAVEGADORES = (resto[1] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [resto[1]];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8252/dev/dispositivo-ver-fotos.html";
mkdirSync(SAIDA, { recursive: true });

const USUARIO = { id: "00000000-0000-4000-8000-0000000000bb", email: "loja.teste@exemplo.test" };
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const JWT = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USUARIO.id, email: USUARIO.email, role: "authenticated", aud: "authenticated", exp })}.assinatura-ficticia`;
const SESSAO = { access_token: JWT, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "refresh-ficticio", user: { id: USUARIO.id, email: USUARIO.email, aud: "authenticated", role: "authenticated" } };

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 600)); } };

async function abrir(navegador, tipo, { largura = 1280, altura = 800, tema = "", cena = "cartoes" } = {}) {
  const movel = largura < 600;
  const ctx = await navegador.newContext({
    viewport: { width: largura, height: altura }, deviceScaleFactor: 2,
    isMobile: movel && tipo === "chromium", hasTouch: movel, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  await ctx.addInitScript(({ sessao }) => localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(sessao)), { sessao: SESSAO });
  const estado = { escritas: [], externas: [] };
  await ctx.route("**/*", async (rota) => {
    const req = rota.request();
    const url = new URL(req.url());
    if (["127.0.0.1", "localhost"].includes(url.hostname) || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (url.hostname.endsWith(".supabase.co")) {
      if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ status: 200, json: SESSAO.user });
      if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ status: 200, json: SESSAO });
      if (req.method() !== "GET" && !(url.pathname.includes("/rpc/") && req.method() === "POST")) {
        estado.escritas.push(`${req.method()} ${url.pathname}`);
        return rota.fulfill({ status: 403, json: { message: "escrita bloqueada no teste" } });
      }
      if ((req.headers()["accept"] ?? "").includes("vnd.pgrst.object")) return rota.fulfill({ status: 406, json: { code: "PGRST116", message: "0 linhas" } });
      return rota.fulfill({ status: 200, json: [], headers: { "content-range": "*/0" } });
    }
    estado.externas.push(url.origin);
    return rota.abort();
  });
  const pg = await ctx.newPage();
  const erros = [];
  pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${BASE}?cena=${cena}${tema ? `&tema=${tema}` : ""}`, { waitUntil: "load" });
  await pg.waitForFunction(() => document.documentElement.dataset.pronto === "1");
  await pg.waitForTimeout(900);
  return { ctx, pg, estado, erros, movel };
}

const cartao = (pg, id) => pg.locator(`[data-cartao="${id}"]`);
const dialogo = (pg) => pg.getByRole("dialog");
const posicao = (pg) => pg.locator("[data-posicao-foto]").textContent();
const ativo = (pg) => pg.evaluate(() => {
  const a = document.activeElement;
  const c = a?.closest("[data-cartao]");
  return { cartao: c?.getAttribute("data-cartao") ?? null, rotulo: a?.getAttribute("aria-label") ?? null, verFotos: a?.getAttribute("data-ver-fotos") ?? null, focoVisivel: a ? a.matches(":focus-visible") : false };
});
const semRolagemHorizontal = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const corpoClicavel = (pg) => pg.evaluate(() => getComputedStyle(document.body).pointerEvents !== "none");
const srcAtual = (pg) => dialogo(pg).locator("img").first().getAttribute("src").catch(() => null);
const srcPorTexto = (pg) => pg.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-cartao] img")].map((i) => [i.closest("[data-cartao]").getAttribute("data-cartao"), i.getAttribute("src")])));

async function abrirMenu(pg, id) {
  await cartao(pg, id).getByRole("button", { name: "Mais opções" }).click();
  await pg.getByRole("menu").waitFor();
  return pg.getByRole("menuitem");
}

async function fecharEsperando(pg) {
  await pg.keyboard.press("Escape");
  await dialogo(pg).waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
  await pg.waitForTimeout(250);
}

async function arrastar(pg, tipo, dx) {
  const caixa = await dialogo(pg).boundingBox();
  const y = caixa.y + caixa.height / 2;
  const x0 = caixa.x + caixa.width / 2 + (dx < 0 ? 60 : -60);
  if (tipo === "chromium") {
    const cdp = await pg.context().newCDPSession(pg);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + dx / 2, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + dx, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return true;
  }
  // WebKit: TouchEvent sintético (o React lê touches/changedTouches)
  return pg.evaluate(({ x0, y, dx }) => {
    const alvo = document.querySelector('[role="dialog"]');
    if (!alvo || typeof Touch === "undefined" || typeof TouchEvent === "undefined") return false;
    try {
      const t0 = new Touch({ identifier: 1, target: alvo, clientX: x0, clientY: y });
      const t1 = new Touch({ identifier: 1, target: alvo, clientX: x0 + dx, clientY: y });
      alvo.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [t0], changedTouches: [t0] }));
      alvo.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [t1] }));
      return true;
    } catch { return false; }
  }, { x0, y, dx });
}

async function testarCartoes(navegador, tipo, opcoes, rotulo) {
  console.log(`\n[${tipo}] cartões ${rotulo}`);
  const { ctx, pg, estado, erros, movel } = await abrir(navegador, tipo, opcoes);
  const srcs = await srcPorTexto(pg);

  // 0 fotos: sem opção e sem botão na miniatura
  let itens = await abrirMenu(pg, "d0");
  ok((await itens.allTextContents()).every((t) => !t.includes("Ver fotos")), "0 fotos: menu sem \"Ver fotos\"");
  ok(await cartao(pg, "d0").locator('[data-ver-fotos="miniatura"]').count() === 0, "0 fotos: miniatura sem botão");
  await pg.keyboard.press("Escape");
  await pg.waitForTimeout(200);

  // 5 fotos (uma quebrada, um item vazio): opção logo depois de Editar
  itens = await abrirMenu(pg, "d5");
  const textos = (await itens.allTextContents()).map((t) => t.trim());
  ok(textos[0] === "Editar" && textos[1] === "Ver fotos (5)", "5 fotos: \"Ver fotos (5)\" logo depois de Editar", textos);
  await pg.waitForTimeout(400); // fim da animação de zoom do menu
  const caixaItem = await pg.locator('[data-ver-fotos="menu"]').boundingBox();
  if (movel) ok(caixaItem.height >= 44, `celular: item com ${caixaItem.height}px de altura (≥ 44)`);
  await pg.screenshot({ path: path.join(SAIDA, `${tipo}-${rotulo}-menu-aberto.png`) });
  await pg.locator('[data-ver-fotos="menu"]').click();
  await dialogo(pg).waitFor();
  await pg.waitForTimeout(400);
  ok(await posicao(pg) === "Foto 1 de 5", "abre na 1ª foto e anuncia \"Foto 1 de 5\"", await posicao(pg));
  ok(await dialogo(pg).getByRole("button", { name: /^Foto \d$/ }).count() === 5, "5 bolinhas");
  ok(await srcAtual(pg) === srcs.d5, "1ª foto = foto principal mostrada no cartão (não miniatura)");
  await pg.screenshot({ path: path.join(SAIDA, `${tipo}-${rotulo}-visualizador.png`) });
  await pg.keyboard.press("ArrowRight");
  ok(await posicao(pg) === "Foto 2 de 5", "→ vai para a 2ª");
  await dialogo(pg).getByRole("button", { name: "Próxima" }).click();
  await pg.waitForTimeout(500);
  ok(await posicao(pg) === "Foto 3 de 5", "botão Próxima vai para a 3ª");
  const aviso = dialogo(pg).locator('[data-foto-quebrada="visualizador"]');
  ok(await aviso.isVisible(), "foto quebrada: aviso no lugar do quadrado vazio");
  ok((await aviso.textContent()).includes("Não foi possível exibir esta foto"), "texto \"Não foi possível exibir esta foto\"");
  await pg.screenshot({ path: path.join(SAIDA, `${tipo}-${rotulo}-foto-quebrada.png`) });
  await pg.keyboard.press("ArrowRight");
  await pg.waitForTimeout(300);
  ok(await posicao(pg) === "Foto 4 de 5" && await dialogo(pg).locator("img").count() === 1, "→ depois da quebrada mostra a 4ª normalmente");
  await pg.keyboard.press("ArrowLeft");
  ok(await aviso.isVisible(), "← volta para a quebrada e o aviso continua");
  await pg.keyboard.press("ArrowLeft");
  await pg.keyboard.press("ArrowLeft");
  await pg.keyboard.press("ArrowLeft");
  ok(await posicao(pg) === "Foto 1 de 5", "← não passa da 1ª");
  if (movel) {
    const feito = await arrastar(pg, tipo, -160);
    await pg.waitForTimeout(250);
    if (feito) {
      ok(await posicao(pg) === "Foto 2 de 5", "arrastar para a esquerda → próxima");
      await arrastar(pg, tipo, 160);
      await pg.waitForTimeout(250);
      ok(await posicao(pg) === "Foto 1 de 5", "arrastar para a direita → anterior");
    } else {
      console.log("  · arrasto sintético não suportado neste navegador (só conferido no Chromium)");
    }
  }
  await fecharEsperando(pg);
  ok(await dialogo(pg).count() === 0, "Esc fecha");
  const f1 = await ativo(pg);
  ok(f1.cartao === "d5" && f1.rotulo === "Mais opções", "foco volta ao botão do menu", f1);
  ok(await corpoClicavel(pg), "página continua clicável depois de fechar (sem pointer-events preso)");

  // Teclado puro: Enter no menu, ↓ até "Ver fotos", Enter; Esc devolve o foco visível
  await pg.keyboard.press("Enter");
  await pg.getByRole("menu").waitFor();
  await pg.waitForTimeout(200);
  await pg.keyboard.press("ArrowDown");
  await pg.waitForTimeout(200);
  const focado = await pg.evaluate(() => document.activeElement?.getAttribute("data-ver-fotos"));
  ok(focado === "menu", "teclado: ↓ chega em \"Ver fotos\"", focado);
  await pg.screenshot({ path: path.join(SAIDA, `${tipo}-${rotulo}-menu-foco-teclado.png`) });
  await pg.keyboard.press("Enter");
  await dialogo(pg).waitFor();
  await pg.waitForTimeout(300);
  ok(await posicao(pg) === "Foto 1 de 5", "teclado: abre na 1ª");
  await fecharEsperando(pg);
  const f2 = await ativo(pg);
  ok(f2.cartao === "d5" && f2.rotulo === "Mais opções" && f2.focoVisivel, "teclado: foco volta visível ao botão do menu", f2);
  await pg.screenshot({ path: path.join(SAIDA, `${tipo}-${rotulo}-foco-devolvido.png`) });

  // 1 foto e legado
  itens = await abrirMenu(pg, "d1");
  ok((await itens.allTextContents()).map((t) => t.trim())[1] === "Ver fotos (1)", "1 foto: \"Ver fotos (1)\"");
  await pg.locator('[data-ver-fotos="menu"]').click();
  await dialogo(pg).waitFor();
  await pg.waitForTimeout(300);
  ok(await dialogo(pg).getByRole("button", { name: /Anterior|Próxima/ }).count() === 0 && await dialogo(pg).getByRole("button", { name: /^Foto \d$/ }).count() === 0, "1 foto: sem setas e sem bolinhas");
  ok(await srcAtual(pg) === srcs.d1, "1 foto: mostra a foto do cartão");
  await fecharEsperando(pg);
  itens = await abrirMenu(pg, "dl");
  ok((await itens.allTextContents()).map((t) => t.trim())[1] === "Ver fotos (1)", "legado (só foto_url): \"Ver fotos (1)\"");
  await pg.locator('[data-ver-fotos="menu"]').click();
  await dialogo(pg).waitFor();
  ok(await srcAtual(pg) === srcs.dl, "legado: mostra a foto_url");
  await fecharEsperando(pg);

  // Toque na miniatura
  await cartao(pg, "d5").locator('[data-ver-fotos="miniatura"]').click();
  await dialogo(pg).waitFor();
  await pg.waitForTimeout(300);
  ok(await posicao(pg) === "Foto 1 de 5", "miniatura: abre o visualizador na 1ª foto");
  await fecharEsperando(pg);
  const f3 = await ativo(pg);
  ok(f3.cartao === "d5" && f3.verFotos === "miniatura", "miniatura: foco volta para a miniatura", f3);
  // O menu e o Vender continuam respondendo (a miniatura não cobre o botão do menu)
  await cartao(pg, "d5").getByRole("button", { name: "Mais opções" }).click();
  ok(await pg.getByRole("menu").isVisible(), "botão do menu continua clicável sobre a foto");
  await pg.keyboard.press("Escape");

  ok(await semRolagemHorizontal(pg), "sem rolagem horizontal");
  ok(estado.escritas.length === 0, "nenhuma escrita ao Supabase", estado.escritas);
  ok(estado.externas.length === 0, "nenhuma requisição externa", [...new Set(estado.externas)]);
  ok(erros.length === 0, "sem erro de página", erros);
  await ctx.close();
}

async function testarOutros(navegador, tipo, cmp) {
  for (const [cena, abrirViz] of [
    ["catalogo", async (pg) => { await pg.locator('[data-cena="catalogo"] img').first().click(); }],
    ["acompanhamento", async (pg) => {
      await pg.getByRole("button", { name: /Ver fotos/ }).click();
      await pg.getByRole("button", { name: "Ampliar foto 1" }).click();
    }],
  ]) {
    for (const [rotulo, op] of [["desktop", { largura: 1280, altura: 800 }], ["celular", { largura: 390, altura: 844 }]]) {
      console.log(`\n[${tipo}] ${cena} ${rotulo}`);
      const { ctx, pg, estado, erros } = await abrir(navegador, tipo, { ...op, cena });
      await abrirViz(pg);
      await dialogo(pg).waitFor();
      await pg.waitForTimeout(700);
      const chave = `${tipo}-${cena}-${rotulo}`;
      const r = {};
      r.abre = await dialogo(pg).isVisible();
      r.bolinhas = await dialogo(pg).getByRole("button", { name: /^Foto \d$/ }).count();
      r.alt1 = await dialogo(pg).locator("img").first().getAttribute("alt");
      await pg.mouse.move(0, 0);
      await pg.screenshot({ path: path.join(SAIDA, `cmp-${chave}-1.png`) });
      await pg.keyboard.press("ArrowRight");
      await pg.waitForTimeout(400);
      r.alt2 = await dialogo(pg).locator("img").first().getAttribute("alt");
      await dialogo(pg).getByRole("button", { name: "Próxima" }).click();
      await pg.waitForTimeout(400);
      r.alt3 = await dialogo(pg).locator("img").first().getAttribute("alt");
      r.semProximaNaUltima = await dialogo(pg).getByRole("button", { name: "Próxima" }).count() === 0;
      await pg.mouse.move(0, 0);
      await pg.screenshot({ path: path.join(SAIDA, `cmp-${chave}-3.png`) });
      await pg.keyboard.press("Escape");
      await dialogo(pg).waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
      r.escFecha = await dialogo(pg).count() === 0;
      cmp[chave] = r;
      ok(r.abre && r.bolinhas === 3 && r.escFecha && r.semProximaNaUltima, `${cena}: abre, 3 bolinhas, setas, Esc fecha`, r);
      ok(estado.escritas.length === 0 && estado.externas.length === 0, "sem escrita/externa", estado);
      ok(erros.length === 0, "sem erro de página", erros);
      await ctx.close();
    }
  }
}

// Capturas do visualizador aberto nas três telas (antes/depois de mudanças no visual).
// Grava print-<navegador>-<cena>-<tamanho>-<tema>.png e geometria.json (caixa do
// diálogo, centro e quantos botões de fechar estão visíveis).
async function capturarVisualizador(navegador, tipo, geo) {
  const abrirViz = {
    cartoes: async (pg) => { await cartao(pg, "d5").locator('[data-ver-fotos="miniatura"]').click(); },
    catalogo: async (pg) => { await pg.locator('[data-cena="catalogo"] img').first().click(); },
    acompanhamento: async (pg) => { await pg.getByRole("button", { name: /Ver fotos/ }).click(); await pg.getByRole("button", { name: "Ampliar foto 1" }).click(); },
  };
  for (const cena of Object.keys(abrirViz)) {
    for (const [tam, op] of [["390", { largura: 390, altura: 844 }], ["1280", { largura: 1280, altura: 800 }]]) {
      for (const tema of ["claro", "escuro"]) {
        const { ctx, pg, erros } = await abrir(navegador, tipo, { ...op, cena, tema: tema === "escuro" ? "escuro" : "" });
        await abrirViz[cena](pg);
        await dialogo(pg).waitFor();
        await pg.waitForTimeout(900);
        await pg.mouse.move(0, 0);
        const nome = `${tipo}-${cena}-${tam}-${tema}`;
        await pg.screenshot({ path: path.join(SAIDA, `print-${nome}.png`) });
        const caixa = await dialogo(pg).boundingBox();
        const fechar = await dialogo(pg).getByRole("button", { name: /^(Fechar|Close)$/ }).evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; }).length);
        const r = (n) => Math.round(n);
        geo[nome] = {
          caixa: [r(caixa.x), r(caixa.y), r(caixa.width), r(caixa.height)],
          desvioCentro: [r(caixa.x + caixa.width / 2 - op.largura / 2), r(caixa.y + caixa.height / 2 - op.altura / 2)],
          botoesFecharVisiveis: fechar,
          rolagemHorizontal: !(await semRolagemHorizontal(pg)),
        };
        // Esc fecha e o X que sobrou fecha
        await pg.keyboard.press("Escape");
        await dialogo(pg).waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
        geo[nome].escFecha = await dialogo(pg).count() === 0;
        if (cena === "acompanhamento") await pg.getByRole("button", { name: "Ampliar foto 1" }).click(); // miniaturas já abertas
        else await abrirViz[cena](pg);
        await dialogo(pg).waitFor().catch(() => {});
        await pg.waitForTimeout(500);
        await dialogo(pg).getByRole("button", { name: "Fechar" }).click();
        await dialogo(pg).waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
        geo[nome].xFecha = await dialogo(pg).count() === 0;
        geo[nome].erros = erros.length;
        console.log(nome, JSON.stringify(geo[nome]));
        await ctx.close();
      }
    }
  }
}

const cmp = {};
if (MODO === "prints") {
  const geo = {};
  for (const tipo of NAVEGADORES) {
    const navegador = await pw[tipo].launch();
    await capturarVisualizador(navegador, tipo, geo);
    await navegador.close();
  }
  writeFileSync(path.join(SAIDA, "geometria.json"), JSON.stringify(geo, null, 2));
  process.exit(0);
}
for (const tipo of NAVEGADORES) {
  const navegador = await pw[tipo].launch();
  if (MODO === "completo") {
    for (const [rotulo, op] of [
      ["desktop-claro", { largura: 1280, altura: 800 }],
      ["desktop-escuro", { largura: 1280, altura: 800, tema: "escuro" }],
      ["celular-claro", { largura: 390, altura: 844 }],
      ["celular-escuro", { largura: 390, altura: 844, tema: "escuro" }],
    ]) await testarCartoes(navegador, tipo, op, rotulo);
  }
  await testarOutros(navegador, tipo, cmp);
  await navegador.close();
}
writeFileSync(path.join(SAIDA, "comparacao.json"), JSON.stringify(cmp, null, 2));
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
