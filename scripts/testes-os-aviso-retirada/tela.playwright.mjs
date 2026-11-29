// Retirada prevista da OS: a tela de verdade (dev/os-aviso-retirada.html) com o
// Supabase simulado e o relógio simulado (page.clock). Dados 100% fictícios; rede
// externa bloqueada; NADA é gravado (qualquer POST/PATCH/DELETE ao Supabase fora de
// /rpc/ é falha e é respondido com erro, sem sair da máquina).
//
//   npx vite --port 8231 --strictPort --host 127.0.0.1        (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-os-aviso-retirada/tela.playwright.mjs <pasta-capturas> [chromium|webkit|ambos]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-os-aviso-retirada");
const NAVEGADORES = (process.argv[3] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [process.argv[3]];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8231/dev/os-aviso-retirada.html";
mkdirSync(SAIDA, { recursive: true });

const MIN = 60_000;
// 29/11/2026 13:00 em Brasília.
const T0 = Date.parse("2026-11-29T13:00:00-03:00");
const iso = (ms) => new Date(ms).toISOString();

const USUARIO = { id: "00000000-0000-4000-8000-0000000000ab", email: "loja.teste@exemplo.test" };
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(T0 / 1000) + 10 * 86400;
const JWT = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USUARIO.id, email: USUARIO.email, role: "authenticated", aud: "authenticated", exp })}.assinatura-ficticia`;
const SESSAO = { access_token: JWT, token_type: "bearer", expires_in: 864000, expires_at: exp, refresh_token: "refresh-ficticio", user: { id: USUARIO.id, email: USUARIO.email, aud: "authenticated", role: "authenticated" } };

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 400)); } };

const osFicticia = (n, retiradaMs, avisos, extra = {}) => ({
  id: `os-${n}`, numero_os: String(1000 + n), retirada_prevista_em: retiradaMs === null ? null : iso(retiradaMs), retirada_avisos_min: avisos,
  status: "em_andamento", dispositivo_marca: "Marca", dispositivo_modelo: `Modelo ${n}`, cliente: { nome: `Cliente Exemplo ${n}` }, ...extra,
});

/**
 * Abre a página. estado.ordens = o que a consulta do aviso devolve (mutável no teste);
 * estado.colunaAusente = responde 42703 (migration não aplicada).
 */
async function abrir(navegador, { largura = 1280, altura = 800, cena, query = "", tema, idioma, pwa = false, relogio = T0, estado = {}, contexto }) {
  const ctx = contexto ?? await navegador.newContext({
    viewport: { width: largura, height: altura }, deviceScaleFactor: 2, isMobile: largura < 600 && navegador._tipo === "chromium", hasTouch: largura < 600,
    locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  if (!contexto) {
    await ctx.addInitScript(({ sessao, pwa }) => {
      localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(sessao));
      if (pwa) {
        const original = window.matchMedia.bind(window);
        window.matchMedia = (q) => (q.includes("display-mode: standalone") ? { ...original(q), matches: true, media: q, addEventListener() {}, removeEventListener() {} } : original(q));
      }
    }, { sessao: SESSAO, pwa });
    estado.escritas = estado.escritas ?? [];
    estado.consultasAviso = estado.consultasAviso ?? [];
    estado.erros = estado.erros ?? [];
    await ctx.route("**/*", async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      if (["127.0.0.1", "localhost"].includes(url.hostname) || url.protocol === "data:" || url.protocol === "blob:") return rota.continue();
      if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
      if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ status: 200, json: SESSAO.user });
      if (url.pathname.startsWith("/auth/v1/")) return rota.fulfill({ status: 200, json: SESSAO });
      if (url.pathname.includes("/rpc/")) return rota.fulfill({ status: 200, json: null });
      if (req.method() !== "GET" && req.method() !== "HEAD") {
        estado.escritas.push(`${req.method()} ${url.pathname}`);
        return rota.fulfill({ status: 403, json: { message: "bloqueado no teste" } });
      }
      const tabela = url.pathname.match(/\/rest\/v1\/([a-z_]+)/)?.[1];
      if (tabela === "ordens_servico" && url.searchParams.has("retirada_prevista_em")) {
        estado.consultasAviso.push(url.search);
        if (estado.colunaAusente) return rota.fulfill({ status: 400, json: { code: "42703", message: "column ordens_servico.retirada_prevista_em does not exist", details: null, hint: null } });
        return rota.fulfill({ status: 200, json: estado.ordens ?? [] });
      }
      // Config de status já existente (senão o provider tenta criar a padrão).
      if (tabela === "os_status_config") return rota.fulfill({ status: 200, json: [
        { id: "st-1", user_id: USUARIO.id, slug: "em_andamento", nome: "Serviço em Andamento", cor: "#3b82f6", ordem: 1, gera_conta: true, tipo_conta: "receber", pedir_data_vencimento: false, ativo: true, is_sistema: true },
      ] });
      const objeto = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
      if (objeto) return rota.fulfill({ status: 406, json: { code: "PGRST116", message: "0 rows", details: null, hint: null } });
      return rota.fulfill({ status: 200, json: [], headers: { "content-range": "*/0" } });
    });
  }
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") estado.erros.push(m.text()); });
  page.on("pageerror", (e) => estado.erros.push(String(e)));
  // O relógio é do contexto (page.clock === ctx.clock): 2ª aba no mesmo contexto já o tem.
  if (!contexto) await page.clock.install({ time: relogio });
  const qs = new URLSearchParams({ cena, ...(tema ? { tema } : {}), ...(idioma ? { idioma } : {}) }).toString();
  await page.goto(`${BASE}?${qs}${query}`);
  await page.waitForLoadState("domcontentloaded");
  await page.clock.runFor(1500);
  return { ctx, page, estado };
}

/** Espera (tempo real) a resposta simulada chegar e a tela mostrar n cartões. */
async function esperarCartoes(page, n, ms = 5000) {
  const fim = Date.now() + ms;
  for (;;) {
    const c = await page.locator("[data-aviso-retirada]").count();
    if (c === n || Date.now() > fim) return c;
    await page.waitForTimeout(100);
  }
}

const semRolagemHorizontal = (page) => page.evaluate(() => {
  const doc = document.documentElement.scrollWidth <= document.documentElement.clientWidth;
  const internos = [...document.querySelectorAll("[role=dialog], [role=dialog] *")]
    .filter((el) => getComputedStyle(el).overflowX !== "hidden" && el.scrollWidth > el.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(el).overflowX))
    .map((el) => el.className.toString().slice(0, 60));
  // O campo novo e os cartões cabem na largura (independe de estouro já existente na tela).
  const campos = [...document.querySelectorAll("[data-campo-retirada], [data-avisos-retirada]")];
  const novosCabem = campos.every((c) => {
    const lim = Math.min(window.innerWidth, (c.closest(".overflow-y-auto") ?? document.documentElement).getBoundingClientRect().right);
    return [c, ...c.querySelectorAll("*")].every((e) => e.getBoundingClientRect().right <= lim + 0.5 && e.getBoundingClientRect().left >= -0.5);
  });
  return { doc, internos, novosCabem };
});

async function escolherDataHoje(page) {
  await page.locator("[data-retirada-data]").first().click();
  await page.clock.runFor(300);
  await page.locator('[role="gridcell"] button, button[name="day"]').filter({ hasText: /^29$/ }).first().click();
  await page.clock.runFor(300);
}

async function capturar(page, nome) {
  await page.clock.runFor(300);
  await page.screenshot({ path: path.join(SAIDA, `${nome}.png`) });
  console.log("  📷", `${nome}.png`);
}

async function rolarAteCampo(page) {
  await page.locator("[data-campo-retirada]").first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.clock.runFor(300);
}

async function main() {
  for (const tipo of NAVEGADORES) {
    console.log(`\n===== ${tipo}`);
    const navegador = await pw[tipo].launch({ headless: true });
    navegador._tipo = tipo;
    const sufixo = tipo === "webkit" ? "-webkit" : "";
    const capturarTudo = tipo === "chromium";

    // ---------------------------------------------------------------- campo nos dialogs
    for (const [largura, altura] of [[390, 844], [1280, 800]]) {
      for (const tema of capturarTudo ? ["claro", "escuro"] : ["claro"]) {
        const t = tema === "escuro" ? "escuro" : undefined;
        // Simplificada (só cria): sem horário → seção oculta; escolhe a data → chips.
        {
          const { ctx, page, estado } = await abrir(navegador, { largura, altura, cena: "simplificada", tema: t });
          await rolarAteCampo(page);
          ok(await page.locator("[data-retirada-avisos]").count() === 0, `simplificada ${largura} ${tema}: sem horário, avisos ocultos`);
          if (tema === "claro") await capturar(page, `simplificada-sem-horario-${largura}${sufixo}`);
          await escolherDataHoje(page);
          await rolarAteCampo(page);
          const hora = await page.locator("[data-retirada-hora]").inputValue();
          ok(hora === "15:00", `simplificada ${largura} ${tema}: hora sugerida agora + 2 h = 15:00`, hora);
          ok(await page.locator('[data-chip-aviso="10"][aria-pressed="true"]').count() === 1, `simplificada ${largura} ${tema}: 10 min pré-selecionado`);
          await capturar(page, `simplificada-campo-${largura}-${tema}${sufixo}`);
          ok(estado.escritas.length === 0, `simplificada ${largura}: nada gravado`, estado.escritas);
          await ctx.close();
        }
        // Assistente, nova OS: no celular, modo PWA (todas as etapas numa página).
        if (largura === 390) {
          const { ctx, page } = await abrir(navegador, { largura, altura, cena: "wizard", tema: t, pwa: true });
          await rolarAteCampo(page);
          await escolherDataHoje(page);
          await page.locator('[data-chip-aviso="5"]').first().click();
          await rolarAteCampo(page);
          ok(await page.locator('[data-chip-aviso][aria-pressed="true"]').count() === 2, `assistente ${largura} ${tema}: vários avisos marcados (10 e 5)`);
          await capturar(page, `assistente-nova-os-campo-${largura}-${tema}${sufixo}`);
          const r = await semRolagemHorizontal(page);
          ok(r.doc && r.internos.length === 0, `assistente ${largura}: sem rolagem horizontal`, r);
          await ctx.close();
        } else {
          // Computador: edição de uma OS fictícia com retirada 15:00 (avisos 15 e 5) → etapa 4.
          const { ctx, page } = await abrir(navegador, { largura, altura, cena: "wizard", tema: t, query: `&editar=1&retirada=${encodeURIComponent(iso(T0 + 120 * MIN))}` });
          for (let i = 0; i < 3; i++) { await page.getByRole("button", { name: /Próximo/ }).click(); await page.clock.runFor(300); }
          await rolarAteCampo(page);
          const hora = await page.locator("[data-retirada-hora]").inputValue();
          ok(hora === "15:00", `assistente ${largura} ${tema}: edição carrega a hora (fuso do aparelho)`, hora);
          ok(await page.locator('[data-chip-aviso="15"][aria-pressed="true"]').count() === 1 && await page.locator('[data-chip-aviso="5"][aria-pressed="true"]').count() === 1, `assistente ${largura} ${tema}: edição carrega 15 e 5 min`);
          await capturar(page, `assistente-editar-os-campo-${largura}-${tema}${sufixo}`);
          await ctx.close();
        }
      }
    }

    // ---------------------------------------------------------------- junto com as sugestões de defeito
    // Etapa 4 do assistente (edição de OS fictícia, Próximo x3) e OS simplificada, com os chips
    // de defeito E a "Retirada prevista". (a) no tamanho pedido, rolado para mostrar o fim dos
    // chips e o começo do campo; (b) "-alta": mesma largura, tela de 2200 px de altura desde a
    // abertura, com os dois blocos inteiros.
    const visivelNaArea = (page, sel) => page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return 0;
      let area = el.parentElement;
      while (area && !["auto", "scroll"].includes(getComputedStyle(area).overflowY)) area = area.parentElement;
      const r = el.getBoundingClientRect();
      const a = area ? area.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const topo = Math.max(r.top, a.top, 0), fim = Math.min(r.bottom, a.bottom, window.innerHeight);
      return Math.max(0, Math.round(fim - topo)) / Math.max(1, Math.round(r.height));
    }, sel);
    const rolarPara = (page, modo) => page.evaluate((modo) => {
      const campo = document.querySelector("[data-campo-retirada]");
      const chips = document.querySelector('[data-testid="sugestoes-defeito"]');
      let area = campo?.parentElement;
      while (area && !["auto", "scroll"].includes(getComputedStyle(area).overflowY)) area = area.parentElement;
      if (!campo || !chips || !area) return;
      const a = area.getBoundingClientRect();
      area.scrollTop += modo === "alta"
        ? chips.getBoundingClientRect().top - a.top - 16
        : campo.getBoundingClientRect().top - (a.bottom - 230);
    }, modo);
    if (capturarTudo) {
      for (const [largura, alturaReal] of [[390, 844], [1280, 800]]) {
        for (const tema of ["claro", "escuro"]) {
          for (const cena of ["wizard", "simplificada"]) {
            for (const modo of ["real", "alta"]) {
              const altura = modo === "alta" ? 2200 : alturaReal;
              const query = cena === "wizard" ? `&editar=1&retirada=${encodeURIComponent(iso(T0 + 120 * MIN))}` : "";
              const { ctx, page, estado } = await abrir(navegador, { largura, altura, cena, query, tema: tema === "escuro" ? "escuro" : undefined });
              if (cena === "wizard") for (let i = 0; i < 3; i++) { await page.getByRole("button", { name: /Próximo/ }).click(); await page.clock.runFor(300); }
              else { await rolarAteCampo(page); await escolherDataHoje(page); }
              await page.waitForTimeout(800); // sugestões (simuladas) chegam
              await page.clock.runFor(300);
              // Etapa 4: entre os chips e o campo há Observações, Garantia, Tipo de Serviço e Datas;
              // na altura real não cabem juntos — rola para os chips (o "-alta" mostra os dois).
              await rolarPara(page, cena === "wizard" ? "alta" : modo);
              await page.clock.runFor(300);
              const chips = await visivelNaArea(page, '[data-testid="sugestoes-defeito"]');
              const campo = await visivelNaArea(page, "[data-campo-retirada]");
              const base = `${cena === "wizard" ? "assistente-etapa4" : "simplificada"}-${largura}-${tema}-com-sugestoes${modo === "alta" ? "-alta" : ""}`;
              if (modo === "alta") ok(chips === 1 && campo === 1, `${base}: chips e retirada inteiros`, { chips, campo });
              else if (cena === "wizard") console.log(`     ${base}: na altura real, chips ${Math.round(chips * 100)}% e retirada ${Math.round(campo * 100)}% visíveis (não cabem juntos)`);
              else ok(chips > 0 && campo > 0, `${base}: chips e retirada na tela (${Math.round(chips * 100)}% / ${Math.round(campo * 100)}%)`, { chips, campo });
              const r = await semRolagemHorizontal(page);
              ok(r.doc && r.novosCabem, `${base}: sem rolagem horizontal`, r);
              await page.screenshot({ path: path.join(SAIDA, `${base}.png`) });
              console.log("  📷", `${base}.png`);
              ok(estado.escritas.length === 0, `${base}: nada gravado`, estado.escritas);
              await ctx.close();
            }
          }
        }
      }
    }

    // ---------------------------------------------------------------- horário no passado
    for (const largura of [390, 1280]) {
      const { ctx, page } = await abrir(navegador, { largura, altura: largura === 390 ? 844 : 800, cena: "simplificada" });
      await rolarAteCampo(page);
      await escolherDataHoje(page);
      await page.locator("[data-retirada-hora]").fill("1250");
      await rolarAteCampo(page);
      ok(await page.locator("[data-retirada-passou]").isVisible(), `passado ${largura}: aviso amarelo`);
      ok(await page.locator("[data-chip-aviso][disabled]").count() === 5, `passado ${largura}: os 5 chips "já passou"`);
      await capturar(page, `simplificada-horario-passado-${largura}${sufixo}`);
      // hora 13:08 → 30/15/10 já passaram (13:00), 5 e "na hora" não
      await page.locator("[data-retirada-hora]").fill("1308");
      await page.clock.runFor(200);
      const desab = await page.locator("[data-chip-aviso][disabled]").evaluateAll((els) => els.map((e) => e.getAttribute("data-chip-aviso")));
      ok(JSON.stringify(desab) === JSON.stringify(["30", "15", "10"]), `passado ${largura}: só os avisos vencidos desabilitam`, desab);
      // "Outro (min)" + hora incompleta
      await page.locator("[data-retirada-hora]").fill("1500");
      await page.locator("[data-retirada-outro]").fill("45");
      await page.locator("[data-retirada-outro-adicionar]").click();
      await page.clock.runFor(200);
      ok(await page.locator('[data-chip-aviso="45"][aria-pressed="true"]').count() === 1, `outro ${largura}: chip personalizado 45 min`);
      await page.locator("[data-retirada-hora]").fill("15");
      await page.clock.runFor(200);
      ok(await page.getByText("Informe a hora no formato 24 h").isVisible(), `hora incompleta ${largura}: erro visível`);
      await page.locator("[data-retirada-limpar]").click();
      await page.clock.runFor(200);
      ok(await page.locator("[data-retirada-avisos]").count() === 0, `limpar ${largura}: some a seção de avisos`);
      await ctx.close();
    }

    // ---------------------------------------------------------------- es
    {
      const { ctx, page } = await abrir(navegador, { largura: 390, altura: 844, cena: "simplificada", idioma: "es" });
      await page.clock.runFor(1500);
      await rolarAteCampo(page);
      await escolherDataHoje(page);
      await rolarAteCampo(page);
      ok(await page.getByText("Retiro previsto").first().isVisible(), "es: título traduzido");
      ok(await page.getByText("A la hora").isVisible(), "es: chip 'A la hora'");
      await capturar(page, `simplificada-campo-390-es${sufixo}`);
      await ctx.close();
    }

    // ---------------------------------------------------------------- popup: capturas
    const R = T0 + 8 * MIN; // retirada às 13:08, aviso de 10 min vencido
    const cenasPopup = {
      "1-aviso": [osFicticia(1, R, [10])],
      "3-avisos": [osFicticia(1, R, [10]), osFicticia(2, T0 + 3 * MIN, [5]), osFicticia(3, T0 - 4 * MIN, [0])],
      "mais-avisos": [1, 2, 3, 4, 5].map((n) => osFicticia(n, T0 + n * MIN, [10])),
    };
    for (const [nome, ordens] of Object.entries(cenasPopup)) {
      for (const [largura, altura] of [[390, 844], [1280, 800]]) {
        for (const tema of capturarTudo && nome === "3-avisos" ? ["claro", "escuro"] : ["claro"]) {
          const { ctx, page, estado } = await abrir(navegador, { largura, altura, cena: "popup", tema: tema === "escuro" ? "escuro" : undefined, estado: { ordens } });
          const n = await esperarCartoes(page, Math.min(3, ordens.length));
          ok(n === Math.min(3, ordens.length), `popup ${nome} ${largura} ${tema}: ${Math.min(3, ordens.length)} cartão(ões)`, n);
          if (nome === "mais-avisos") ok((await page.locator("[data-avisos-resto]").textContent())?.trim() === "+2 avisos", `popup ${nome} ${largura}: "+2 avisos"`);
          if (nome === "1-aviso") {
            const txt = await page.locator("[data-aviso-retirada]").first().innerText();
            ok(/Retirada marcada para 13:08/.test(txt) && /faltam 8 min/.test(txt) && /OS #1001 · Cliente Exemplo 1 · Marca Modelo 1/.test(txt), `popup ${largura}: textos`, txt);
          }
          if (nome === "3-avisos") {
            const quando = await page.locator("[data-aviso-quando]").allInnerTexts();
            ok(JSON.stringify(quando) === JSON.stringify(["passou há 4 min", "faltam 3 min", "faltam 8 min"]), `popup ${largura}: ordem por horário e textos`, quando);
          }
          const r = await semRolagemHorizontal(page);
          ok(r.doc, `popup ${nome} ${largura}: sem rolagem horizontal`, r);
          await capturar(page, `popup-${nome}-${largura}${tema === "escuro" ? "-escuro" : ""}${sufixo}`);
          ok(estado.erros.length === 0, `popup ${nome} ${largura}: sem erro no console`, estado.erros);
          await ctx.close();
        }
      }
    }

    // larguras pequenas: popup e simplificada sem rolagem horizontal; botões de 44 px
    for (const largura of [320, 360, 390, 430]) {
      const { ctx, page } = await abrir(navegador, { largura, altura: 760, cena: "popup", estado: { ordens: cenasPopup["3-avisos"] } });
      await esperarCartoes(page, 3);
      const r = await semRolagemHorizontal(page);
      const caixa = await page.locator("[data-aviso-retirada]").first().boundingBox();
      const alturas = await page.locator("[data-aviso-retirada] button").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
      ok(r.doc && r.novosCabem && caixa && caixa.x >= 0 && caixa.x + caixa.width <= largura, `popup ${largura}px: cabe sem rolagem`, { r, caixa });
      ok(alturas.every((h) => h >= 44), `popup ${largura}px: botões >= 44 px`, alturas);
      await ctx.close();
      const s = await abrir(navegador, { largura, altura: 760, cena: "simplificada" });
      await rolarAteCampo(s.page);
      await escolherDataHoje(s.page);
      const rs = await semRolagemHorizontal(s.page);
      ok(rs.doc && rs.novosCabem && rs.internos.length === 0, `simplificada ${largura}px: sem rolagem horizontal`, rs);
      await s.ctx.close();
      const w = await abrir(navegador, { largura, altura: 760, cena: "wizard", pwa: true });
      await rolarAteCampo(w.page);
      await escolherDataHoje(w.page);
      const rw = await semRolagemHorizontal(w.page);
      // 320 px: o switch "Não aparece na impressão" (Observações internas) já estoura 8 px
      // na origin/main; aqui conta só o campo novo.
      ok(rw.doc && rw.novosCabem && (largura === 320 || rw.internos.length === 0), `assistente PWA ${largura}px: sem rolagem horizontal (campo novo cabe)`, rw);
      await w.ctx.close();
    }

    // ---------------------------------------------------------------- popup: comportamento (relógio simulado)
    {
      // 10 e 5 min na mesma OS; dispara no tick, Entendi, volta no de 5.
      const R2 = T0 + 11 * MIN;
      const { ctx, page, estado } = await abrir(navegador, { largura: 1280, cena: "popup", estado: { ordens: [osFicticia(1, R2, [10, 5])] } });
      await page.waitForTimeout(1500); // resposta simulada chega (tempo real)
      ok(await page.locator("[data-aviso-retirada]").count() === 0, "comportamento: 11 min antes, nada");
      await page.clock.runFor(61_000);
      ok(await page.locator("[data-aviso-quando]").first().innerText().catch(() => "") === "faltam 10 min", "comportamento: aos 10 min dispara (tick, sem setTimeout longo)");
      await page.getByRole("button", { name: "Entendi" }).click();
      await page.clock.runFor(500);
      ok(await page.locator("[data-aviso-retirada]").count() === 0, "comportamento: Entendi some");
      await page.clock.runFor(4 * MIN);
      ok(await page.locator("[data-aviso-retirada]").count() === 0, "comportamento: dispensado não repete");
      await page.clock.runFor(1 * MIN + 20_000);
      ok(await page.locator("[data-aviso-quando]").first().innerText().catch(() => "") === "faltam 5 min", "comportamento: aviso de 5 min aparece");
      // Adiar
      await page.getByRole("button", { name: "Adiar 5 min" }).click();
      await page.clock.runFor(4 * MIN);
      ok(await page.locator("[data-aviso-retirada]").count() === 0, "adiar: some por 5 min");
      await page.clock.runFor(1 * MIN + 20_000);
      ok(await page.locator("[data-aviso-retirada]").count() === 1, "adiar: volta depois de 5 min");
      // Horário alterado rearma: OS passa para 13:40, aviso de 10 dispensado antes vale de novo
      await page.getByRole("button", { name: "Entendi" }).click();
      estado.ordens = [osFicticia(1, T0 + 40 * MIN, [10, 5])];
      await page.clock.runFor(21 * MIN); // ~13:30 → aviso de 10 min da OS nova vence
      const quando = await page.locator("[data-aviso-quando]").first().innerText().catch(() => "");
      ok(/faltam [7-9] min/.test(quando), "horário alterado: rearma o aviso de 10 min", quando);
      ok(estado.escritas.length === 0 && estado.erros.length === 0, "comportamento: nada gravado, sem erro no console", { escritas: estado.escritas, erros: estado.erros });
      const consultas = estado.consultasAviso.length;
      ok(consultas >= 20 && consultas <= 40, `busca a cada ~60 s (${consultas} em ~31 min)`, consultas);
      ok(/select=id%2Cnumero_os%2Cretirada_prevista_em%2Cretirada_avisos_min%2Cstatus%2Cdispositivo_marca%2Cdispositivo_modelo%2Ccliente%3Aclientes/.test(estado.consultasAviso[0]) && /deleted_at=is.null/.test(estado.consultasAviso[0]) && /user_id=eq./.test(estado.consultasAviso[0]), "consulta leve: só os campos necessários, deleted_at nulo, user_id", estado.consultasAviso[0]);
      await ctx.close();
    }
    {
      // App dormiu: o relógio pula sem rodar timers; ao voltar o foco aparece UM aviso com o tempo real.
      const R3 = T0 + 30 * MIN;
      const { ctx, page } = await abrir(navegador, { largura: 390, altura: 844, cena: "popup", estado: { ordens: [osFicticia(1, R3, [30, 15, 10]), osFicticia(2, T0 - 10 * MIN, [0])] } });
      // OS 2: "na hora" vencido há 10 min → aparece; vamos dormir 33 min → vencido há 43 → some
      ok(await esperarCartoes(page, 2) === 2, "dormir: antes, OS 1 (30 min) e OS 2 (passou há 10)");
      await page.getByRole("button", { name: "Entendi" }).first().click(); // dispensa a OS 2 (mais cedo)
      const restou = await esperarCartoes(page, 1);
      ok(restou === 1, "dormir: Entendi dispensa só a OS 2", { restou, ls: await page.evaluate(() => localStorage.getItem("mecapp:os-retirada-dispensados")) });
      await page.getByRole("button", { name: "Entendi" }).first().click({ timeout: 3000 }); // dispensa a OS 1 (só o de 30)
      await page.clock.runFor(300);
      await page.clock.setSystemTime(R3 - 7 * MIN); // dormiu: 15 e 10 venceram juntos
      await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
      await page.clock.runFor(800);
      const cartoes = await page.locator("[data-aviso-retirada]").count();
      const quando = await page.locator("[data-aviso-quando]").first().innerText().catch(() => "");
      ok(cartoes === 1 && quando === "faltam 7 min", "dormir: volta ao foco → 1 popup (10 e 15 vencidos juntos), 'faltam 7 min'", { cartoes, quando });
      await capturar(page, `popup-recuperacao-390${sufixo}`);
      await page.clock.setSystemTime(R3 + 31 * MIN);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.clock.runFor(800);
      ok(await page.locator("[data-aviso-retirada]").count() === 0, "dormir: mais de 30 min depois do horário, não avisa");
      await ctx.close();
    }
    {
      // Duas abas: dispensar numa some na outra (evento storage).
      const estado = { ordens: [osFicticia(1, T0 + 5 * MIN, [10])] };
      const a = await abrir(navegador, { largura: 1280, cena: "popup", estado });
      const b = await abrir(navegador, { largura: 1280, cena: "popup", estado, contexto: a.ctx });
      ok(await esperarCartoes(a.page, 1) === 1 && await esperarCartoes(b.page, 1) === 1, "abas: aviso nas duas");
      await a.page.getByRole("button", { name: "Entendi" }).click();
      await b.page.clock.runFor(500);
      ok(await b.page.locator("[data-aviso-retirada]").count() === 0, "abas: Entendi numa aba some na outra");
      await a.ctx.close();
    }
    {
      // Diálogo aberto (PDV) + aviso: clicar no aviso não fecha o diálogo; Ver OS navega.
      const { ctx, page } = await abrir(navegador, { largura: 1280, cena: "popup", query: "&pdv=1", estado: { ordens: [osFicticia(1, T0 + 5 * MIN, [10]), osFicticia(2, T0 + 6 * MIN, [10])] } });
      ok(await page.locator("[data-dialogo-pdv]").isVisible() && await esperarCartoes(page, 2) === 2, "pdv: diálogo aberto e 2 avisos");
      await capturar(page, `popup-sobre-dialogo-1280${sufixo}`);
      // Com diálogo modal aberto o Radix põe aria-hidden no resto da página: getByRole
      // não enxerga o cartão (limitação de leitor de tela), mas o clique funciona.
      await page.locator("[data-aviso-retirada] button", { hasText: "Entendi" }).first().click();
      await page.clock.runFor(500);
      ok(await page.locator("[data-dialogo-pdv]").isVisible(), "pdv: Entendi não fechou o diálogo");
      ok(await page.locator("[data-aviso-retirada]").count() === 1, "pdv: o aviso dispensado sumiu");
      await page.keyboard.press("Escape");
      await page.clock.runFor(500);
      await page.getByRole("button", { name: "Ver OS" }).click();
      await page.clock.runFor(500);
      ok((await page.locator("[data-destino]").innerText()) === "/os?ver=os-2", "Ver OS: vai para /os?ver=<id>", await page.locator("[data-destino]").innerText());
      await ctx.close();
    }
    {
      // Migration não aplicada: 1 consulta, erro calado, para de consultar nesta sessão.
      const { ctx, page, estado } = await abrir(navegador, { largura: 1280, cena: "popup", estado: { colunaAusente: true } });
      await page.waitForTimeout(2000); // 1ª consulta chega (tempo real)
      await page.clock.runFor(10 * MIN);
      await page.waitForTimeout(1000);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.clock.runFor(1000);
      await page.waitForTimeout(1000);
      ok(estado.consultasAviso.length === 1, "sem migration: só 1 consulta em 10 min", estado.consultasAviso.length);
      ok(estado.erros.filter((e) => !/Failed to load resource/.test(e)).length === 0, "sem migration: sem erro no console (fora o 400 que o navegador registra)", estado.erros);
      ok(await page.locator("[data-aviso-retirada]").count() === 0 && await page.locator("[role=status], [data-state=open][role=alert]").count() === 0, "sem migration: nada na tela, sem toast");
      await ctx.close();
    }
    await navegador.close();
  }
  console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo ok");
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
