// Telas REAIS do caixa (abertura, status, fechamento, historico) com o Supabase
// SIMULADO e a rede bloqueada, comparando main x branch. Dados ficticios.
//   PLAYWRIGHT_PATH=... URL_MAIN=http://127.0.0.1:8111 URL_BRANCH=http://127.0.0.1:8112 SAIDA=<pasta> \
//     node scripts/testes-caixa-abertura/telas.playwright.mjs
//   PARTE=telas | troca roda so uma das partes (sem PARTE, as duas).
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const { URL_MAIN, URL_BRANCH, SAIDA = "telas-caixa-abertura" } = process.env;
mkdirSync(SAIDA, { recursive: true });

const AGORA = "2026-12-29T20:00:00.000Z";
const ABERTURA = "2026-12-29T11:00:00.000Z";
const UID = "00000000-0000-4000-8000-0000000000aa";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.parse(AGORA) / 1000) + 86400;
const usuario = { id: UID, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated" };
const SESSAO = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, role: "authenticated", exp })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user: usuario };

const caixa = (extra = {}) => ({
  id: "caixa-1", user_id: UID, proprietario_id: UID, empresa_id: null, data_abertura: ABERTURA, data_fechamento: null,
  saldo_inicial: 262.85, saldo_final: null, total_vendas: 0, total_dinheiro: 0, total_pix: 0, total_cartao: 0, total_a_receber: 0,
  total_servicos: 0, total_devolucoes_troca: 0, observacoes: null, status: "aberto", created_at: ABERTURA, ...extra,
});
const DETALHE = { pix: 100, notas: 150.5, moedas: 12.35 };
const venda = { id: "v1", user_id: UID, empresa_id: null, data: "2026-12-29T15:00:00.000Z", cancelada: null, funcionario_id: null, observacoes: "Item", forma_pagamento: "dinheiro", total: 80, segunda_forma_pagamento: null, valor_segunda_forma: null, valor_troca: null, valor_desconto_manual: 0, valor_desconto_cupom: 0 };

let ok = 0; const falhas = [];
const confere = (nome, obtido, esperado = true) => {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) { ok++; console.log(`ok    ${nome}`); }
  else { falhas.push(nome); console.log(`FALHA ${nome}: ${JSON.stringify(obtido)} != ${JSON.stringify(esperado)}`); }
};

const nav = await chromium.launch({ channel: process.env.CANAL_NAVEGADOR }); // "chrome" usa o Chrome instalado
async function abrir(base, tela, { lang = "pt-BR", linhas = [], coluna = "existe", largura = 1280, modo, celular = false } = {}) {
  const posts = [], patches = [], erros = [];
  const ctx = await nav.newContext({ viewport: { width: largura, height: 740 }, timezoneId: "America/Sao_Paulo", locale: lang, serviceWorkers: "block", isMobile: celular, hasTouch: celular });
  await ctx.addInitScript(({ s, m }) => {
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s));
    if (m) localStorage.setItem("mecapp:caixa-abertura-modo", m);
  }, { s: SESSAO, m: modo });
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url());
    if (url.hostname === "127.0.0.1" || url.protocol === "data:") return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: usuario });
    if (url.pathname.startsWith("/auth/v1/")) return rota.fulfill({ json: SESSAO });
    if (url.pathname.endsWith("/rpc/agora_servidor")) return rota.fulfill({ json: AGORA });
    const tabela = url.pathname.split("/").pop();
    if (tabela === "caixas" && req.method() === "POST") {
      const corpo = req.postDataJSON();
      posts.push(corpo);
      if (coluna === "ausente" && "saldo_inicial_detalhe" in corpo) {
        return rota.fulfill({ status: 400, json: { code: "PGRST204", message: "Could not find the 'saldo_inicial_detalhe' column of 'caixas' in the schema cache", details: null, hint: null } });
      }
      return rota.fulfill({ status: 201, json: caixa(corpo) });
    }
    if (tabela === "caixas" && req.method() === "PATCH") { patches.push(req.postDataJSON()); return rota.fulfill({ json: [{ id: "caixa-1" }] }); }
    const base = tabela === "caixas" ? linhas : tabela === "vendas" ? [venda] : [];
    const achadas = tabela === "caixas" ? base.filter((l) => ["status", "id"].every((c) => { const q = url.searchParams.get(c); return !q || q === `eq.${l[c]}`; })) : base;
    if ((req.headers().accept ?? "").includes("vnd.pgrst.object")) return achadas.length ? rota.fulfill({ json: achadas[0] }) : rota.fulfill({ status: 406, json: { code: "PGRST116", message: "0 rows", details: "0 rows" } });
    return rota.fulfill({ json: achadas });
  });
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => erros.push(e.message));
  await pg.clock.setFixedTime(new Date(AGORA));
  await pg.goto(`${base}/dev/caixa-abertura.html?tela=${tela}&lang=${lang}`);
  const dlg = pg.locator('[role="dialog"]');
  await dlg.waitFor({ timeout: 30000 });
  if (tela === "fechamento") await pg.waitForFunction(() => document.title.startsWith("gaveta") && document.querySelector("#saldo-contado") && !document.querySelector("#saldo-contado").disabled);
  if (tela === "historico") await dlg.locator(".border.rounded-lg").first().waitFor();
  await pg.waitForTimeout(250);
  // Ids do Radix (:r1:) dependem da ordem dos hooks; o resto do HTML tem de ser igual.
  const html = async () => (await dlg.evaluate((e) => e.outerHTML)).replace(/radix-:r\w+:/g, "radix-ID");
  const estoura = () => pg.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    return d.scrollWidth > d.clientWidth || document.documentElement.scrollWidth > innerWidth
      || [...d.querySelectorAll("*")].some((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && (r.right > innerWidth + 0.5 || r.left < -0.5); });
  });
  return { ctx, pg, dlg, html, estoura, posts, patches, erros };
}
const abrirBotao = (t) => t.dlg.locator("button.w-full").last().click();
const esperarAberto = (t) => t.pg.waitForFunction(() => document.title.startsWith("aberto"), null, { timeout: 8000 });

const BASE_LINHA = { user_id: UID, saldo_inicial: 0, observacoes: null, status: "aberto", empresa_id: null, proprietario_id: UID };
const casos = [];

casos.push(async () => {
  const corpos = [];
  for (const base of [URL_MAIN, URL_BRANCH]) {
    const t = await abrir(base, "abertura", { modo: "total" });
    await t.pg.fill("#saldo-inicial", "262,85");
    await t.pg.fill("#obs-abertura", "turno da manha");
    await abrirBotao(t); await esperarAberto(t);
    corpos.push(t.posts); await t.ctx.close();
  }
  confere("so o total: mesmo payload da main", corpos[1], corpos[0]);
  confere("so o total: payload esperado, 1 gravacao", corpos[1], [{ ...BASE_LINHA, saldo_inicial: 262.85, observacoes: "turno da manha" }]);
});
casos.push(async () => {
  const t = await abrir(URL_BRANCH, "abertura");
  await t.pg.locator("#abertura-pix").pressSequentially("100");
  await t.pg.locator("#abertura-notas").pressSequentially("150,50");
  await t.pg.locator("#abertura-moedas").pressSequentially("12,35");
  confere("total somado na hora", (await t.pg.locator("[data-total-abertura]").innerText()).replace(/\s/g, " "), "R$ 262,85");
  await t.pg.screenshot({ path: `${SAIDA}/abertura-separada.png` });
  await abrirBotao(t); await esperarAberto(t);
  confere("separado: saldo_inicial = total e detalhe gravado", t.posts, [{ ...BASE_LINHA, saldo_inicial: 262.85, saldo_inicial_detalhe: DETALHE }]);
  confere("separado: sem erro de pagina", t.erros, []);
  await t.ctx.close();
});
casos.push(async () => {
  const t = await abrir(URL_BRANCH, "abertura", { coluna: "ausente" });
  await t.pg.fill("#abertura-pix", "100"); await t.pg.fill("#abertura-notas", "50");
  await abrirBotao(t); await esperarAberto(t);
  confere("coluna ausente: 2a tentativa grava so o total", t.posts.at(-1), { ...BASE_LINHA, saldo_inicial: 150 });
  confere("coluna ausente: exatamente 2 tentativas, 1 recusada", t.posts.length, 2);
  confere("coluna ausente: aviso de sucesso, sem erro", [await t.pg.getByText("Caixa aberto com sucesso!").first().isVisible(), await t.pg.getByText("Erro ao abrir caixa").count()], [true, 0]);
  await t.ctx.close();
});
casos.push(async () => {
  const t = await abrir(URL_BRANCH, "abertura");
  await abrirBotao(t); await esperarAberto(t);
  confere("tudo vazio: payload igual ao de hoje com 0", t.posts, [BASE_LINHA]);
  await t.ctx.close();
});
casos.push(async () => {
  const t = await abrir(URL_BRANCH, "abertura");
  const levados = [];
  for (let i = 0; i < 10; i++) {
    await t.pg.fill("#abertura-notas", "80"); await t.pg.fill("#abertura-moedas", "5");
    await t.pg.getByText("Informar só o total").click();
    levados.push(await t.pg.inputValue("#saldo-inicial"));
    if (i < 9) await t.pg.getByText("Separar em Pix, notas e moedas").click();
  }
  confere("trocar para o total leva a soma (10 vezes)", levados, Array(10).fill("85"));
  await t.pg.reload(); await t.dlg.waitFor();
  confere("a escolha 'so o total' fica lembrada", await t.pg.locator("#saldo-inicial").count(), 1);
  await t.pg.getByText("Separar em Pix, notas e moedas").click();
  confere("volta para os 3 campos", await t.pg.locator("#abertura-pix").count(), 1);
  await t.ctx.close();
});

const fechado = { status: "fechado", data_fechamento: AGORA, saldo_final: 342.85, total_vendas: 80, total_dinheiro: 80 };
for (const lang of ["pt-BR", "es"]) for (const largura of [1280, 375]) for (const [tela, extra] of [["status", {}], ["status", fechado], ["fechamento", {}], ["historico", {}]]) {
  const rotulo = `${tela}${extra.status ? "-fechado" : ""} ${lang} ${largura}`;
  casos.push(async () => {
    const [m, b, semColuna, s] = await Promise.all([
      abrir(URL_MAIN, tela, { lang, largura, linhas: [caixa(extra)] }),
      abrir(URL_BRANCH, tela, { lang, largura, linhas: [caixa({ ...extra, saldo_inicial_detalhe: null })] }),
      abrir(URL_BRANCH, tela, { lang, largura, linhas: [caixa(extra)] }),
      abrir(URL_BRANCH, tela, { lang, largura, linhas: [caixa({ ...extra, saldo_inicial_detalhe: DETALHE })] }),
    ]);
    const hm = await m.html();
    confere(`${rotulo}: detalhe NULL = main`, (await b.html()) === hm);
    confere(`${rotulo}: coluna ausente = main`, (await semColuna.html()) === hm);
    confere(`${rotulo}: com detalhe ${extra.status ? "nao muda (nao mostra saldo inicial)" : "mostra a separacao"}`, await s.pg.locator("[data-detalhe-inicial]").count(), extra.status ? 0 : 1);
    if (largura === 375) confere(`${rotulo}: nao estoura`, await s.estoura(), false);
    if (largura === 375 || tela === "fechamento") await s.pg.screenshot({ path: `${SAIDA}/${rotulo.replaceAll(" ", "-")}.png`, fullPage: true });
    if (tela === "fechamento") {
      confere(`${rotulo}: aviso do Pix so com detalhe`, [await b.pg.locator("[data-aviso-pix-abertura]").count(), await s.pg.locator("[data-aviso-pix-abertura]").count()], [0, 1]);
      const numeros = [];
      for (const t of [m, b, s]) {
        const sugerido = await t.pg.inputValue("#saldo-contado"), gaveta = await t.pg.title();
        await t.dlg.locator("button.flex-1").last().click();
        for (let i = 0; i < 50 && !t.patches.length; i++) await t.pg.waitForTimeout(100);
        numeros.push({ sugerido, gaveta, patch: t.patches[0] });
      }
      confere(`${rotulo}: esperado, gaveta e gravacao iguais a main (NULL)`, numeros[1], numeros[0]);
      confere(`${rotulo}: valores da main`, [numeros[0].sugerido.replace(",", "."), numeros[0].gaveta, numeros[0].patch?.saldo_final], ["342.85", "gaveta 342.85", 342.85]);
      confere(`${rotulo}: com Pix separado, sem os R$ 100 de Pix`, [numeros[2].sugerido.replace(",", "."), numeros[2].gaveta], ["242.85", "gaveta 242.85"]);
      confere(`${rotulo}: com Pix separado, so o saldo_final gravado muda`, numeros[2].patch, { ...numeros[0].patch, saldo_final: 242.85 });
    }
    for (const t of [m, b, semColuna, s]) await t.ctx.close();
  });
}
casos.push(async () => {
  const t = await abrir(URL_BRANCH, "abertura");
  await t.pg.fill("#abertura-pix", "10"); await t.pg.fill("#abertura-moedas", "5");
  await t.pg.getByText("Informar só o total").click();
  await t.pg.fill("#saldo-inicial", "200,50");
  await t.pg.getByText("Separar em Pix, notas e moedas").click();
  confere("total alterado: ao separar, vai inteiro para Notas", await Promise.all(["pix", "notas", "moedas"].map((c) => t.pg.inputValue(`#abertura-${c}`))), ["", "200.5", ""]);
  await abrirBotao(t); await esperarAberto(t);
  confere("total alterado e separado: grava o mesmo total", t.posts, [{ ...BASE_LINHA, saldo_inicial: 200.5, saldo_inicial_detalhe: { pix: 0, notas: 200.5, moedas: 0 } }]);
  await t.ctx.close();
});
for (const lang of ["pt-BR", "es"]) for (const modo of ["separado", "total"]) casos.push(async () => {
  const t = await abrir(URL_BRANCH, "abertura", { lang, largura: 375, modo });
  if (modo === "separado") for (const c of ["pix", "notas", "moedas"]) await t.pg.fill(`#abertura-${c}`, "99999,99");
  confere(`abertura ${modo} ${lang} 375: nao estoura`, await t.estoura(), false);
  await t.pg.screenshot({ path: `${SAIDA}/abertura-${modo}-${lang}-375.png` });
  await t.ctx.close();
});

// Aquecimento: na 1a visita o Vite otimiza dependencias e recarrega a pagina, apagando o que o teste digitou.
for (const base of [URL_MAIN, URL_BRANCH].filter(Boolean)) {
  const t = await abrir(base, "abertura");
  let cargas = 0;
  t.pg.on("load", () => { cargas++; });
  await t.pg.waitForTimeout(4000);
  console.log(`aquecimento ${base}: ${cargas} recarga(s) do Vite`);
  await t.ctx.close();
}

// Troca de modo repetida: 2 telas de computador e 2 de celular (375px, toque).
const CICLOS = Number(process.env.CICLOS ?? 150);
const troca = [false, true, false, true].map((celular, n) => async () => {
  const rotulo = `troca ${celular ? "celular 375" : "computador"} #${n + 1}`;
  const t = await abrir(URL_BRANCH, "abertura", { celular, largura: celular ? 375 : 1280 });
  const acionar = (texto) => { const b = t.pg.getByText(texto); return celular ? b.tap() : b.click(); };
  let trocas = 0; const erradas = { levar: [], voltar: [] };
  for (let i = 0; i < CICLOS; i++) {
    const v = [i * 7 + n, i * 13 + 5, i * 3 + 1].map((c) => (c / 100).toFixed(2));
    const soma = String([7 * i + n, 13 * i + 5, 3 * i + 1].reduce((a, c) => a + c, 0) / 100);
    for (const [k, c] of ["pix", "notas", "moedas"].entries()) {
      await t.pg.focus(`#abertura-${c}`);
      await t.pg.keyboard.press("ControlOrMeta+A");
      await t.pg.keyboard.type(v[k].replace(".", ",")); // tecla a tecla, sem pausa
    }
    await acionar("Informar só o total");
    const levado = await t.pg.inputValue("#saldo-inicial");
    if (levado !== soma) erradas.levar.push([i, levado, soma]);
    await acionar("Separar em Pix, notas e moedas");
    const voltou = await t.pg.evaluate(() => ["pix", "notas", "moedas"].map((c) => document.querySelector(`#abertura-${c}`).value));
    if (voltou.join() !== v.join()) erradas.voltar.push([i, voltou, v]);
    trocas += 2;
  }
  confere(`${rotulo}: ${trocas} trocas com digitacao rapida, divergencias`, [erradas.levar.slice(0, 3), erradas.voltar.slice(0, 3)], [[], []]);

  // No mesmo instante: digita, troca e le o campo sem esperar nada entre os eventos.
  const imediato = await t.pg.evaluate(async (voltas) => {
    const por = (id) => document.querySelector(id);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const escrever = (id, valor) => { setter.call(por(id), valor); por(id).dispatchEvent(new Event("input", { bubbles: true })); };
    const botao = () => [...document.querySelectorAll('[role="dialog"] button')].find((b) => /Informar só|Separar em/.test(b.textContent));
    const r = { trocas: 0, levar: 0, voltar: 0 };
    for (let i = 1; i <= voltas; i++) {
      escrever("#abertura-pix", String(i)); escrever("#abertura-notas", String(i * 2)); escrever("#abertura-moedas", "0,5");
      botao().click(); await null;
      if (por("#saldo-inicial")?.value !== String(i * 3 + 0.5)) r.levar++;
      botao().click(); await null;
      if (por("#abertura-pix")?.value !== String(i) || por("#abertura-notas")?.value !== String(i * 2) || por("#abertura-moedas")?.value !== "0.5") r.voltar++;
      r.trocas += 2;
    }
    return r;
  }, 500);
  confere(`${rotulo}: ${imediato.trocas} trocas no mesmo instante, divergencias`, [imediato.levar, imediato.voltar], [0, 0]);
  await t.ctx.close();
});

// Pagina nova a cada vez: a falha vista uma vez foi na 1a troca de uma pagina recem-aberta.
let paginas = 0, paginasErradas = 0;
const NOVAS = Number(process.env.NOVAS ?? 100);
const primeiraTroca = async () => {
  while (paginas < NOVAS) {
    const n = ++paginas, celular = n % 2 === 0;
    const t = await abrir(URL_BRANCH, "abertura", { celular, largura: celular ? 375 : 1280 });
    await t.pg.fill("#abertura-notas", "80"); await t.pg.fill("#abertura-moedas", "5");
    await t.pg.getByText("Informar só o total").click();
    const v = await t.pg.inputValue("#saldo-inicial");
    if (v !== "85") { paginasErradas++; console.log(`      pagina ${n}: ${v}`); }
    await t.ctx.close();
  }
};

// 3 casos por vez; cada um tem os proprios contextos do navegador.
const { PARTE } = process.env;
if (PARTE !== "telas") {
  const erro = (e) => { falhas.push("excecao"); console.log("FALHA excecao", String(e.message).split("\n").slice(0, 3).join(" | ")); };
  await Promise.all(troca.map((c) => c().catch(erro)));
  await Promise.all([1, 2, 3, 4].map(() => primeiraTroca().catch(erro)));
  confere(`1a troca em ${paginas} paginas recem-abertas, divergencias`, paginasErradas, 0);
}
const fila = PARTE === "troca" ? [] : [...casos];
await Promise.all([1, 2, 3].map(async () => { while (fila.length) { const c = fila.shift(); try { await c(); } catch (e) { falhas.push("excecao"); console.log("FALHA excecao", String(e.message).split("\n").slice(0, 3).join(" | ")); } } }));
await nav.close();
console.log(`${ok} ok, ${falhas.length} falha(s)`);
process.exit(falhas.length ? 1 : 0);
