// Comissão dos avulsos nas telas REAIS (dev/comissao-avulsos.html): PDV, Vendas,
// OS e Equipe. Supabase simulado aqui, em memória; rede externa bloqueada.
//   npx vite --port 8263 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-comissao-avulsos/tela.playwright.mjs <pasta-saida>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-comissao-avulsos");
mkdirSync(SAIDA, { recursive: true });

const DONO = "00000000-0000-4000-8000-0000000000aa";
const T = {
  pt: { campo: "Funcionário (comissão)", nenhum: "Nenhum funcionário", com: "Comissão: ", va: "Venda avulsa", sa: "Serviço avulso", registrar: "Registrar Venda", salvarVenda: "Salvar", salvar: "Salvar", titulo: "Vendas e serviços avulsos", inclui: /Inclui 3 avulsos/ },
  es: { campo: "Empleado (comisión)", nenhum: "Ningún empleado", com: "Comisión: ", va: "Venta rápida", sa: "Servicio rápido", registrar: null, salvarVenda: null, salvar: "Guardar", titulo: "Ventas y servicios rápidos", inclui: /Incluye 3 ventas o servicios rápidos/ },
};
let falhas = 0, feitos = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });
const agora = new Date().toISOString();
const func = (id, nome, p = {}) => ({ id, loja_user_id: DONO, funcionario_user_id: null, empresa_id: null, nome, email: `${id}@exemplo.test`, ativo: true, permissoes: {}, cargo: "Vendedor", comissao_tipo: "porcentagem", comissao_valor: 10, comissao_escopo: "tudo", comissoes_por_cargo: null, base_comissao: "criacao", comissao_calculo: "faturamento", created_at: agora, updated_at: agora, ...p });

function bancoInicial(semFuncionarios) {
  return {
    assinaturas: [{ id: "as-1", user_id: DONO, plano_tipo: "profissional_mensal", status: "active", data_inicio: agora, data_fim: null, data_proxima_cobranca: new Date(Date.now() + 20 * 864e5).toISOString(), created_at: agora, updated_at: agora }],
    loja_funcionarios: semFuncionarios ? [] : [func("f-ana", "Ana Paula"), func("f-bia", "Bia Souza", { cargo: "Técnico" }), func("f-ina", "Ina Antiga", { ativo: false })],
    vendas_avulsas: [
      { id: "va-1", user_id: DONO, descricao: "Capinha iPhone 15", valor: 80, forma_pagamento: "pix", observacao: null, created_at: agora, deleted_at: null, funcionario_id: semFuncionarios ? null : "f-ana" },
      { id: "va-2", user_id: DONO, descricao: "Cabo USB", valor: 30, forma_pagamento: "dinheiro", observacao: null, created_at: agora, deleted_at: null, funcionario_id: null },
      { id: "va-3", user_id: DONO, descricao: "Venda apagada", valor: 9000, forma_pagamento: "pix", observacao: null, created_at: agora, deleted_at: agora, funcionario_id: "f-ana" },
    ],
    servicos_avulsos: [
      { id: "sa-1", user_id: DONO, nome: "Limpeza de conector", custo: 5, preco: 120, lucro: 115, status: "finalizado", observacoes: null, created_at: agora, updated_at: agora, funcionario_id: semFuncionarios ? null : "f-ana" },
      { id: "sa-2", user_id: DONO, nome: "Troca de película", custo: 0, preco: 50, lucro: 50, status: "finalizado", observacoes: null, created_at: agora, updated_at: agora, funcionario_id: null },
      { id: "sa-3", user_id: DONO, nome: "Serviço estornado", custo: 0, preco: 7000, lucro: 0, status: "estornado", observacoes: null, created_at: agora, updated_at: agora, funcionario_id: "f-ana" },
      { id: "sa-4", user_id: DONO, nome: "Troca de bateria com nome bem comprido para testar a quebra de linha", custo: 0, preco: 100, lucro: 100, status: "entregue", observacoes: null, created_at: agora, updated_at: agora, funcionario_id: semFuncionarios ? null : "f-ana" },
    ],
  };
}

function filtrar(linhas, params) {
  const conds = [];
  for (const [col, expr] of params) {
    if (["select", "order", "limit", "offset", "or", "and", "columns", "on_conflict"].includes(col)) continue;
    const [op, ...r] = expr.split("."); const v = r.join(".");
    if (op === "eq") conds.push((l) => String(l[col]) === v);
    else if (op === "is") conds.push((l) => (v === "null" ? l[col] == null : String(l[col]) === v));
    else if (op === "in") { const vs = v.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, "")); conds.push((l) => vs.includes(String(l[col]))); }
    else if (op === "gte") conds.push((l) => new Date(l[col]) >= new Date(v));
    else if (op === "lte") conds.push((l) => new Date(l[col]) <= new Date(v));
  }
  return linhas.filter((l) => conds.every((c) => c(l)));
}

async function abrir({ tela, largura, tema, idioma, semFuncionarios }) {
  const user = { id: DONO, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: DONO, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const banco = bancoInicial(semFuncionarios), escritas = [];
  const celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 780 }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s)), sessao);
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "content-range": "0-0/0" };
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (metodo === "OPTIONS") return rota.fulfill({ status: 204, headers });
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: user, headers });
    if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ json: sessao, headers });
    if (url.pathname.endsWith("/rpc/get_loja_owner_id")) return rota.fulfill({ json: DONO, headers });
    if (url.pathname.includes("/rpc/")) return rota.fulfill({ json: null, headers });
    const tabela = url.pathname.split("/").pop(), objeto = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const corpo = metodo === "GET" || metodo === "HEAD" ? null : req.postDataJSON?.() ?? null;
    if (corpo) escritas.push({ metodo, tabela, corpo });
    let linhas;
    if (metodo === "POST" && ["vendas_avulsas", "servicos_avulsos", "contas"].includes(tabela)) {
      const nova = { id: `n-${escritas.length}`, created_at: new Date().toISOString(), deleted_at: null, funcionario_id: null, ...(Array.isArray(corpo) ? corpo[0] : corpo) };
      (banco[tabela] ??= []).unshift(nova); linhas = [nova];
    } else if (metodo === "PATCH" && banco[tabela]) {
      linhas = filtrar(banco[tabela], url.searchParams); linhas.forEach((l) => Object.assign(l, corpo));
    } else if (metodo !== "GET" && metodo !== "HEAD") return rota.fulfill({ status: 403, json: { message: "bloqueada" }, headers });
    else linhas = filtrar(banco[tabela] ?? [], url.searchParams);
    if (objeto) return linhas.length ? rota.fulfill({ json: linhas[0], headers }) : rota.fulfill({ status: 406, json: { code: "PGRST116", details: "The result contains 0 rows", message: "0 linhas" }, headers });
    return rota.fulfill({ status: metodo === "POST" ? 201 : 200, json: linhas, headers });
  });
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(12000);
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`http://127.0.0.1:8263/dev/comissao-avulsos.html?tela=${tela}&tema=${tema}&idioma=${idioma}`);
  return { ctx, pg, banco, escritas, erros };
}

const semVazar = (pg, sel) => pg.locator(sel).first().evaluate((d) => d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= innerWidth + 1);
const LAPIS = "svg.lucide-pencil, svg.lucide-square-pen, svg.lucide-pen";
/** Lápis da linha; se não estiver à vista, o do menu "⋯". */
async function clicarEditar(pg, linha) {
  await linha.scrollIntoViewIfNeeded();
  const lapis = linha.locator("button").filter({ has: pg.locator(LAPIS) });
  if (await lapis.count()) return lapis.first().click();
  await linha.locator("button[aria-haspopup=menu]").last().click();
  await pg.getByRole("menuitem").filter({ has: pg.locator(LAPIS) }).click();
}
async function escolher(pg, dialogo, rotulo, nome) {
  await dialogo.getByRole("combobox", { name: rotulo }).click();
  const nomes = await pg.getByRole("option").allInnerTexts();
  await pg.getByRole("option", { name: nome }).click();
  return nomes;
}

const TELAS = {
  async pdv({ pg, ok, t, idioma, escritas, foto }) {
    await pg.getByRole("button", { name: "abrir venda avulsa" }).click();
    const d = pg.getByRole("dialog");
    await d.getByText(`${t.com}Ana Paula`).waitFor();
    ok((await d.getByText(t.com).count()) === 1, "lista do dia abre carregada e mostra o funcionário só onde há");
    const campos = d.locator("input");
    await campos.nth(0).fill("Fone"); await campos.nth(1).fill("45,50");
    await d.getByRole("combobox").first().click(); await pg.getByRole("option").nth(1).click();
    const nomes = await escolher(pg, d, t.campo, /Bia Souza/);
    ok(nomes.length === 3 && nomes[0] === t.nenhum && !nomes.join().includes("Ina"), "lista: nenhum + 2 ativos (inativo fora)", nomes);
    ok(await semVazar(pg, "[role=dialog]"), "nada passa da largura");
    await foto();
    await d.locator("button.btn-primary-gradient").last().click();
    await d.getByText("Fone").waitFor();
    const c = escritas.find((e) => e.tabela === "vendas_avulsas").corpo;
    ok(c.funcionario_id === "f-bia" && c.valor === 45.5, "grava funcionario_id e valor", c);
    ok((await d.getByText(`${t.com}Bia Souza`).count()) === 1, "a venda nova aparece com a Bia");
    if (idioma === "pt") ok(await d.getByText("Funcionário (comissão)", { exact: true }).isVisible(), "rótulo do campo");
  },
  async vendas({ pg, ok, t, escritas, banco, foto, largura }) {
    const item = largura < 600 ? pg.locator("article").filter({ hasText: "Cabo USB" }) : pg.locator("tr").filter({ hasText: "Cabo USB" });
    await item.first().waitFor();
    await pg.getByText(`${t.com}Ana Paula`).first().waitFor();
    ok((await pg.getByText(t.com).count()) === 1, "lista de Vendas mostra o funcionário da avulsa");
    await foto("-lista");
    await clicarEditar(pg, item.first());
    const d = pg.getByRole("dialog");
    await escolher(pg, d, t.campo, /Ana Paula/);
    ok(await semVazar(pg, "[role=dialog]"), "nada passa da largura");
    await foto();
    await d.locator("button.btn-primary-gradient").last().click();
    await d.waitFor({ state: "hidden" });
    const e = escritas.find((x) => x.metodo === "PATCH" && x.tabela === "vendas_avulsas").corpo;
    ok(e.funcionario_id === "f-ana" && !("valor" in e), "editar grava só o funcionário novo", e);
    ok(banco.vendas_avulsas.find((v) => v.id === "va-2").funcionario_id === "f-ana" && (await pg.getByText(`${t.com}Ana Paula`).count()) === 2, "lista atualiza sem recarregar");
  },
  async os({ pg, ok, t, escritas, foto, largura }) {
    const linha = (largura < 600 ? pg.locator("div").filter({ has: pg.locator(LAPIS) }) : pg.locator("tr")).filter({ hasText: "Troca de película" }).last();
    await pg.getByText("Troca de película").first().waitFor();
    ok((await pg.getByText(`${t.com}Ana Paula`).count()) === 3, "lista de OS mostra o funcionário nos avulsos", await pg.getByText(t.com).count());
    await foto("-lista");
    await clicarEditar(pg, linha);
    const d = pg.getByRole("dialog");
    await d.getByText("Troca de película").waitFor();
    await escolher(pg, d, t.campo, /Bia Souza/);
    ok(await semVazar(pg, "[role=dialog]"), "nada passa da largura");
    await foto("-editar");
    await d.getByRole("button", { name: t.salvar }).click();
    await d.waitFor({ state: "hidden" });
    const e = escritas.find((x) => x.metodo === "PATCH" && x.tabela === "servicos_avulsos").corpo;
    ok(JSON.stringify(e) === '{"funcionario_id":"f-bia"}', "editar serviço avulso grava só o funcionário", e);
    await pg.getByText(`${t.com}Bia Souza`).first().waitFor();
    await pg.getByRole("button", { name: /Avulso/ }).filter({ visible: true }).first().click();
    await d.locator("#nome-avulso").fill("Solda"); await d.locator("#preco-avulso").fill("60");
    await escolher(pg, d, t.campo, /Ana Paula/);
    await foto("-novo");
    await d.locator("button.btn-primary-gradient").last().click();
    await d.waitFor({ state: "hidden" });
    const c = escritas.find((x) => x.metodo === "POST" && x.tabela === "servicos_avulsos").corpo;
    ok(c.funcionario_id === "f-ana" && c.preco === 60, "lançar serviço avulso grava funcionario_id", c);
    ok(!("funcionario_id" in escritas.find((x) => x.tabela === "contas").corpo), "a conta do financeiro continua igual");
  },
  async equipe({ pg, ok, t, foto, largura }) {
    // Ana, 10% sobre tudo: venda 80 → 8; serviços 120 + 100 → 22. Apagada e estornado fora.
    const linha = pg.locator("tr").filter({ hasText: "Ana Paula" }).first();
    await linha.waitFor();
    const txt = (await linha.innerText()).replace(/\u00a0/g, " ");
    ok(txt.includes("30,00") && txt.includes(`${t.va}: R$ 8,00`) && txt.includes(`${t.sa}: R$ 22,00`), "Equipe: R$ 30,00 com as duas origens", txt);
    await foto("-tabela");
    await linha.locator("button").last().click();
    const d = pg.getByRole("dialog");
    await d.locator("[data-lista-avulsos]").waitFor();
    const lista = (await d.locator("[data-lista-avulsos]").innerText()).replace(/\u00a0/g, " ");
    ok(lista.includes(`${t.titulo} (3)`) && lista.includes("Capinha iPhone 15") && !/apagada|estornado/i.test(lista), "Perfil lista os 3 avulsos com origem", lista);
    ok((await d.innerText()).match(t.inclui) !== null, "resumo diz quantos avulsos entraram");
    ok(await semVazar(pg, "[role=dialog]") && await semVazar(pg, "[data-lista-avulsos]"), "nada passa da largura");
    await foto("-perfil");
    if (largura > 600) {
      await d.getByPlaceholder("Buscar por número da OS...").fill("12");
      await d.locator("[data-lista-avulsos]").waitFor({ state: "detached" });
      ok(true, "busca por número de OS esconde os avulsos");
    }
  },
};

async function cenario(c) {
  const nome = `${c.tela}-${c.largura}-${c.tema}-${c.idioma}${c.semFuncionarios ? "-sem-func" : ""}`;
  const linhas = [`\n${nome}`];
  const ok = (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m} ${v || x === undefined ? "" : JSON.stringify(x).slice(0, 500)}`); };
  const a = await abrir(c);
  const foto = (s = "") => a.pg.screenshot({ path: path.join(SAIDA, `${nome}${s}.png`) });
  try {
    if (c.semFuncionarios) {
      await a.pg.getByRole("button", { name: "abrir venda avulsa" }).click();
      await a.pg.getByRole("dialog").getByText("Cabo USB").waitFor();
      ok((await a.pg.getByText(T.pt.campo).count()) === 0, "loja sem funcionário não vê o campo");
    } else await TELAS[c.tela]({ ...a, ...c, ok, t: T[c.idioma], foto });
    ok(!a.erros.length, "sem erro na página", a.erros);
  } catch (e) {
    ok(false, "interrompido", String(e.message).split("\n").slice(0, 6).join(" | ")); await foto("-falha").catch(() => {});
  }
  await a.ctx.close();
  console.log(linhas.join("\n"));
}

const base = [{ largura: 1280, tema: "claro", idioma: "pt" }, { largura: 360, tema: "escuro", idioma: "pt" }, { largura: 360, tema: "claro", idioma: "es" }];
const fila = Object.keys(TELAS).flatMap((tela) => base.map((b) => ({ tela, ...b })));
fila.push({ tela: "pdv", largura: 360, tema: "claro", idioma: "pt", semFuncionarios: true });
// 4 por vez: rápido sem sobrecarregar a máquina.
await Promise.all(Array.from({ length: 4 }, async () => { while (fila.length) await cenario(fila.shift()); }));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} verificações passaram`);
process.exit(falhas ? 1 : 0);
