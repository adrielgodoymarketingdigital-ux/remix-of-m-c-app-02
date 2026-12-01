// Converter orçamento em OS: o diálogo REAL (dev/converter-orcamento-os.html) com
// o Supabase simulado dentro da página. Dados 100% fictícios; o CSP bloqueia rede externa.
//
//   npx vite --port 8132 --strictPort                 (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-converter-orcamento-os/tela.playwright.mjs <pasta-capturas> [chromium|webkit|ambos]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-converter-orcamento-os");
const NAVEGADORES = (process.argv[3] ?? "chromium") === "ambos" ? ["chromium", "webkit"] : [process.argv[3] ?? "chromium"];
const BASE = process.env.BASE_URL ?? "http://localhost:8132/dev/converter-orcamento-os.html";
mkdirSync(SAIDA, { recursive: true });

let falhas = 0;
const ok = (c, m, x) => { if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 400)); } };
// Ruído conhecido: SDK/realtime barrados pelo CSP de propósito; e o <p> dentro de <p>
// do DialogLimiteAtingido (AlertDialogDescription), anterior a esta correção.
const ruido = (t) => /onesignal|Content Security Policy|ERR_NETWORK_CHANGED|Download the React DevTools|Failed to load resource|validateDOMNesting/i.test(t);
const NOME_FICTICIO = "José da Conceição Exemplo";

const TAMANHOS = [
  { nome: "desktop", largura: 1280, altura: 800 },
  { nome: "celular", largura: 390, altura: 844 },
];
const TEMAS = ["claro", "escuro"];

async function abrir(navegador, tipo, tam, tema, cena) {
  const movel = tam.largura < 600;
  const ctx = await navegador.newContext({
    viewport: { width: tam.largura, height: tam.altura }, deviceScaleFactor: 2,
    isMobile: movel && tipo === "chromium", hasTouch: movel, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
    colorScheme: tema === "escuro" ? "dark" : "light",
  });
  const page = await ctx.newPage();
  const erros = [];
  const logsConversao = [];
  page.on("console", (m) => {
    const t = m.text();
    if (t.includes("[converter-orcamento-os]")) { logsConversao.push(t); return; }
    if (m.type() === "error" && !ruido(t)) erros.push(t.slice(0, 300));
  });
  page.on("pageerror", (e) => erros.push(String(e).slice(0, 300)));
  await page.goto(`${BASE}?cena=${cena}${tema === "escuro" ? "&tema=escuro" : ""}`);
  return { ctx, page, erros, logsConversao };
}

const dialogo = (page) => page.getByRole("dialog", { name: /Converter em Ordem de Serviço/ });
const semRolagemHorizontal = (page) => page.evaluate(() => {
  const doc = document.scrollingElement;
  const dlg = document.querySelector('[role="dialog"]');
  return doc.scrollWidth <= window.innerWidth && (!dlg || dlg.scrollWidth <= dlg.clientWidth + 1);
});
const gravacoes = (page) => page.evaluate(() => window.__gravacoes);
const toast = (page, texto) => page.locator("li[data-state=open]", { hasText: texto }).first();

async function cap(page, nome) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(SAIDA, `${nome}.png`) });
}

for (const tipo of NAVEGADORES) {
  const navegador = await pw[tipo].launch();
  console.log(`\n=== ${tipo}`);
  for (const tam of TAMANHOS) {
    for (const tema of TEMAS) {
      const suf = `${tam.nome}-${tema}${NAVEGADORES.length > 1 ? `-${tipo}` : ""}`;
      console.log(`\n-- ${tam.nome} ${tema}`);

      // 1) Diálogo aberto + foco por teclado
      {
        const { ctx, page, erros } = await abrir(navegador, tipo, tam, tema, "dialogo");
        await dialogo(page).waitFor({ timeout: 30000 });
        ok(await dialogo(page).getByText("Nova OS com status 'Aguardando Aprovação'").isVisible(), "diz o status inicial certo");
        ok(await dialogo(page).getByText(/Cliente avulso/).isVisible(), "avisa cliente avulso");
        ok(await semRolagemHorizontal(page), "sem rolagem horizontal (diálogo)");
        await cap(page, `1-dialogo-${suf}`);
        // Foco por teclado: Tab até "Criar OS" e o anel de foco aparece.
        let focado = "";
        for (let i = 0; i < 12 && focado !== "Criar OS"; i++) {
          await page.keyboard.press(tipo === "webkit" ? "Alt+Tab" : "Tab"); // Safari: botões só com Option+Tab
          focado = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
        }
        ok(focado === "Criar OS", "Tab chega em Criar OS", focado);
        const anel = await page.evaluate(() => {
          const el = document.activeElement;
          const cs = el && getComputedStyle(el);
          return !!el && el.matches(":focus-visible") && (cs.boxShadow !== "none" || cs.outlineStyle !== "none");
        });
        ok(anel, "foco visível em Criar OS");
        await cap(page, `1b-dialogo-foco-${suf}`);
        ok(erros.length === 0, "sem erro no console", erros);
        await ctx.close();
      }

      // 2) Sucesso: grava com aguardando_aprovacao, marca o orçamento e vai para /os (não 404)
      {
        const { ctx, page, erros } = await abrir(navegador, tipo, tam, tema, "sucesso");
        await dialogo(page).waitFor({ timeout: 30000 });
        await dialogo(page).getByRole("button", { name: "Criar OS" }).click();
        await page.locator('[data-rota="os"]').waitFor({ timeout: 10000 });
        ok(await page.locator('[data-rota="404"]').count() === 0, "não cai no 404");
        await toast(page, "OS criada com sucesso").waitFor({ timeout: 5000 });
        const g = await gravacoes(page);
        const os = g.find((x) => x.tabela === "ordens_servico" && x.op === "insert");
        const linha = Array.isArray(os?.dados) ? os.dados[0] : null;
        ok(linha?.status === "aguardando_aprovacao", "OS gravada com aguardando_aprovacao", linha?.status);
        ok(linha?.numero_os === "OS-000124" && linha?.defeito_relatado === "Troca de tela, Limpeza interna", "número e defeito", linha);
        ok(g.some((x) => x.tabela === "clientes" && x.op === "insert" && x.dados?.nome === NOME_FICTICIO), "cliente avulso cadastrado (nome normalizado)");
        ok(g.some((x) => x.tabela === "orcamentos" && x.op === "update" && x.dados?.status === "convertido"), "orçamento marcado como convertido");
        ok(await semRolagemHorizontal(page), "sem rolagem horizontal (sucesso)");
        await cap(page, `2-sucesso-${suf}`);
        ok(erros.length === 0, "sem erro no console", erros);
        await ctx.close();
      }

      // 3) Limite do plano
      {
        const { ctx, page, erros } = await abrir(navegador, tipo, tam, tema, "limite");
        await dialogo(page).waitFor({ timeout: 30000 });
        await page.waitForTimeout(800); // assinatura simulada termina de carregar
        await dialogo(page).getByRole("button", { name: "Criar OS" }).click();
        const limite = page.getByText("Limite de Ordens de Serviço Atingido");
        await limite.waitFor({ timeout: 8000 });
        const g = await gravacoes(page);
        ok(!g.some((x) => x.tabela === "ordens_servico" && x.op === "insert"), "limite: nenhuma OS gravada");
        ok(await semRolagemHorizontal(page), "sem rolagem horizontal (limite)");
        await cap(page, `3-limite-${suf}`);
        ok(erros.length === 0, "sem erro no console", erros);
        await ctx.close();
      }

      // 4) Erro genérico: toast em português, nada técnico; console sem dado do cliente
      {
        const { ctx, page, erros, logsConversao } = await abrir(navegador, tipo, tam, tema, "erro");
        await dialogo(page).waitFor({ timeout: 30000 });
        await dialogo(page).getByRole("button", { name: "Criar OS" }).click();
        const t = toast(page, "Erro ao converter");
        await t.waitFor({ timeout: 8000 });
        ok(!/internal error/i.test(await t.innerText()), "toast sem texto técnico");
        ok(await dialogo(page).isVisible(), "diálogo continua aberto para tentar de novo");
        ok(logsConversao.length > 0 && logsConversao.every((l) => !l.includes(NOME_FICTICIO) && !l.includes("90000")), "console com diagnóstico e sem dados do cliente", logsConversao);
        ok(await semRolagemHorizontal(page), "sem rolagem horizontal (erro)");
        await cap(page, `4-erro-generico-${suf}`);
        ok(erros.length === 0, "sem erro no console", erros);
        await ctx.close();
      }
    }
  }

  // Cenários extras (só desktop claro)
  const tam = TAMANHOS[0];
  console.log("\n-- extras");
  {
    const { ctx, page } = await abrir(navegador, tipo, tam, "claro", "permissao");
    await dialogo(page).waitFor({ timeout: 30000 });
    await dialogo(page).getByRole("button", { name: "Criar OS" }).click();
    const t = toast(page, "Sem permissão");
    await t.waitFor({ timeout: 8000 });
    ok(!/row-level/i.test(await t.innerText()), "RLS vira 'Sem permissão' em português");
    await cap(page, "5-sem-permissao-desktop-claro");
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir(navegador, tipo, tam, "claro", "duplicada");
    await dialogo(page).waitFor({ timeout: 30000 });
    await dialogo(page).getByRole("button", { name: "Criar OS" }).click();
    await toast(page, "Orçamento já convertido").waitFor({ timeout: 8000 });
    const g = await gravacoes(page);
    ok(!g.some((x) => x.tabela === "ordens_servico" && x.op === "insert"), "já convertido: não cria outra OS");
    ok(g.some((x) => x.tabela === "orcamentos" && x.op === "update"), "já convertido: só marca o orçamento");
    await cap(page, "6-ja-convertido-desktop-claro");
    await ctx.close();
  }
  for (const t2 of TAMANHOS) {
    const { ctx, page } = await abrir(navegador, tipo, t2, "claro", "semcliente");
    await dialogo(page).waitFor({ timeout: 30000 });
    ok(await dialogo(page).getByRole("button", { name: "Criar OS" }).isDisabled(), `sem cliente: botão desabilitado (${t2.nome})`);
    ok(await dialogo(page).getByText(/Orçamento sem cliente/).isVisible(), `sem cliente: aviso visível (${t2.nome})`);
    await cap(page, `7-sem-cliente-${t2.nome}-claro`);
    await ctx.close();
  }
  for (const t2 of TAMANHOS) {
    const { ctx, page, erros } = await abrir(navegador, tipo, t2, "claro", "visualizar");
    await page.getByRole("button", { name: "Converter em OS" }).waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Converter em OS" }).click();
    await dialogo(page).waitFor({ timeout: 5000 });
    ok(await dialogo(page).getByText("ORC-0007").isVisible(), `Visualizar abre o mesmo diálogo (${t2.nome})`);
    await cap(page, `8-visualizar-abre-dialogo-${t2.nome}-claro`);
    ok(erros.length === 0, "sem erro no console", erros);
    await ctx.close();
  }
  await navegador.close();
}

console.log(falhas === 0 ? "\nTUDO OK" : `\n${falhas} FALHA(S)`);
process.exit(falhas === 0 ? 0 : 1);
