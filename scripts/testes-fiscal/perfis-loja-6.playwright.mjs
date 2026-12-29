// Fiscal > Perfis fiscais: componentes REAIS (dev/perfis-fiscais.html), Supabase
// simulado aqui (com o gatilho de confirmação em memória), rede externa bloqueada.
//
//   npx vite --port 8263 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-fiscal/perfis-loja-6.playwright.mjs <pasta-saida>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-perfis-fiscais");
mkdirSync(SAIDA, { recursive: true });
const DONO = "00000000-0000-4000-8000-0000000000aa";
let falhas = 0, feitos = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });

async function abrir({ largura, tema, idioma, st = false }) {
  const user = { id: DONO, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: DONO, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const linha = (id, nome, cfop, csosn_cst, p = {}) => ({ id, user_id: null, nome, descricao: null, ativo: true, validado_em: null, confirmado_em: null, regime_tributario: "simples_nacional", cfop, csosn_cst, origem: null, pis_cofins: "49", aliquota_credito_sn: null, uf: null, tipo_item: "produto", ...p });
  const estado = { escritas: [], rpcs: [], falhar: false, perfis: [
    linha("m1", "Peça, dentro do estado", "5102", "102"), linha("m2", "Peça, fora do estado", "6102", "102"),
    linha("m3", "Peça com ST, dentro do estado", "5405", "500"), linha("m4", "Peça com ST, fora do estado", "6403", "202"),
    linha("m5", "Peça com crédito", "5102", "101"),
  ] };
  const celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 740 }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => {
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s));
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__copiado = t; } } });
  }, sessao);
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (metodo === "OPTIONS") return rota.fulfill({ status: 204, headers });
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: user, headers });
    if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ json: sessao, headers });
    if (url.pathname.includes("/rpc/")) { estado.rpcs.push({ nome: url.pathname.split("/").pop(), corpo: req.postDataJSON() }); return rota.fulfill({ json: { ok: true }, headers }); }
    if (url.pathname.endsWith("/fiscal_perfis_tributarios")) {
      if (estado.falhar) return rota.fulfill({ status: 500, json: { message: "falha simulada" }, headers });
      if (metodo === "GET") return rota.fulfill({ json: estado.perfis, headers });
      const corpo = req.postDataJSON(), id = (url.searchParams.get("id") ?? "").replace("eq.", "");
      estado.escritas.push({ metodo, corpo, filtros: url.search });
      if (metodo === "POST") { const novo = linha(`p${estado.perfis.length}`, "", "", "", { regime_tributario: null, ...corpo }); estado.perfis.push(novo); return rota.fulfill({ status: 201, json: [{ id: novo.id }], headers }); }
      if (metodo === "PATCH") { Object.assign(estado.perfis.find((p) => p.id === id), corpo); return rota.fulfill({ json: [{ id }], headers }); }
    }
    return rota.fulfill({ status: metodo === "GET" ? 200 : 403, json: [], headers });
  });
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  if (st === "falha") estado.falhar = true;
  await pg.goto(`http://127.0.0.1:8263/dev/perfis-fiscais.html?tema=${tema}&idioma=${idioma}${st === true ? "&st=1" : ""}`);
  return { ctx, pg, estado, erros };
}

const T = {
  pt: { usar: "Usar este modelo", falta: /Falta/, copiar: /Copiar resumo/, editar: "Editar", st: "Envolve cálculo e destaque do ICMS-ST. Faça com seu contador.", desativar: "Desativar" },
  es: { usar: /modelo/i, falta: /Falta/, copiar: /Copiar/, editar: "Editar", st: /ICMS-ST/, desativar: "Desactivar" },
};

async function cenario({ largura, tema, idioma }) {
  const nome = `${largura}-${tema}-${idioma}`, t = T[idioma];
  const linhas = [`\n${nome}`];
  const ok = (c, m, x) => { feitos++; if (!c) falhas++; linhas.push(`  ${c ? "✓" : "✗"} ${m} ${c || x === undefined ? "" : JSON.stringify(x).slice(0, 500)}`); };
  const { ctx, pg, estado, erros } = await abrir({ largura, tema, idioma });
  const foto = (n) => pg.screenshot({ path: path.join(SAIDA, `${nome}-${n}.png`), fullPage: true });
  const semSobra = async (m) => { const s = await pg.evaluate(() => { const d = document.querySelector('[role="dialog"]') ?? document.documentElement; return d.scrollWidth - d.clientWidth; }); ok(s <= 1, `sem rolagem lateral: ${m}`, s); };
  const dlg = pg.getByTestId("dialog-perfil-fiscal");
  const modelos = pg.getByTestId("perfis-modelos-lista").locator("li");
  const meus = pg.getByTestId("perfis-meus-lista").locator("li");
  const usar = async (cfop, csosn) => { await modelos.filter({ hasText: `CFOP ${cfop} · CSOSN ${csosn}` }).getByRole("button", { name: t.usar }).click(); await dlg.waitFor(); };
  const escolher = async (id, comeco) => { await pg.locator(id).click(); await pg.getByRole("option", { name: new RegExp(`^${comeco}\\b`) }).click(); };
  const salvar = () => pg.getByTestId("perfil-salvar").click();
  const caixa = pg.locator("#perfil-confirmado");

  await modelos.first().waitFor({ timeout: 60000 });
  ok(await pg.getByTestId("perfis-vazio").isVisible() && await modelos.count() === 5, "vazio, com os 5 modelos");
  ok(await pg.getByTestId("modelo-aviso-st").count() === 1, "aviso de ICMS-ST só no 6403/202");
  await semSobra("lista"); await foto("1-lista");

  await usar("5102", "102");
  ok((await pg.locator("#perfil-origem").innerText()).search(/^\d/) < 0 && await pg.locator("#perfil-pis-cofins").inputValue() === "49", "modelo: origem vazia, PIS/COFINS 49");
  ok(await pg.locator("#perfil-aliquota").count() === 0, "102 não pede alíquota");
  await semSobra("diálogo"); await foto("2-dialogo");
  await caixa.click(); await salvar();
  ok(await pg.locator('[data-erro="origem"]').isVisible() && estado.escritas.length === 0, "confirmar sem origem: erro e nada gravado");
  await escolher("#perfil-origem", "0");
  ok(await caixa.getAttribute("aria-checked") === "false", "mexer num campo desmarca a confirmação");
  await salvar(); await dlg.waitFor({ state: "hidden" });
  ok(estado.escritas[0].corpo.confirmado_em === null && estado.escritas[0].corpo.user_id === DONO, "salvo pendente, para o próprio dono", estado.escritas[0]);
  ok(await meus.first().getAttribute("data-situacao") === "pendente" && t.falta.test(await meus.first().innerText()), "aparece pendente e diz o que falta");

  await usar("5102", "101");
  await escolher("#perfil-origem", "0");
  await caixa.click(); await salvar();
  ok(await pg.locator('[data-erro="aliquota_credito"]').isVisible(), "101 sem alíquota não confirma");
  await pg.locator("#perfil-aliquota").fill("1,25"); await caixa.click(); await foto("3-credito"); await salvar(); await dlg.waitFor({ state: "hidden" });
  const c101 = estado.escritas.at(-1).corpo;
  ok(c101.aliquota_credito_sn === 1.25 && !!c101.confirmado_em && c101.csosn_cst === "101", "101 confirmado com 1,25%", c101);
  const pronto = meus.filter({ hasText: "CSOSN 101" });
  await pg.waitForFunction(() => document.querySelector('[data-situacao="pronto"]'));
  ok(await pronto.getAttribute("data-situacao") === "pronto", "101 fica pronto");
  await pronto.getByRole("button", { name: t.copiar }).click();
  await pg.waitForFunction(() => window.__copiado);
  const resumo = await pg.evaluate(() => window.__copiado);
  ok(/CFOP: 5102/.test(resumo) && /1,25/.test(resumo) && !/@|loja\.teste|0000/.test(resumo), "resumo copiado, sem dado de pessoa", resumo);

  await pronto.getByRole("button", { name: t.editar }).click(); await dlg.waitFor();
  ok(await caixa.getAttribute("aria-checked") === "true", "abre confirmado");
  await pg.locator("#perfil-cfop").fill("6102");
  ok(await caixa.getAttribute("aria-checked") === "false", "editar desmarca");
  await salvar(); await dlg.waitFor({ state: "hidden" });
  ok(estado.escritas.at(-1).corpo.confirmado_em === null && estado.escritas.at(-1).filtros.includes(`user_id=eq.${DONO}`), "alterado volta a pendente");

  await usar("6403", "202");
  await pg.getByTestId("perfil-aviso-st").waitFor({ timeout: 5000 });
  ok(await pg.getByTestId("perfil-aviso-st").getByText(t.st).isVisible() && await pg.locator("#perfil-aliquota").count() === 0, "202: aviso de ST e sem alíquota de crédito");
  estado.falhar = true; await pg.locator("#perfil-nome").fill("Peça ST"); await salvar();
  await pg.getByTestId("perfil-erro-salvar").waitFor();
  ok(await pg.locator("#perfil-nome").inputValue() === "Peça ST", "erro ao salvar mantém o que foi digitado");
  estado.falhar = false; await salvar(); await dlg.waitFor({ state: "hidden" });

  await meus.filter({ hasText: "CSOSN 202" }).getByRole("button", { name: t.desativar }).click();
  await pg.waitForFunction(() => document.querySelector('[data-situacao="desativado"]'));
  ok(JSON.stringify(estado.escritas.at(-1).corpo) === '{"ativo":false}', "desativar só muda ativo");
  await semSobra("lista cheia"); await foto("4-meus");
  ok(!/perfisFiscais\.|nfse\.os/.test(await pg.locator("body").innerText()), "sem chave de tradução crua");
  ok(erros.length === 0, "sem erro de página", erros);
  await ctx.close();

  const st = await abrir({ largura, tema, idioma, st: true });
  await st.pg.getByTestId("dialog-icms-st").waitFor({ timeout: 60000 });
  ok(/ICMS (próprio|propio)/.test(await st.pg.getByTestId("st-valor-ajuda").innerText()), "ICMS-ST: ajuda do valor");
  await st.pg.getByTestId("st-salvar").click();
  ok(await st.pg.locator('[data-erro="base"]').isVisible() && await st.pg.locator('[data-erro="modalidade"]').isVisible(), "ICMS-ST: nada preenchido, tudo obrigatório");
  await st.pg.locator("#st-modalidade").click(); await st.pg.getByRole("option").nth(4).click();
  for (const [c, v] of [["base", "150"], ["aliquota", "18"], ["valor", "27,06"]]) await st.pg.locator(`#st-${c}`).fill(v);
  await st.pg.getByTestId("st-salvar").click();
  ok(await st.pg.locator('[data-erro="divergente"]').isVisible() && st.estado.rpcs.length === 0, "ICMS-ST: valor maior que base x alíquota não grava");
  await st.pg.screenshot({ path: path.join(SAIDA, `${nome}-5-st.png`) });
  await st.pg.locator("#st-valor").fill("20"); await st.pg.getByTestId("st-salvar").click();
  await st.pg.waitForTimeout(400);
  const r = st.estado.rpcs.find((x) => x.nome === "os_item_icms_st");
  ok(JSON.stringify(r?.corpo) === JSON.stringify({ p_ordem_id: "os-1", p_item_id: "avulso-1", p_dados: { modalidade: 4, base: 150, aliquota: 18, valor: 20 } }), "ICMS-ST: valor menor que base x alíquota grava como informado", r);
  ok(st.erros.length === 0, "ICMS-ST: sem erro de página", st.erros);
  await st.ctx.close();

  const f = await abrir({ largura, tema, idioma, st: "falha" });
  await f.pg.getByTestId("perfis-erro").waitFor({ timeout: 60000 });
  f.estado.falhar = false; await f.pg.getByTestId("perfis-erro").getByRole("button").click();
  await f.pg.getByTestId("perfis-modelos-lista").waitFor();
  ok(true, "erro ao carregar, com tentar de novo");
  await f.ctx.close();
  console.log(linhas.join("\n"));
}

const cenarios = [
  { largura: 360, tema: "claro", idioma: "pt" }, { largura: 360, tema: "escuro", idioma: "es" },
  { largura: 1280, tema: "escuro", idioma: "pt" }, { largura: 1280, tema: "claro", idioma: "es" },
];
const r = await Promise.allSettled(cenarios.map(cenario));
r.forEach((x, i) => { if (x.status === "rejected") { falhas++; console.log("FALHOU", JSON.stringify(cenarios[i]), x.reason.message.slice(0, 700)); } });
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`);
process.exit(falhas ? 1 : 0);
