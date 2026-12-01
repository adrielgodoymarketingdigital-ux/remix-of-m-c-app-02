// Capturas e checagens do "Enviar por WhatsApp" do orçamento, na página de dev
// (dev/orcamento-whatsapp.html, Supabase simulado, dados fictícios). Nada sai de localhost.
//   npx vite --port 8131   (na raiz do worktree)
//   PLAYWRIGHT_PATH=/caminho/node_modules/playwright node scripts/testes-orcamento-whatsapp/tela.playwright.mjs <pasta-saida> [ambos|chromium|webkit]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-orcamento-whatsapp");
const NAVEGADORES = (process.argv[3] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [process.argv[3]];
const BASE = process.env.BASE_URL ?? "http://localhost:8131/dev/orcamento-whatsapp.html";
mkdirSync(SAIDA, { recursive: true });

let falhas = 0;
let total = 0;
const ok = (c, m, x) => {
  total++;
  if (c) console.log("  ✓", m);
  else {
    falhas++;
    console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 400));
  }
};

const ROTULO = (n) => `Enviar o orçamento ORC-000${n} por WhatsApp`;
const ROTULO_ES = (n) => `Enviar el presupuesto ORC-000${n} por WhatsApp`;

async function abrir(navegador, { celular = false, query = {}, compartilhar = false }) {
  const contexto = await navegador.newContext({
    viewport: celular ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    deviceScaleFactor: celular ? 2 : 1,
    isMobile: celular && navegador.browserType().name() === "chromium",
    hasTouch: celular,
    acceptDownloads: true,
  });
  if (compartilhar) {
    // Simula um celular com compartilhar arquivo: registra o que seria compartilhado.
    await contexto.addInitScript(() => {
      window.__compartilhado = null;
      navigator.canShare = () => true;
      navigator.share = async (d) => {
        window.__compartilhado = { texto: d.text, arquivos: (d.files || []).map((f) => ({ nome: f.name, tipo: f.type, tamanho: f.size })) };
      };
    });
  }
  const pagina = await contexto.newPage();
  const erros = [];
  const externas = [];
  pagina.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  pagina.on("pageerror", (e) => erros.push(String(e)));
  pagina.on("request", (r) => {
    const u = new URL(r.url());
    if (u.hostname !== "localhost" && u.hostname !== "127.0.0.1" && !u.protocol.startsWith("blob") && !u.protocol.startsWith("data")) externas.push(r.url());
  });
  const q = new URLSearchParams(query).toString();
  await pagina.goto(`${BASE}?${q}`);
  await pagina.waitForLoadState("networkidle");
  return { contexto, pagina, erros, externas };
}

const semRolagemHorizontal = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function rodar(nome) {
  console.log(`\n== ${nome} ==`);
  const navegador = await pw[nome].launch();
  const pre = (s) => path.join(SAIDA, `${nome}-${s}.png`);

  // 1) Computador: botão na linha, claro.
  {
    const { contexto, pagina, erros, externas } = await abrir(navegador, { query: { cena: "desktop" } });
    const botao = pagina.getByRole("button", { name: ROTULO(1) });
    await botao.waitFor();
    ok((await pagina.getByRole("button", { name: /por WhatsApp/ }).count()) === 3, "desktop: 1 botão por linha (3)");
    await pagina.screenshot({ path: pre("01-desktop-tabela-claro"), fullPage: true });

    // Foco por teclado: Tab até o botão do 1º orçamento.
    await pagina.locator("body").click({ position: { x: 5, y: 5 } });
    let achou = false;
    for (let i = 0; i < 40 && !achou; i++) {
      // Safari/WebKit no Mac só passa por botões com Option+Tab (padrão do sistema).
      await pagina.keyboard.press(nome === "webkit" ? "Alt+Tab" : "Tab");
      achou = await pagina.evaluate((r) => document.activeElement?.getAttribute("aria-label") === r, ROTULO(1));
    }
    ok(achou, "desktop: botão alcançável pelo Tab");
    const anel = await pagina.evaluate(() => getComputedStyle(document.activeElement).boxShadow);
    ok(anel && anel !== "none", "desktop: foco visível (anel)", anel);
    await pagina.screenshot({ path: pre("02-desktop-foco-teclado"), clip: { x: 640, y: 0, width: 640, height: 320 } });

    // Abre o diálogo pelo teclado (Enter) e envia.
    await pagina.keyboard.press("Enter");
    const dialogo = pagina.getByRole("dialog");
    await dialogo.waitFor();
    const msg = (await pagina.locator("[data-mensagem-whatsapp]").innerText()).replace(/\u00a0/g, " ");
    ok(msg.startsWith("Olá, Maria! Tudo bem?"), "desktop: saudação com o primeiro nome", msg.slice(0, 60));
    ok(msg.includes("Desconto: R$ 20,00") && msg.includes("*Total: R$ 390,00*"), "desktop: desconto e total");
    ok(msg.trim().endsWith("Assistência Exemplo"), "desktop: assina com a loja");
    ok((await pagina.getByLabel("WhatsApp do cliente").inputValue()) === "(11) 90000-0001", "desktop: telefone do orçamento preenchido");
    const enviar = pagina.getByRole("button", { name: "Abrir WhatsApp e baixar o PDF" });
    await enviar.waitFor();
    await pagina.waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => b.textContent?.includes("Abrir WhatsApp") && b.disabled));
    await pagina.waitForTimeout(400);
    await pagina.screenshot({ path: pre("03-desktop-dialogo") });
    const [download] = await Promise.all([pagina.waitForEvent("download", { timeout: 15000 }), enviar.click()]);
    ok(download.suggestedFilename() === "orcamento-ORC-0001.pdf", "desktop: PDF baixado com o nome certo", download.suggestedFilename());
    const link = await pagina.evaluate(() => window.__linksAbertos[0]);
    ok(link?.startsWith("https://wa.me/5511900000001?text="), "desktop: wa.me com 55 + número", link?.slice(0, 50));
    const texto = new URL(link).searchParams.get("text");
    ok(texto.replace(/\u00a0/g, " ") === msg, "desktop: o texto do link é o da prévia");
    await pagina.getByText("PDF baixado: anexe na conversa").waitFor();
    ok(true, "desktop: aviso 'PDF baixado: anexe na conversa'");
    await pagina.screenshot({ path: pre("04-desktop-link-wame-e-aviso") });
    ok(erros.length === 0, "desktop: sem erro no console", erros);
    ok(externas.length === 0, "desktop: nenhuma requisição fora de localhost", externas);
    await contexto.close();
  }

  // 2) Computador escuro + caso sem telefone.
  {
    const { contexto, pagina, erros } = await abrir(navegador, { query: { cena: "desktop", tema: "escuro" } });
    await pagina.getByRole("button", { name: ROTULO(2) }).waitFor();
    await pagina.screenshot({ path: pre("05-desktop-tabela-escuro"), fullPage: true });
    await pagina.getByRole("button", { name: ROTULO(2) }).click();
    await pagina.getByRole("dialog").waitFor();
    ok((await pagina.getByLabel("WhatsApp do cliente").inputValue()) === "", "sem telefone: campo vazio");
    ok(await pagina.getByText("O orçamento não tem telefone.", { exact: false }).isVisible(), "sem telefone: dica de digitar ou escolher o contato");
    await pagina.waitForTimeout(400);
    await pagina.screenshot({ path: pre("06-desktop-sem-telefone-escuro") });
    await pagina.getByLabel("WhatsApp do cliente").fill("1234");
    ok(await pagina.getByText("Número incompleto. Use DDD + número.").isVisible(), "sem telefone: número incompleto avisa");
    ok(await pagina.getByRole("button", { name: "Abrir WhatsApp e baixar o PDF" }).isDisabled(), "sem telefone: incompleto desativa o envio");
    await pagina.screenshot({ path: pre("07-desktop-numero-incompleto-escuro") });
    await pagina.getByLabel("WhatsApp do cliente").fill("");
    await Promise.all([pagina.waitForEvent("download", { timeout: 15000 }), pagina.getByRole("button", { name: "Abrir WhatsApp e baixar o PDF" }).click()]);
    const link = await pagina.evaluate(() => window.__linksAbertos[0]);
    ok(link?.startsWith("https://wa.me/?text="), "sem telefone: vazio abre wa.me sem destino (escolher contato)", link?.slice(0, 40));
    ok(new URL(link).searchParams.get("text").startsWith("Olá, João!"), "sem telefone: saudação com nome");
    ok(erros.length === 0, "escuro: sem erro no console", erros);
    await contexto.close();
  }

  // 3) Celular 390×844: cartões, 44 px, sem rolagem horizontal.
  {
    const { contexto, pagina, erros } = await abrir(navegador, { celular: true, query: { cena: "celular" } });
    const botao = pagina.getByRole("button", { name: ROTULO(1) });
    await botao.waitFor();
    const caixa = await botao.boundingBox();
    ok(caixa && caixa.width >= 44 && caixa.height >= 44, "celular: alvo de toque ≥ 44 px", caixa);
    ok(await semRolagemHorizontal(pagina), "celular: sem rolagem horizontal");
    await pagina.screenshot({ path: pre("08-celular-cartoes-claro") });
    await botao.click();
    await pagina.getByRole("dialog").waitFor();
    await pagina.waitForTimeout(400);
    ok(await semRolagemHorizontal(pagina), "celular: diálogo sem rolagem horizontal");
    ok(await pagina.evaluate(() => document.activeElement?.hasAttribute("data-mensagem-whatsapp")), "celular: foco inicial na prévia (teclado não abre sozinho)");
    const alturas = await pagina.getByRole("dialog").getByRole("button").evaluateAll((bs) => bs.filter((b) => b.offsetParent && b.textContent.trim()).map((b) => Math.round(b.getBoundingClientRect().height)));
    ok(alturas.every((h) => h >= 44), "celular: botões do diálogo ≥ 44 px", alturas);
    await pagina.screenshot({ path: pre("09-celular-dialogo") });
    ok(erros.length === 0, "celular: sem erro no console", erros);
    await contexto.close();
  }

  // 4) Celular com compartilhar arquivo (simulado): PDF + texto pelo menu nativo.
  {
    const { contexto, pagina, erros } = await abrir(navegador, { celular: true, compartilhar: true, query: { cena: "celular", tema: "escuro" } });
    await pagina.getByRole("button", { name: ROTULO(3) }).click();
    const compartilhar = pagina.getByRole("button", { name: "Compartilhar PDF e mensagem" });
    await compartilhar.waitFor({ timeout: 15000 });
    await pagina.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent?.includes("Compartilhar PDF") && !b.disabled));
    ok(await pagina.getByRole("button", { name: "Abrir só a conversa (sem PDF)" }).isVisible(), "compartilhar: opção de abrir só a conversa");
    await pagina.screenshot({ path: pre("10-celular-compartilhar-escuro") });
    await compartilhar.click();
    await pagina.waitForFunction(() => window.__compartilhado);
    const c = await pagina.evaluate(() => window.__compartilhado);
    ok(c.arquivos.length === 1 && c.arquivos[0].nome === "orcamento-ORC-0003.pdf" && c.arquivos[0].tipo === "application/pdf" && c.arquivos[0].tamanho > 1000, "compartilhar: 1 PDF anexado", c.arquivos);
    ok(c.texto.startsWith("Olá! Tudo bem?") && c.texto.includes("+ 2 itens") && c.texto.includes("Válido por 7 dias."), "compartilhar: texto sem nome, 5 itens + 2, validade em dias");
    ok((await pagina.getByRole("dialog").count()) === 0, "compartilhar: diálogo fecha depois de compartilhar");
    ok(erros.length === 0, "compartilhar: sem erro no console", erros);
    await contexto.close();
  }

  // 5) Visualizar (computador e celular).
  for (const [celular, sufixo] of [[false, "desktop"], [true, "celular"]]) {
    const { contexto, pagina, erros } = await abrir(navegador, { celular, query: { cena: "visualizar" } });
    const botao = pagina.getByRole("button", { name: ROTULO(1) });
    await botao.waitFor();
    if (celular) {
      const cx = await botao.boundingBox();
      ok(cx && cx.height >= 44, "visualizar celular: botão ≥ 44 px", cx);
      ok(await semRolagemHorizontal(pagina), "visualizar celular: sem rolagem horizontal");
    }
    await pagina.screenshot({ path: pre(`11-visualizar-${sufixo}`) });
    await botao.click();
    await pagina.getByText("Enviar orçamento ORC-0001").waitFor();
    await pagina.waitForTimeout(300);
    await pagina.screenshot({ path: pre(`12-visualizar-${sufixo}-dialogo`) });
    await pagina.keyboard.press("Escape");
    await pagina.waitForTimeout(300);
    ok((await pagina.getByText("Enviar orçamento ORC-0001").count()) === 0 && (await pagina.getByRole("dialog").count()) === 1, `visualizar ${sufixo}: Esc fecha só o envio`);
    ok(erros.length === 0, `visualizar ${sufixo}: sem erro no console`, erros);
    await contexto.close();
  }

  // 6) Espanhol.
  {
    const { contexto, pagina, erros } = await abrir(navegador, { query: { cena: "desktop", idioma: "es" } });
    await pagina.getByRole("button", { name: ROTULO_ES(1) }).click();
    await pagina.getByRole("dialog").waitFor();
    await pagina.waitForFunction(() => document.querySelector("[data-mensagem-whatsapp]")?.textContent?.includes("Assistência Exemplo"));
    const msg = (await pagina.locator("[data-mensagem-whatsapp]").innerText()).replace(/\u00a0/g, " ");
    ok(msg.startsWith("¡Hola, Maria! ¿Cómo está?") && msg.includes("Descuento:") && msg.includes("Válido hasta el"), "es: mensagem em espanhol", msg.slice(0, 80));
    ok(await pagina.getByRole("button", { name: "Abrir WhatsApp y descargar el PDF" }).isVisible(), "es: botões em espanhol");
    await pagina.waitForTimeout(400);
    await pagina.screenshot({ path: pre("13-desktop-espanhol") });
    ok(erros.length === 0, "es: sem erro no console", erros);
    await contexto.close();
  }

  // 7) A URL wa.me gerada, legível na página (texto e número fictícios).
  {
    const { contexto, pagina } = await abrir(navegador, { query: { cena: "desktop" } });
    await pagina.getByRole("button", { name: ROTULO(3) }).click();
    const b = pagina.getByRole("button", { name: "Abrir WhatsApp e baixar o PDF" });
    await pagina.waitForFunction(() => ![...document.querySelectorAll("button")].some((x) => x.textContent?.includes("Abrir WhatsApp") && x.disabled));
    await Promise.all([pagina.waitForEvent("download", { timeout: 15000 }), b.click()]);
    const link = await pagina.evaluate(() => window.__linksAbertos[0]);
    ok(link?.startsWith("https://wa.me/551130000003?text="), "url: fixo de 10 dígitos ganha 55", link?.slice(0, 40));
    await pagina.evaluate((l) => {
      const u = new URL(l);
      const el = document.querySelector("[data-link-aberto]");
      el.style.cssText = "font-size:13px;color:inherit;white-space:pre-wrap";
      el.textContent = `${l}\n\n— decodificado —\nnúmero: ${u.pathname.slice(1)}\n${u.searchParams.get("text")}`;
      el.scrollIntoView();
    }, link);
    await pagina.screenshot({ path: pre("14-url-wame-gerada"), fullPage: true });
    await contexto.close();
  }

  await navegador.close();
}

for (const nome of NAVEGADORES) await rodar(nome);
console.log(`\n${total - falhas}/${total} checagens ok`);
process.exit(falhas ? 1 : 0);
