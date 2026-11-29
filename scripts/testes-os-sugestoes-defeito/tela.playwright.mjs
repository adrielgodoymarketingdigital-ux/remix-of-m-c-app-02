// Sugestões de defeito: dialogs REAIS de OS (assistente em modo edição e OS simplificada) na
// página de teste teste.local/app.html, com o Supabase simulado (pagina/mock.ts). Dados 100%
// fictícios; nada sai de localhost (CSP + fetch trocado + rota do Playwright). Nada é gravado
// fora da memória da página.
//
//   cp -R scripts/testes-os-sugestoes-defeito/pagina teste.local          (teste.local é ignorado pelo git)
//   PORTA=8106 npx vite --config teste.local/vite.config.ts --force
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-os-sugestoes-defeito/tela.playwright.mjs <pasta> [chromium|webkit]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const pasta = process.argv[2] ?? "capturas-sugestoes-defeito";
const motor = process.argv[3] ?? "chromium";
mkdirSync(pasta, { recursive: true });

const BASE = "http://localhost:8106/teste.local/app.html?porta=8106";
const DESKTOP = { width: 1280, height: 800 };
const CELULAR = { width: 390, height: 844 };

let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log(`${cond ? "ok  " : "FALHA"} [${motor}] ${msg}${!cond && extra !== undefined ? " " + JSON.stringify(extra) : ""}`);
  if (!cond) falhas++;
};

const navegador = await pw[motor].launch();

async function abrir(params, viewport) {
  const celular = viewport.width < 768;
  const ctx = await navegador.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: "reduce", hasTouch: celular, isMobile: celular && motor === "chromium" });
  const page = await ctx.newPage();
  const externas = [];
  const erros = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith("http://localhost:") || u.startsWith("data:") || u.startsWith("blob:")) return r.continue();
    externas.push(u);
    return r.abort();
  });
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => {
    // O realtime do Supabase é barrado pelo CSP da página de teste: esperado, não é do recurso.
    if (m.type() === "error" && !m.text().includes("realtime")) erros.push(m.text().slice(0, 300));
  });
  await page.goto(`${BASE}&${params}`, { timeout: 180000, waitUntil: "domcontentloaded" });
  await page.waitForSelector('[role="dialog"]', { timeout: 60000 });
  await page.waitForTimeout(800);
  return { ctx, page, externas, erros };
}

/** Leva o dialog até o campo de defeito (assistente: "Próximo" até a etapa Serviço). */
async function irAoDefeito(page, dialog) {
  if (dialog === "assistente") {
    for (let i = 0; i < 4 && !(await page.locator("#defeitoRelatado").isVisible()); i++) {
      await page.getByRole("button", { name: /Próximo|Siguiente/ }).click();
      await page.waitForTimeout(300);
    }
  }
  await page.locator("#defeitoRelatado").scrollIntoViewIfNeeded();
  await page.locator('[data-testid="sugestoes-defeito"]').waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await page.locator("#defeitoRelatado").evaluate((el) => el.parentElement.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(200);
}

const chips = (page) => page.locator('[data-testid="sugestoes-defeito"] [role="group"] button');
const chip = (page, texto) => page.locator('[data-testid="sugestoes-defeito"] [role="group"] button', { hasText: texto }).first();
const campo = (page) => page.locator("#defeitoRelatado");
const nome = (dialog, vp, tema, extra = "") => `${pasta}/${motor}-${dialog}-${vp.width}-${tema}${extra}.png`;

async function semRolagemHorizontal(page) {
  return page.evaluate(() => {
    const doc = document.documentElement.scrollWidth <= window.innerWidth;
    const dlg = document.querySelector('[role="dialog"]');
    const caixa = dlg ? dlg.scrollWidth <= dlg.clientWidth + 1 : true;
    const grupo = document.querySelector('[data-testid="sugestoes-defeito"]');
    const g = grupo?.getBoundingClientRect();
    const dentro = !g || (g.left >= 0 && g.right <= window.innerWidth);
    return doc && caixa && dentro;
  });
}

// ---------------------------------------------------------------------------
// 1. Os dois dialogs, celular e desktop, claro e escuro (2 próprias da loja)
for (const dialog of ["assistente", "simplificada"]) {
  for (const vp of [CELULAR, DESKTOP]) {
    for (const tema of ["claro", "escuro"]) {
      const { ctx, page, externas, erros } = await abrir(`dialog=${dialog}&tema=${tema}&proprias=2`, vp);
      await irAoDefeito(page, dialog);
      const n = await chips(page).count();
      ok(n === 8, `${dialog} ${vp.width} ${tema}: 8 chips de início (${n})`);
      const primeiro = await chips(page).first().textContent();
      ok(primeiro.includes("Vidro traseiro quebrado"), `${dialog} ${vp.width} ${tema}: própria mais recente primeiro (${primeiro})`);
      ok(await page.getByRole("button", { name: /Ver todas \(18\)/ }).isVisible(), `${dialog} ${vp.width} ${tema}: "Ver todas (18)"`);
      ok(await page.getByRole("button", { name: "Gerenciar sugestões" }).isVisible(), `${dialog} ${vp.width} ${tema}: dono vê "Gerenciar sugestões"`);
      await page.screenshot({ path: nome(dialog, vp, tema) });
      if (vp === CELULAR) {
        const alturas = await chips(page).evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
        ok(alturas.every((h) => h >= 44), `${dialog} 390 ${tema}: chips com 44 px ou mais`, alturas);
      }
      ok(externas.length === 0 && erros.length === 0, `${dialog} ${vp.width} ${tema}: sem requisição externa e sem erro`, { externas, erros });
      await ctx.close();
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Chips marcados (3 cliques) + toggle + texto digitado à mão
for (const [dialog, vp] of [["assistente", CELULAR], ["simplificada", DESKTOP]]) {
  const { ctx, page } = await abrir(`dialog=${dialog}&proprias=2`, vp);
  await irAoDefeito(page, dialog);
  await campo(page).fill("Cliente disse que caiu");
  await chip(page, "Troca de tela").click();
  await chip(page, "Bateria danificada").click();
  await chip(page, "Tela quebrada").click();
  ok((await campo(page).inputValue()) === "Cliente disse que caiu, Troca de tela, Bateria danificada, Tela quebrada", `${dialog}: 3 chips acrescentados ao texto digitado`, await campo(page).inputValue());
  const pressionados = await page.locator('[data-testid="sugestoes-defeito"] button[aria-pressed="true"]').count();
  ok(pressionados === 3, `${dialog}: 3 chips com aria-pressed=true (${pressionados})`);
  await page.locator("#defeitoRelatado").evaluate((el) => el.parentElement.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: nome(dialog, vp, "claro", "-selecionados") });
  await chip(page, "Bateria danificada").click();
  ok((await campo(page).inputValue()) === "Cliente disse que caiu, Troca de tela, Tela quebrada", `${dialog}: clicar de novo tira só aquele item`, await campo(page).inputValue());
  await page.waitForTimeout(150);
  if (vp === DESKTOP) {
    ok(await campo(page).evaluate((el) => document.activeElement === el && el.selectionStart === el.value.length), `${dialog}: foco volta ao campo com o cursor no fim (mouse)`,
      await page.evaluate(() => ({ ativo: document.activeElement?.id || document.activeElement?.tagName, sel: document.activeElement?.selectionStart, len: document.activeElement?.value?.length })));
  } else {
    ok(await campo(page).evaluate((el) => document.activeElement !== el), `${dialog}: no toque o foco NÃO vai ao campo (teclado não cobre os chips)`);
  }
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 3. Teclado (desktop): Tab até o chip, Espaço marca, aria-pressed muda
{
  const { ctx, page } = await abrir("dialog=simplificada", DESKTOP);
  await irAoDefeito(page, "simplificada");
  await campo(page).focus();
  // No Safari do Mac, Tab só passa por campos de texto; Option+Tab passa por todos os controles.
  const TAB = motor === "webkit" ? "Alt+Tab" : "Tab";
  await page.keyboard.press(TAB);
  const focado = await page.evaluate(() => document.activeElement?.textContent ?? "");
  ok(focado.includes("Gerenciar") || focado.includes("Troca de tela"), `teclado: Tab sai do campo para os controles das sugestões (${focado})`);
  if (focado.includes("Gerenciar")) await page.keyboard.press(TAB);
  await page.keyboard.press("Space");
  ok((await campo(page).inputValue()) === "Troca de tela", "teclado: Espaço no chip preenche o campo");
  ok((await chip(page, "Troca de tela").getAttribute("aria-pressed")) === "true", "teclado: aria-pressed=true");
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 4. "Ver todas" com busca (5 próprias = 21 sugestões)
for (const vp of [CELULAR, DESKTOP]) {
  const { ctx, page } = await abrir("dialog=simplificada&proprias=5", vp);
  await irAoDefeito(page, "simplificada");
  await page.getByRole("button", { name: /Ver todas \(21\)/ }).click();
  ok((await chips(page).count()) === 21, `${vp.width}: expandido mostra as 21`);
  await page.getByRole("searchbox").fill("bat");
  await page.waitForTimeout(200);
  const filtrados = await chips(page).allTextContents();
  ok(filtrados.length === 2 && filtrados.every((t) => /bateria/i.test(t)), `${vp.width}: busca "bat" acha as 2 de bateria`, filtrados);
  await page.locator('[data-testid="sugestoes-defeito"]').evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: nome("simplificada", vp, "claro", "-ver-todas-busca") });
  await page.getByRole("searchbox").fill("");
  await page.locator('[data-testid="sugestoes-defeito"]').evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: nome("simplificada", vp, "claro", "-ver-todas") });
  ok(await semRolagemHorizontal(page), `${vp.width}: expandido sem rolagem horizontal`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 5. Gerenciar: adicionar, editar, ocultar padrão, restaurar
for (const vp of [CELULAR, DESKTOP]) {
  const { ctx, page } = await abrir("dialog=assistente&proprias=2", vp);
  await irAoDefeito(page, "assistente");
  await page.getByRole("button", { name: "Gerenciar sugestões" }).click();
  const g = page.getByRole("dialog", { name: "Sugestões de defeito" });
  await g.waitFor();
  await g.getByLabel("Nova sugestão").fill("ab");
  await g.getByRole("button", { name: "Adicionar" }).click();
  ok(await g.getByText("pelo menos 3 caracteres").isVisible(), `${vp.width}: recusa sugestão curta`);
  await g.getByLabel("Nova sugestão").fill("TROCA DE TELA");
  await g.getByRole("button", { name: "Adicionar" }).click();
  ok(await g.getByText("Essa sugestão já existe.").isVisible(), `${vp.width}: recusa duplicada (maiúscula)`);
  await g.getByLabel("Nova sugestão").fill("Conector P2 com mau contato");
  await g.getByRole("button", { name: "Adicionar" }).click();
  await g.getByText("Conector P2 com mau contato").waitFor();
  ok(true, `${vp.width}: adicionou "Conector P2 com mau contato"`);
  await g.getByRole("button", { name: "Editar Face ID não funciona" }).click();
  await g.getByRole("textbox", { name: "Editar Face ID não funciona" }).fill("Face ID falhando");
  await g.getByRole("button", { name: "Salvar" }).click();
  await g.getByText("Face ID falhando").waitFor();
  ok(true, `${vp.width}: editou para "Face ID falhando"`);
  await g.evaluate((el) => el.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: nome("assistente", vp, "claro", "-gerenciar") });
  await g.getByRole("switch", { name: "Mostrar Não liga" }).click();
  await page.waitForTimeout(400);
  ok((await g.getByRole("switch", { name: "Mostrar Não liga" }).getAttribute("aria-checked")) === "false", `${vp.width}: ocultou "Não liga"`);
  await g.getByRole("switch", { name: "Mostrar Molhou (oxidação)" }).click();
  await page.waitForTimeout(400);
  await g.getByText("Sugestões padrão", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: nome("assistente", vp, "claro", "-gerenciar-padrao") });
  ok(await semRolagemHorizontal(page), `${vp.width}: Gerenciar sem rolagem horizontal`);
  if (vp === CELULAR) {
    const alvos = await g.locator("button, [role=switch], label[for^=padrao-defeito]").evaluateAll((els) =>
      els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => [e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 20), Math.round(Math.max(e.getBoundingClientRect().height, e.closest("li")?.getBoundingClientRect().height ?? 0))]));
    const pequenos = alvos.filter(([n, h]) => h < 44 && n !== "Close" && n !== "");
    ok(pequenos.length === 0, "390: alvos do Gerenciar com 44 px (linha inteira nos interruptores)", pequenos);
  }
  await g.getByRole("button", { name: "Fechar" }).first().click();
  await page.waitForTimeout(400);
  const textos = await chips(page).allTextContents();
  ok(textos[0].includes("Conector P2") && textos[1].includes("Vidro traseiro") && textos[2].includes("Face ID falhando"), `${vp.width}: chips com a nova no início`, textos.slice(0, 3));
  ok(!textos.some((t) => t.includes("Não liga")), `${vp.width}: "Não liga" oculta some dos chips`);
  await page.getByRole("button", { name: "Gerenciar sugestões" }).click();
  await g.getByRole("button", { name: "Restaurar padrão" }).click();
  await page.waitForTimeout(400);
  ok((await g.getByRole("switch", { name: "Mostrar Não liga" }).getAttribute("aria-checked")) === "true", `${vp.width}: Restaurar padrão mostra de novo`);
  ok(await g.getByText("Conector P2 com mau contato").isVisible(), `${vp.width}: Restaurar mantém as próprias`);
  const gravacoes = await page.evaluate(() => window.__gravacoes.map((g) => g.metodo));
  ok(JSON.stringify(gravacoes) === JSON.stringify(["POST", "PATCH", "POST", "POST", "DELETE"]), `${vp.width}: gravações só em os_defeitos_sugeridos`, gravacoes);
  // os_status_config: o OSStatusConfigProvider cria os status padrão quando a tabela vem vazia (já era assim).
  const outras = await page.evaluate(() => window.__outrasEscritas.filter((e) => e.tabela !== "os_status_config"));
  ok(outras.length === 0, `${vp.width}: nenhuma escrita em outra tabela (fora a semente de os_status_config, que já existia)`, outras);
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 6. Sem a tabela (front antes da migration): só padrão, sem "Gerenciar", 1 consulta só
for (const [dialog, vp] of [["assistente", CELULAR], ["simplificada", DESKTOP]]) {
  const { ctx, page, erros } = await abrir(`dialog=${dialog}&tabela=0`, vp);
  await irAoDefeito(page, dialog);
  ok((await chips(page).first().textContent()).includes("Troca de tela"), `${dialog} sem tabela: só as padrão`);
  ok((await page.getByRole("button", { name: "Gerenciar sugestões" }).count()) === 0, `${dialog} sem tabela: sem "Gerenciar"`);
  await page.screenshot({ path: nome(dialog, vp, "claro", "-sem-tabela") });
  await chip(page, "Não liga").click();
  ok((await campo(page).inputValue()) === "Não liga", `${dialog} sem tabela: chip funciona`);
  // fecha e reabre o dialog: não consulta de novo
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  if (await page.locator('[role="alertdialog"]').count()) await page.locator('[role="alertdialog"] button').last().click();
  await page.waitForTimeout(300);
  await page.locator("#reabrir").click({ force: true });
  await page.waitForTimeout(800);
  const consultas = await page.evaluate(() => window.__consultasSugestoes);
  ok(consultas === 1, `${dialog} sem tabela: 1 consulta na sessão, mesmo reabrindo (${consultas})`);
  const toasts = await page.locator("[data-sonner-toast], [role=status].group").count();
  ok(toasts === 0, `${dialog} sem tabela: nenhum toast`);
  ok(erros.filter((e) => !/404/.test(e)).length === 0, `${dialog} sem tabela: sem erro na página (fora o 404 da rede)`, erros);
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 7. Funcionário e gerente de filial: usam as da loja, sem "Gerenciar"
for (const visao of ["funcionario", "gerente"]) {
  const { ctx, page } = await abrir(`dialog=simplificada&visao=${visao}&proprias=1`, DESKTOP);
  await irAoDefeito(page, "simplificada");
  ok((await chips(page).first().textContent()).includes("Face ID"), `${visao}: vê a sugestão própria da loja`);
  ok((await page.getByRole("button", { name: "Gerenciar sugestões" }).count()) === 0, `${visao}: sem "Gerenciar"`);
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 8. Limite de tamanho do campo
{
  const longo = "x".repeat(995);
  const { ctx, page } = await abrir(`dialog=assistente&defeito=${longo}`, DESKTOP);
  await irAoDefeito(page, "assistente");
  await chip(page, "Troca de tela").click();
  ok((await campo(page).inputValue()) === longo, "limite: não acrescenta");
  ok(await page.getByText("chegou ao limite de 1000 caracteres").isVisible(), "limite: aviso discreto aparece");
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 9. Espanhol
for (const dialog of ["assistente", "simplificada"]) {
  const { ctx, page } = await abrir(`dialog=${dialog}&idioma=es&proprias=0`, CELULAR);
  await page.waitForTimeout(800);
  await irAoDefeito(page, dialog);
  const textos = await chips(page).allTextContents();
  ok(textos[0].includes("Cambio de pantalla") && (await page.getByText("Sugerencias", { exact: true }).isVisible()), `${dialog} es: chips e rótulo em espanhol`, textos.slice(0, 2));
  await page.screenshot({ path: nome(dialog, CELULAR, "claro", "-es") });
  await page.getByRole("button", { name: "Administrar sugerencias" }).click();
  await page.getByRole("dialog", { name: "Sugerencias de falla" }).waitFor();
  await page.screenshot({ path: nome(dialog, CELULAR, "claro", "-es-gerenciar") });
  await ctx.close();
}

// ---------------------------------------------------------------------------
// 10. Larguras de celular: sem rolagem horizontal
for (const largura of [320, 360, 390, 430]) {
  for (const dialog of ["assistente", "simplificada"]) {
    const vp = { width: largura, height: 800 };
    const { ctx, page } = await abrir(`dialog=${dialog}&proprias=5`, vp);
    await irAoDefeito(page, dialog);
    await page.getByRole("button", { name: /Ver todas/ }).click();
    ok(await semRolagemHorizontal(page), `${dialog} ${largura}px expandido: sem rolagem horizontal`);
    await page.getByRole("button", { name: "Gerenciar sugestões" }).click();
    await page.waitForTimeout(300);
    ok(await semRolagemHorizontal(page), `${dialog} ${largura}px Gerenciar: sem rolagem horizontal`);
    await ctx.close();
  }
}

await navegador.close();
console.log(falhas === 0 ? `\nTUDO OK (${motor})` : `\n${falhas} FALHA(S) (${motor})`);
process.exit(falhas === 0 ? 0 : 1);
