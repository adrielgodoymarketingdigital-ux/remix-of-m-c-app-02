// Tela "Taxas de Cartão": componente REAL (dev/taxas-cartao.html), Supabase
// simulado aqui (inclui criar/editar/excluir em memória), rede externa bloqueada.
//
//   npx vite --port 8262 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-taxas-cartao-tela/tela.playwright.mjs <pasta-saida>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-taxas-cartao");
mkdirSync(SAIDA, { recursive: true });

const DONO = "00000000-0000-4000-8000-0000000000aa";
const TEXTOS = {
  pt: { convite: "Toque para definir as taxas", ajuda: "Toque no nome da bandeira para definir as taxas de débito, crédito e parcelas." },
  es: { convite: "Toca para definir las tasas", ajuda: "Toca el nombre de la marca para definir las tasas de débito, crédito y cuotas." },
};
let falhas = 0, feitos = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });

async function abrir({ largura, tema, idioma }) {
  const user = { id: DONO, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: DONO, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const nova = (id, bandeira, p = {}) => ({ id, user_id: DONO, empresa_id: null, bandeira, taxa_debito: 0, taxa_credito: 0, taxas_parcelado: {}, ativo: true, created_at: "2026-01-01T00:00:00Z", ...p });
  const estado = {
    escritas: [],
    taxas: [
      nova("t-amex", "Amex"), nova("t-diners", "Diners"), nova("t-elo", "Elo", { taxas_parcelado: { 2: 4.5 } }),
      nova("t-hiper", "Hipercard", { ativo: false, taxa_debito: 2 }), nova("t-master", "Mastercard", { taxa_debito: 1.5, taxa_credito: 3.2 }), nova("t-visa", "Visa"),
    ],
  };
  const celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 740 }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s)), sessao);
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (metodo === "OPTIONS") return rota.fulfill({ status: 204, headers: cors });
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: user, headers: cors });
    if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ json: sessao, headers: cors });
    if (url.pathname.includes("/rpc/")) return rota.fulfill({ json: null, headers: cors });
    if (url.pathname.endsWith("/taxas_cartao")) {
      const id = (url.searchParams.get("id") ?? "").replace(/^eq\./, "");
      if (metodo !== "GET") estado.escritas.push({ metodo, id, corpo: req.postDataJSON?.() ?? null });
      if (metodo === "POST") { estado.taxas.push(nova(`t-nova-${estado.taxas.length}`, "", req.postDataJSON())); return rota.fulfill({ status: 201, body: "", headers: cors }); }
      if (metodo === "PATCH") { Object.assign(estado.taxas.find((l) => l.id === id), req.postDataJSON()); return rota.fulfill({ status: 204, headers: cors }); }
      if (metodo === "DELETE") { estado.taxas = estado.taxas.filter((l) => l.id !== id); return rota.fulfill({ status: 204, headers: cors }); }
      return rota.fulfill({ json: [...estado.taxas].sort((a, b) => a.bandeira.localeCompare(b.bandeira)), headers: cors });
    }
    if (metodo !== "GET" && metodo !== "HEAD") return rota.fulfill({ status: 403, json: { message: "bloqueada" }, headers: cors });
    if ((req.headers()["accept"] ?? "").includes("vnd.pgrst.object")) return rota.fulfill({ status: 406, json: { code: "PGRST116", details: "The result contains 0 rows", message: "0 linhas" }, headers: cors });
    return rota.fulfill({ json: [], headers: cors });
  });
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`http://127.0.0.1:8262/dev/taxas-cartao.html?tema=${tema}&idioma=${idioma}`);
  return { ctx, pg, estado, erros };
}

async function cenario({ largura, tema, idioma }) {
  const nome = `${largura}-${tema}-${idioma}`;
  // Cenários em paralelo: cada um junta o próprio relatório e imprime no fim.
  const linhas = [`\n${nome}`];
  const ok = (c, m, x) => { feitos++; if (!c) falhas++; linhas.push(`  ${c ? "✓" : "✗"} ${m} ${c || x === undefined ? "" : JSON.stringify(x).slice(0, 500)}`); };
  const { ctx, pg, estado, erros } = await abrir({ largura, tema, idioma });
  const { convite, ajuda } = TEXTOS[idioma];
  // Linha = AccordionItem (a div que contém o cabeçalho e o conteúdo).
  const linha = (b) => pg.locator("div.border.rounded-lg.px-4").filter({ has: pg.locator("h3 span", { hasText: new RegExp(`^${b}$`) }) });
  const gatilho = (b) => linha(b).locator("h3 > button");
  const aberta = async (b) => (await gatilho(b).getAttribute("aria-expanded")) === "true";
  const abertas = () => pg.locator('h3 > button[aria-expanded="true"]').count();
  const giro = (b) => gatilho(b).locator(":scope > svg").evaluate((e) => getComputedStyle(e).transform);
  await linha("Visa").waitFor({ timeout: 40000 });
  await pg.getByText(ajuda, { exact: true }).waitFor();
  ok(true, "texto de ajuda");

  const setas = await pg.locator("h3 > button > svg").evaluateAll((es) => es.map((e) => e.getBoundingClientRect().width));
  ok(setas.length === 6 && setas.every((w) => w > 0), "seta visível nas 6 bandeiras", setas);
  const com = [];
  for (const b of ["Amex", "Diners", "Elo", "Hipercard", "Mastercard", "Visa"]) if (await linha(b).getByText(convite).count()) com.push(b);
  ok(com.join() === "Amex,Diners,Visa", "convite só nas bandeiras com tudo em 0% (Elo tem parcela, Hipercard tem débito)", com);
  const tMaster = await gatilho("Mastercard").innerText();
  ok(tMaster.includes("Déb: 1.5%") && tMaster.includes("Créd: 3.2%"), "badges Déb/Créd como antes", tMaster);
  const tHiper = await gatilho("Hipercard").innerText();
  ok(tHiper.includes("Inativa") && !tHiper.includes("Déb"), "inativa como antes", tHiper);
  const cabe = await pg.getByRole("dialog").evaluate((d) => {
    const c = d.getBoundingClientRect();
    return d.scrollWidth <= d.clientWidth && [...d.querySelectorAll("h3, h3 span, [role=switch]")].every((e) => e.getBoundingClientRect().right <= c.right);
  });
  ok(cabe, "nada passa da largura do diálogo");
  await pg.screenshot({ path: path.join(SAIDA, `lista-${nome}.png`) });

  await linha("Visa").getByRole("switch").click();
  await pg.waitForFunction(() => document.querySelectorAll('[role=switch][aria-checked=false]').length === 2);
  ok((await abertas()) === 0 && estado.escritas.at(-1).corpo.ativo === false, "chavinha grava ativo e não abre a bandeira");
  await linha("Visa").locator("button.text-destructive").click();
  const excluir = pg.getByRole("alertdialog");
  await excluir.getByText("Excluir bandeira").waitFor();
  ok((await pg.locator('h3 > button[aria-expanded="true"]').count()) === 0, "lixeira abre só a confirmação");
  await excluir.getByRole("button", { name: "Cancelar" }).click();
  await excluir.waitFor({ state: "hidden" });

  const antes = await giro("Amex");
  await gatilho("Amex").click();
  await linha("Amex").getByRole("button", { name: "Editar Taxas" }).waitFor();
  await pg.waitForTimeout(350);
  ok((await aberta("Amex")) && (await giro("Amex")) !== antes, "tocar na linha abre (em leitura) e a seta gira", [antes, await giro("Amex")]);
  await linha("Amex").getByRole("switch").click();
  await pg.waitForTimeout(300);
  ok(await aberta("Amex"), "chavinha também não fecha a bandeira aberta");
  await gatilho("Amex").click();
  await pg.waitForTimeout(350);
  ok(!(await aberta("Amex")), "tocar de novo fecha");

  // Criar: TESTE entra no fim da lista e abre já em edição, à vista.
  await pg.getByPlaceholder("Ex: Visa, Mastercard...").fill(" TESTE ");
  await pg.getByRole("button", { name: "Adicionar" }).click();
  const salvar = linha("TESTE").getByRole("button", { name: "Salvar" });
  await salvar.waitFor();
  await pg.waitForTimeout(900);
  ok((await aberta("TESTE")) && (await abertas()) === 1, "bandeira nova abre já em edição");
  const debito = linha("TESTE").locator('input[inputmode="decimal"]').first();
  const visivel = await debito.evaluate((e) => {
    const c = e.getBoundingClientRect(), d = e.closest("[role=dialog]").getBoundingClientRect();
    return c.top >= d.top && c.bottom <= d.bottom;
  });
  ok(visivel, "campo de débito à vista sem rolar");
  await pg.screenshot({ path: path.join(SAIDA, `nova-${nome}.png`) });
  const criada = estado.escritas.find((e) => e.metodo === "POST").corpo;
  ok(criada.bandeira === "TESTE" && criada.taxa_debito === 0 && criada.ativo === true, "criação grava o mesmo de antes", criada);
  await debito.fill("1,99");
  await salvar.click();
  await linha("TESTE").getByRole("button", { name: "Editar Taxas" }).waitFor();
  ok((await gatilho("TESTE").innerText()).includes("Déb: 1.99%"), "salvar mostra o badge");
  ok(estado.escritas.at(-1).corpo.taxa_debito === 1.99, "grava 1.99", estado.escritas.at(-1));
  await gatilho("TESTE").click();
  await pg.waitForTimeout(350);
  ok((await linha("TESTE").getByText(convite).count()) === 0, "com taxa, o convite some");

  await linha("TESTE").locator("button.text-destructive").click();
  await excluir.getByRole("button", { name: "Excluir" }).click();
  await linha("TESTE").waitFor({ state: "detached" });
  ok(estado.taxas.length === 6 && (await abertas()) === 0, "excluir com confirmação");
  ok(!erros.length, "sem erro na página", erros);
  if (largura > 600) {
    const topos = await gatilho("Mastercard").locator("div.rounded-full").evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().top)));
    ok(topos.length === 2 && topos[0] === topos[1], "no computador os dois badges ficam na mesma linha", topos);
  }
  await ctx.close();
  console.log(linhas.join("\n"));
}

const cenarios = [1280, 360].flatMap((largura) => ["claro", "escuro"].map((tema) => ({ largura, tema, idioma: "pt" })));
cenarios.push({ largura: 360, tema: "claro", idioma: "es" });
const resultados = await Promise.allSettled(cenarios.map(cenario));
resultados.forEach((r, i) => { if (r.status === "rejected") { falhas++; feitos++; console.log(`\n✗ ${JSON.stringify(cenarios[i])} interrompido:`, r.reason); } });
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} verificações passaram`);
process.exit(falhas ? 1 : 0);
