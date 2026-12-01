// Ocultar itens do Catálogo de Dispositivos: a tela de verdade
// (dev/catalogo-dispositivos-ocultar.html) com o Supabase SIMULADO em memória.
// Dados 100% fictícios; rede externa bloqueada; nada sai da máquina. A tabela
// catalogo_dispositivos_ocultos é uma lista em memória deste processo (GET/POST/
// DELETE); qualquer outra escrita é falha e é respondida com erro.
//
//   npx vite --port 8241 --strictPort --host 127.0.0.1        (no worktree)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-catalogo-ocultar/tela.playwright.mjs <pasta-capturas> [chromium|webkit|ambos]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-catalogo-ocultar");
const NAVEGADORES = (process.argv[3] ?? "ambos") === "ambos" ? ["chromium", "webkit"] : [process.argv[3]];
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8241/dev/catalogo-dispositivos-ocultar.html";
mkdirSync(SAIDA, { recursive: true });

const USUARIO = { id: "00000000-0000-4000-8000-0000000000cd", email: "loja.teste@exemplo.test" };
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 10 * 86400;
const JWT = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USUARIO.id, email: USUARIO.email, role: "authenticated", aud: "authenticated", exp })}.assinatura-ficticia`;
const SESSAO = { access_token: JWT, token_type: "bearer", expires_in: 864000, expires_at: exp, refresh_token: "refresh-ficticio", user: { id: USUARIO.id, email: USUARIO.email, aud: "authenticated", role: "authenticated" } };

const CUSTOM = [
  { id: "c-1", user_id: USUARIO.id, empresa_id: null, nivel: "tipo", nome: "Drone", tipo_valor: null, marca_nome: null, created_at: "2026-11-01T10:00:00Z" },
  { id: "c-2", user_id: USUARIO.id, empresa_id: null, nivel: "modelo", nome: "iPhone Loja Especial", tipo_valor: "Celular", marca_nome: "Apple", created_at: "2026-11-01T10:00:00Z" },
];

let falhas = 0;
let total = 0;
const ok = (c, m, x) => { total++; if (c) console.log("  ✓", m); else { falhas++; console.log("  ✗", m, x === undefined ? "" : JSON.stringify(x).slice(0, 400)); } };

/** Banco simulado: estado.ocultos (linhas), estado.tabelaAusente, estado.funcionario. */
function novoEstado(extra = {}) {
  return { ocultos: [], escritasBloqueadas: [], erros: [], consultasOcultos: 0, seq: 1, ...extra };
}

async function abrir(navegador, { largura = 1280, altura = 800, query = {}, estado }) {
  const ctx = await navegador.newContext({
    viewport: { width: largura, height: altura }, deviceScaleFactor: 2, isMobile: largura < 600 && navegador._tipo === "chromium", hasTouch: largura < 600,
    locale: "pt-BR", timezoneId: "America/Sao_Paulo",
  });
  await ctx.addInitScript(({ sessao }) => {
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(sessao));
  }, { sessao: SESSAO });
  await ctx.route("**/*", async (rota) => {
    const req = rota.request();
    const url = new URL(req.url());
    if (["127.0.0.1", "localhost"].includes(url.hostname) || url.protocol === "data:" || url.protocol === "blob:") return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ status: 200, json: SESSAO.user });
    if (url.pathname.startsWith("/auth/v1/")) return rota.fulfill({ status: 200, json: SESSAO });
    if (url.pathname.includes("/rpc/")) return rota.fulfill({ status: 200, json: null });
    const tabela = url.pathname.match(/\/rest\/v1\/([a-z_]+)/)?.[1];
    const objeto = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const metodo = req.method();

    if (tabela === "catalogo_dispositivos_ocultos") {
      if (estado.tabelaAusente) {
        return rota.fulfill({ status: 404, json: { code: "PGRST205", message: "Could not find the table 'public.catalogo_dispositivos_ocultos' in the schema cache", details: null, hint: null } });
      }
      if (metodo === "GET") { estado.consultasOcultos++; return rota.fulfill({ status: 200, json: estado.ocultos }); }
      if (estado.funcionario) return rota.fulfill({ status: 403, json: { code: "42501", message: "new row violates row-level security policy" } });
      if (metodo === "POST") {
        const corpo = JSON.parse(req.postData() ?? "[]");
        const linhas = Array.isArray(corpo) ? corpo : [corpo];
        const chave = (l) => [l.empresa_id ?? "", l.nivel, (l.tipo_valor ?? "").trim().toLowerCase(), (l.marca_nome ?? "").trim().toLowerCase(), l.nome.trim().toLowerCase()].join("|");
        const existentes = new Set(estado.ocultos.map(chave));
        if (linhas.some((l) => existentes.has(chave(l)))) return rota.fulfill({ status: 409, json: { code: "23505", message: "duplicate key value violates unique constraint" } });
        const novas = linhas.map((l) => ({ id: `o-${estado.seq++}`, created_at: new Date().toISOString(), ...l }));
        estado.ocultos.push(...novas);
        return rota.fulfill({ status: 201, json: novas });
      }
      if (metodo === "DELETE") {
        const ids = (url.searchParams.get("id") ?? "").replace(/^in\.\(/, "").replace(/\)$/, "").split(",").map((s) => s.replace(/"/g, ""));
        estado.ocultos = estado.ocultos.filter((l) => !ids.includes(l.id));
        return rota.fulfill({ status: 204, body: "" });
      }
    }
    if (metodo !== "GET" && metodo !== "HEAD") {
      estado.escritasBloqueadas.push(`${metodo} ${url.pathname}`);
      return rota.fulfill({ status: 403, json: { message: "bloqueado no teste" } });
    }
    if (tabela === "catalogo_dispositivos_custom") return rota.fulfill({ status: 200, json: CUSTOM });
    if (tabela === "loja_funcionarios" && estado.funcionario) {
      const linha = { id: "f-1", loja_user_id: "00000000-0000-4000-8000-0000000000ee", funcionario_user_id: USUARIO.id, ativo: true, empresa_id: null, permissoes: {} };
      return rota.fulfill({ status: 200, json: objeto ? linha : [linha] });
    }
    if (tabela === "os_status_config") return rota.fulfill({ status: 200, json: [
      { id: "st-1", user_id: USUARIO.id, slug: "em_andamento", nome: "Serviço em Andamento", cor: "#3b82f6", ordem: 1, gera_conta: true, tipo_conta: "receber", pedir_data_vencimento: false, ativo: true, is_sistema: true },
    ] });
    if (objeto) return rota.fulfill({ status: 406, json: { code: "PGRST116", message: "0 rows", details: null, hint: null } });
    return rota.fulfill({ status: 200, json: [], headers: { "content-range": "*/0" } });
  });
  const page = await ctx.newPage();
  // 1ª carga do Vite (pré-otimização de dependências) pode passar de 30 s.
  page.setDefaultNavigationTimeout(240_000);
  page.on("console", (m) => { if (m.type() === "error") estado.erros.push(m.text()); });
  page.on("pageerror", (e) => estado.erros.push(String(e)));
  await page.goto(`${BASE}?${new URLSearchParams(query).toString()}`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
  return { ctx, page };
}

const capturar = async (page, nome) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SAIDA, `${nome}.png`) });
  console.log("  📷", `${nome}.png`);
};

const semRolagemHorizontal = (page) => page.evaluate(() => {
  const doc = document.documentElement.scrollWidth <= document.documentElement.clientWidth;
  const dialogo = document.querySelector("[role=dialog]");
  const dentro = !dialogo || dialogo.scrollWidth <= dialogo.clientWidth + 1;
  return doc && dentro;
});

/** Alvos de toque do diálogo (switch, botões) com pelo menos 44 px no celular. */
const alvosPequenos = (page) => page.evaluate(() => {
  const els = [...document.querySelectorAll("[data-lista-catalogo] label, [data-lista-catalogo] button:not([role=switch]), [data-ocultar-todos], [data-mostrar-todos]")];
  return els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && (r.height < 43.5 || r.width < 43.5)).length;
});

const item = (page, nome) => page.locator(`[data-item-catalogo="${nome}"]`).first();
const switchDe = (page, nome) => item(page, nome).locator("[role=switch]");
async function esperar(fn, ms = 4000) {
  const fim = Date.now() + ms;
  for (;;) { if (await fn()) return true; if (Date.now() > fim) return false; await new Promise((r) => setTimeout(r, 80)); }
}

/** Lê os tipos do Select da OS até `pronto` (as respostas simuladas chegam depois do 1º render). */
async function tiposDaOS(page, pronto) {
  let lista = [];
  await esperar(async () => {
    await page.locator("button[role=combobox]").first().click();
    lista = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    return pronto(lista);
  }, 6000);
  return lista;
}

async function irAba(page, aba) {
  await page.getByRole("tab", { name: aba }).click();
  await page.waitForTimeout(200);
}
async function escolherNoSelect(page, indice, texto) {
  await page.locator("[data-dialogo-catalogo] [role=tabpanel][data-state=active] button[role=combobox]").nth(indice).click();
  await page.getByRole("option", { name: texto, exact: false }).first().click();
  await page.waitForTimeout(200);
}

/** Abre o combobox de um campo da etapa Dispositivo e devolve os textos da lista. */
async function opcoesDoCampo(page, id) {
  await page.locator(`#${id}`).click();
  await page.waitForTimeout(200);
  const textos = await page.locator("[cmdk-item]").allInnerTexts();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  return textos.map((t) => t.trim());
}

async function main() {
  for (const tipo of NAVEGADORES) {
    console.log(`\n===== ${tipo} =====`);
    const navegador = await pw[tipo].launch();
    navegador._tipo = tipo;
    const sufixo = tipo === "chromium" ? "" : "-webkit";

    // ---------------- Diálogo: dono, tabela disponível ----------------
    console.log("\n== Diálogo (dono) ==");
    const estado = novoEstado();
    {
      const { ctx, page } = await abrir(navegador, { estado });
      ok(await page.locator("[data-dialogo-catalogo]").isVisible(), "diálogo aberto");
      ok(await esperar(async () => (await page.locator("[data-item-catalogo]").count()) === 13), "aba Tipos: 12 fixos + 1 personalizado", await page.locator("[data-item-catalogo]").count());
      ok(await esperar(() => switchDe(page, "Celular").isEnabled()), "dono: controle ligado");
      ok((await page.locator("[data-aviso-ocultar]").count()) === 0, "dono: sem aviso");
      if (tipo === "chromium") await capturar(page, "01-dialogo-tipos-computador-claro");

      // ocultar um tipo
      await switchDe(page, "Tablet").click();
      ok(await esperar(async () => (await item(page, "Tablet").getAttribute("data-oculto")) === "1"), "Tablet oculto (esmaecido)");
      ok(await esperar(() => estado.ocultos.some((l) => l.nivel === "tipo" && l.nome === "Tablet")), "gravou a linha do tipo");
      ok((await page.locator("[data-contador-ocultos]").innerText()).includes("1 oculto de 13"), "contador 1 de 13", await page.locator("[data-contador-ocultos]").innerText());
      ok(await switchDe(page, "Tablet").getAttribute("aria-label") === "Mostrar na criação de OS: Tablet", "rótulo acessível do switch");
      if (tipo === "chromium") await capturar(page, "02-dialogo-tipo-oculto-esmaecido");

      // foco por teclado visível
      await page.keyboard.press("Tab");
      await switchDe(page, "Celular").focus();
      const foco = await switchDe(page, "Celular").evaluate((e) => getComputedStyle(e).boxShadow !== "none" || getComputedStyle(e).outlineStyle !== "none");
      ok(foco, "switch com foco visível por teclado");
      await page.keyboard.press("Space");
      ok(await esperar(async () => (await item(page, "Celular").getAttribute("data-oculto")) === "1"), "Espaço no teclado oculta Celular");
      await page.keyboard.press("Space");
      ok(await esperar(async () => (await item(page, "Celular").getAttribute("data-oculto")) === "0"), "Espaço de novo mostra Celular");
      ok(await esperar(() => !estado.ocultos.some((l) => l.nome === "Celular")), "ocultar e mostrar em seguida: a linha não fica no banco");
      if (tipo === "chromium") await capturar(page, "03-dialogo-foco-teclado");

      // Ocultar todos (tipo): bloqueia por deixar zero tipos
      await page.locator("[data-ocultar-todos]").click();
      ok(await page.locator("[data-confirmar-ocultar]").isVisible(), "Ocultar todos pede confirmação");
      if (tipo === "chromium") await capturar(page, "04-ocultar-todos-confirmacao");
      await page.getByRole("button", { name: "Ocultar", exact: true }).click();
      await page.waitForTimeout(500);
      ok(estado.ocultos.filter((l) => l.nivel === "tipo").length === 1, "Ocultar todos os TIPOS é recusado (deixe pelo menos um)", estado.ocultos.length);
      ok(await page.getByText("Deixe pelo menos um tipo visível").first().isVisible(), "aviso do último tipo");

      // Marcas: Celular → ocultar Samsung; busca
      await irAba(page, "Marcas");
      await escolherNoSelect(page, 0, "Celular");
      ok(await page.locator("[data-item-catalogo]").count() === 8, "Marcas do Celular (8 fixas)");
      await switchDe(page, "Samsung").click();
      ok(await esperar(() => estado.ocultos.some((l) => l.nivel === "marca" && l.nome === "Samsung" && l.tipo_valor === "Celular")), "Samsung oculta (com tipo)");
      await page.locator("[data-busca-catalogo]").fill("moto");
      ok(await page.locator("[data-item-catalogo]").count() === 1, "busca 'moto' acha Motorola");
      await page.locator("[data-busca-catalogo]").fill("");
      if (tipo === "chromium") await capturar(page, "05-dialogo-marcas-computador");

      // Modelos: Celular/Apple → lista grande, busca, ocultar iPhone 7 e o custom
      await irAba(page, "Modelos");
      await escolherNoSelect(page, 0, "Celular");
      await escolherNoSelect(page, 1, "Apple");
      const nModelos = await page.locator("[data-item-catalogo]").count();
      ok(nModelos > 30, `modelos da Apple listados (${nModelos})`);
      await page.locator("[data-busca-catalogo]").fill("iphone 7");
      ok(await page.locator("[data-item-catalogo]").count() === 2, "busca 'iphone 7' → 2");
      await page.locator("[data-ocultar-todos]").click();
      await page.getByRole("button", { name: "Ocultar", exact: true }).click();
      ok(await esperar(() => estado.ocultos.filter((l) => l.nivel === "modelo").length === 2), "ocultou os 2 da busca");
      await page.locator("[data-busca-catalogo]").fill("");
      await switchDe(page, "iPhone 13").click();
      await switchDe(page, "iPhone Loja Especial").click();
      ok(await esperar(() => estado.ocultos.filter((l) => l.nivel === "modelo").length === 4), "ocultou iPhone 13 e o personalizado");
      if (tipo === "chromium") await capturar(page, "06-dialogo-modelos-computador");

      // Cores: Celular/Apple → ocultar Azul
      await irAba(page, "Cores");
      await escolherNoSelect(page, 0, "Celular");
      await escolherNoSelect(page, 1, "Apple");
      await switchDe(page, "Azul").click();
      ok(await esperar(() => estado.ocultos.some((l) => l.nivel === "cor" && l.nome === "Azul")), "Azul oculta");
      if (tipo === "chromium") await capturar(page, "07-dialogo-cores-computador");

      // estado vazio: tipo personalizado sem marcas
      await irAba(page, "Marcas");
      await escolherNoSelect(page, 0, "Drone");
      ok(await page.locator("[data-lista-vazia]").isVisible(), "estado vazio (Drone sem marcas)");
      if (tipo === "chromium") await capturar(page, "08-dialogo-estado-vazio");

      // aviso do pai oculto: Tablet oculto → aba Marcas do Tablet
      await escolherNoSelect(page, 0, "Tablet");
      ok(await page.locator("[data-aviso-pai-oculto]").isVisible(), "aviso: tipo Tablet oculto esconde as marcas");
      if (tipo === "chromium") await capturar(page, "09-dialogo-pai-oculto");
      ok(estado.escritasBloqueadas.length === 0, "nenhuma outra escrita", estado.escritasBloqueadas);
      ok(estado.erros.length === 0, "sem erro no console", estado.erros);
      await ctx.close();
    }

    // ---------------- Criação de OS com o que foi ocultado ----------------
    console.log("\n== Etapa Dispositivo da OS (depois de ocultar) ==");
    {
      const { ctx, page } = await abrir(navegador, { estado, query: { cena: "os" } });
      const tipos = await tiposDaOS(page, (l) => l.includes("Drone") && !l.includes("Tablet"));
      ok(!tipos.includes("Tablet") && tipos.includes("Celular") && tipos.includes("Drone"), "Tipo: Tablet some; Celular e Drone ficam", tipos);
      await page.locator("button[role=combobox]").first().click();
      if (tipo === "chromium") await capturar(page, "10-os-tipo-sem-tablet");
      await page.getByRole("option", { name: "Celular" }).click();
      await page.waitForTimeout(200);
      const marcas = await opcoesDoCampo(page, "dispositivoMarca");
      ok(!marcas.includes("Samsung") && marcas.includes("Apple") && marcas.some((m) => m.startsWith("Outra")), "Marca: Samsung some; Apple e 'Outra (digitar)' ficam", marcas);
      await page.locator("#dispositivoMarca").click();
      await page.locator("[cmdk-item]", { hasText: /^Apple$/ }).click();
      await page.waitForTimeout(200);
      const modelos = await opcoesDoCampo(page, "dispositivoModelo");
      ok(!modelos.includes("iPhone 13") && !modelos.includes("iPhone 7") && !modelos.includes("iPhone Loja Especial") && modelos.includes("iPhone 13 Pro"), "Modelo: os 4 ocultos somem; iPhone 13 Pro fica", modelos.slice(0, 6));
      ok(modelos.some((m) => m.startsWith("Outro")), "Modelo: 'Outro (digitar)' nunca some");
      await page.locator("#dispositivoModelo").click();
      if (tipo === "chromium") await capturar(page, "11-os-modelos-sem-ocultos");
      await page.keyboard.press("Escape");
      const cores = await opcoesDoCampo(page, "dispositivoCor");
      ok(!cores.includes("Azul") && cores.includes("Preto"), "Cor: Azul some", cores.slice(0, 6));
      ok(estado.erros.length === 0, "sem erro no console", estado.erros);
      await ctx.close();
    }

    // ---------------- Item I: "+ Adicionar modelo" com o nome de um oculto ----------------
    console.log("\n== Adicionar modelo com nome oculto ==");
    {
      const { ctx, page } = await abrir(navegador, { estado, query: { cena: "os" } });
      await tiposDaOS(page, (l) => l.includes("Drone"));
      await page.locator("button[role=combobox]").first().click();
      await page.getByRole("option", { name: "Celular" }).click();
      await page.locator("#dispositivoMarca").click();
      await page.locator("[cmdk-item]", { hasText: /^Apple$/ }).click();
      await page.locator("#dispositivoModelo").click();
      await page.locator("[cmdk-item]", { hasText: "Adicionar novo modelo" }).click();
      await page.locator("[data-radix-popper-content-wrapper] input").fill("iphone 13");
      await page.keyboard.press("Enter");
      ok(await esperar(() => !estado.ocultos.some((l) => l.nivel === "modelo" && l.nome === "iPhone 13")), "dono digitou 'iphone 13' (oculto): voltou a aparecer");
      ok(await esperar(async () => (await page.locator("[data-valores]").innerText()).includes('"modelo":"iPhone 13"')), "e ficou selecionado");
      ok(await page.getByText("voltou a aparecer").first().isVisible().catch(() => false), "aviso 'voltou a aparecer'");
      ok(estado.escritasBloqueadas.length === 0, "não criou duplicata no catálogo personalizado", estado.escritasBloqueadas);
      await ctx.close();
      // volta o iPhone 13 a oculto para as cenas seguintes
      estado.ocultos.push({ id: `o-${estado.seq++}`, user_id: USUARIO.id, empresa_id: null, nivel: "modelo", nome: "iPhone 13", tipo_valor: "Celular", marca_nome: "Apple" });
    }

    // ---------------- Item D: edição com valor oculto ----------------
    console.log("\n== Edição de OS com valor oculto ==");
    {
      const { ctx, page } = await abrir(navegador, { estado, query: { cena: "os", editar: "1" } });
      await esperar(async () => (await page.locator("#dispositivoCor").innerText()).includes("(oculto)"), 8000);
      const gatilhoModelo = (await page.locator("#dispositivoModelo").innerText()).replace(/\s+/g, " ").trim();
      ok(gatilhoModelo === "iPhone 13 (oculto)", "Modelo atual oculto continua selecionado com '(oculto)'", gatilhoModelo);
      const gatilhoCor = (await page.locator("#dispositivoCor").innerText()).replace(/\s+/g, " ").trim();
      ok(gatilhoCor === "Azul (oculto)", "Cor atual oculta continua com '(oculto)'", gatilhoCor);
      ok((await page.locator("[data-valores]").innerText()).includes('"modelo":"iPhone 13"'), "o valor não foi zerado");
      const modelos = await opcoesDoCampo(page, "dispositivoModelo");
      ok(modelos.some((m) => /^iPhone 13\s*\(oculto\)$/.test(m)), "na lista ele aparece marcado", modelos.filter((m) => m.startsWith("iPhone 13")));
      ok(!modelos.includes("iPhone 7"), "os outros ocultos continuam fora");
      await page.locator("#dispositivoModelo").click();
      if (tipo === "chromium") await capturar(page, "12-os-edicao-valor-oculto");
      await page.keyboard.press("Escape");
      ok(estado.erros.length === 0, "sem erro no console", estado.erros);
      await ctx.close();
    }

    // ---------------- Aparelho adicional e OS simplificada ----------------
    console.log("\n== Aparelho adicional e OS simplificada ==");
    {
      const { ctx, page } = await abrir(navegador, { estado, query: { cena: "adicional", editar: "1" } });
      await esperar(async () => (await page.locator("#adicionalModelo").innerText()).includes("(oculto)"), 8000);
      const g = (await page.locator("#adicionalModelo").innerText()).replace(/\s+/g, " ").trim();
      ok(g === "iPhone 13 (oculto)", "aparelho adicional: valor oculto mantido", g);
      const marcas = await opcoesDoCampo(page, "adicionalMarca");
      ok(!marcas.includes("Samsung"), "aparelho adicional: Samsung some");
      ok(estado.erros.length === 0, "sem erro no console", estado.erros);
      await ctx.close();
    }
    {
      const { ctx, page } = await abrir(navegador, { estado, largura: 390, altura: 844, query: { cena: "simplificada" } });
      const tipoSel = page.locator("[role=dialog] button[role=combobox]").filter({ hasText: "Selecione o tipo" }).first();
      await tipoSel.scrollIntoViewIfNeeded();
      let tipos = [];
      await esperar(async () => {
        await tipoSel.click();
        tipos = (await page.getByRole("option").allInnerTexts()).map((t) => t.trim());
        await page.keyboard.press("Escape");
        await page.waitForTimeout(100);
        return tipos.includes("Drone") && !tipos.includes("Tablet");
      }, 6000);
      ok(!tipos.includes("Tablet") && tipos.includes("Celular"), "OS simplificada: Tablet some", tipos);
      await page.keyboard.press("Escape");
      ok(estado.erros.length === 0, "sem erro no console", estado.erros);
      await ctx.close();
    }

    // ---------------- Celular 390×844 (claro, escuro, espanhol) ----------------
    console.log("\n== Celular 390×844 ==");
    for (const [tema, idioma, nome] of [[undefined, undefined, "claro"], ["escuro", undefined, "escuro"], [undefined, "es", "espanhol"]]) {
      const { ctx, page } = await abrir(navegador, { estado, largura: 390, altura: 844, query: { ...(tema ? { tema } : {}), ...(idioma ? { idioma } : {}) } });
      ok(await semRolagemHorizontal(page), `celular ${nome}: sem rolagem horizontal (Tipos)`);
      ok((await alvosPequenos(page)) === 0, `celular ${nome}: alvos de toque ≥ 44 px`, await alvosPequenos(page));
      await capturar(page, `20-celular-tipos-${nome}${sufixo}`);
      const abas = idioma === "es" ? ["Marcas", "Modelos", "Colores"] : ["Marcas", "Modelos", "Cores"];
      await irAba(page, abas[0]);
      await escolherNoSelect(page, 0, "Celular");
      ok(await semRolagemHorizontal(page), `celular ${nome}: sem rolagem horizontal (Marcas)`);
      await capturar(page, `21-celular-marcas-${nome}${sufixo}`);
      await irAba(page, abas[1]);
      await escolherNoSelect(page, 0, "Celular");
      await escolherNoSelect(page, 1, "Apple");
      ok(await semRolagemHorizontal(page), `celular ${nome}: sem rolagem horizontal (Modelos)`);
      ok((await alvosPequenos(page)) === 0, `celular ${nome}: alvos ≥ 44 px (Modelos)`, await alvosPequenos(page));
      // rola a lista grande até o fim (a lista está no diálogo, que rola)
      const t0 = Date.now();
      await page.locator("[data-item-catalogo]").last().scrollIntoViewIfNeeded();
      ok(Date.now() - t0 < 1500, `celular ${nome}: rola até o último modelo rápido (${Date.now() - t0} ms)`);
      await page.locator("[data-dialogo-catalogo]").evaluate((d) => { d.scrollTop = 0; });
      await capturar(page, `22-celular-modelos-${nome}${sufixo}`);
      await irAba(page, abas[2]);
      await escolherNoSelect(page, 0, "Celular");
      await escolherNoSelect(page, 1, "Apple");
      ok(await semRolagemHorizontal(page), `celular ${nome}: sem rolagem horizontal (Cores)`);
      await capturar(page, `23-celular-cores-${nome}${sufixo}`);
      ok(estado.erros.length === 0, `celular ${nome}: sem erro no console`, estado.erros);
      await ctx.close();
    }

    // ---------------- Computador escuro / espanhol ----------------
    for (const [q, nome] of [[{ tema: "escuro" }, "escuro"], [{ idioma: "es" }, "espanhol"]]) {
      const { ctx, page } = await abrir(navegador, { estado, query: q });
      await capturar(page, `24-computador-tipos-${nome}${sufixo}`);
      ok(await semRolagemHorizontal(page), `computador ${nome}: sem rolagem horizontal`);
      await ctx.close();
    }

    // ---------------- Funcionário: só lê ----------------
    console.log("\n== Funcionário ==");
    {
      const e = novoEstado({ funcionario: true, ocultos: [{ id: "o-x", user_id: "00000000-0000-4000-8000-0000000000ee", empresa_id: null, nivel: "tipo", nome: "Tablet", tipo_valor: null, marca_nome: null }] });
      const { ctx, page } = await abrir(navegador, { estado: e });
      ok(await esperar(async () => (await item(page, "Tablet").getAttribute("data-oculto")) === "1"), "funcionário vê o que o dono ocultou");
      ok(await esperar(async () => (await page.locator("[data-aviso-ocultar]").count()) === 1), "funcionário: aviso aparece");
      ok(await switchDe(page, "Celular").isDisabled(), "funcionário: controles desligados");
      ok(await page.locator("[data-ocultar-todos]").isDisabled(), "funcionário: Ocultar todos desligado");
      ok((await page.locator("[data-aviso-ocultar]").innerText()).includes("Só o dono"), "funcionário: aviso 'Só o dono'");
      if (tipo === "chromium") await capturar(page, "13-funcionario-so-le");
      await ctx.close();
      const os = await abrir(navegador, { estado: e, query: { cena: "os" } });
      const tipos = await tiposDaOS(os.page, (l) => !l.includes("Tablet"));
      ok(!tipos.includes("Tablet"), "funcionário: ocultação do dono vale na OS");
      ok(e.erros.length === 0, "sem erro no console", e.erros);
      await os.ctx.close();
    }

    // ---------------- Tabela inexistente (modo tolerante) ----------------
    console.log("\n== Tabela inexistente ==");
    {
      const e = novoEstado({ tabelaAusente: true });
      const { ctx, page } = await abrir(navegador, { estado: e });
      ok(await esperar(async () => (await page.locator("[data-aviso-ocultar]").count()) === 1 && (await page.locator("[data-item-catalogo]").count()) === 13), "sem tabela: aviso aparece");
      ok(await switchDe(page, "Celular").isDisabled(), "sem tabela: controles desligados");
      ok((await page.locator("[data-aviso-ocultar]").innerText()).includes("ainda não está disponível"), "sem tabela: aviso discreto");
      ok(await page.locator("[data-item-catalogo]").count() === 13, "sem tabela: lista normal");
      if (tipo === "chromium") await capturar(page, "14-tabela-inexistente-dialogo");
      await ctx.close();
      const os = await abrir(navegador, { estado: e, query: { cena: "os" } });
      const tipos = await tiposDaOS(os.page, (l) => l.length === 13);
      ok(tipos.length === 13, "sem tabela: OS com todos os tipos", tipos.length);
      await os.page.locator("button[role=combobox]").first().click();
      await os.page.getByRole("option", { name: "Celular" }).click();
      const marcas = await opcoesDoCampo(os.page, "dispositivoMarca");
      ok(marcas.includes("Samsung"), "sem tabela: nada oculto na OS");
      ok(e.consultasOcultos <= 1, `sem tabela: consultou no máximo 1 vez (${e.consultasOcultos})`);
      if (tipo === "chromium") await capturar(os.page, "15-tabela-inexistente-os");
      const errosReais = e.erros.filter((m) => !m.includes("404"));
      ok(errosReais.length === 0, "sem tabela: sem erro no console (fora o 404 da própria consulta)", errosReais);
      await os.ctx.close();
    }

    // ---------------- OS antes de ocultar (referência) ----------------
    {
      const e = novoEstado();
      const { ctx, page } = await abrir(navegador, { estado: e, query: { cena: "os" } });
      ok((await tiposDaOS(page, (l) => l.length === 13)).length === 13, "antes de ocultar: 13 tipos na OS");
      await page.locator("button[role=combobox]").first().click();
      await page.getByRole("option", { name: "Celular" }).click();
      await page.locator("#dispositivoMarca").click();
      await page.locator("[cmdk-item]", { hasText: /^Apple$/ }).click();
      await page.locator("#dispositivoModelo").click();
      if (tipo === "chromium") await capturar(page, "16-os-modelos-antes-de-ocultar");
      ok(e.consultasOcultos === 1, `uma consulta de ocultos por tela (${e.consultasOcultos})`);
      await ctx.close();
    }

    await navegador.close();
  }
  console.log(`\n${total - falhas}/${total} ok`);
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
