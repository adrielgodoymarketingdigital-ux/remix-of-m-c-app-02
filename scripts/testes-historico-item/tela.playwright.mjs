// Histórico de vendas do item + seção do Dashboard: telas REAIS (dev/historico-vendas.html),
// Supabase simulado aqui (filtros do PostgREST aplicados de verdade; escrita = falha), rede externa bloqueada.
//
//   npx vite --port 8260 --strictPort --host 127.0.0.1           (nesta árvore)
//   npx vite --port 8261 --strictPort --host 127.0.0.1           (cópia da origin/main com dev/ e src/dev/historicoVendas; opcional)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-historico-item/tela.playwright.mjs <pasta-saida>
//
// ROTEIROS=dashboard,permissoes roda só esses (nomes no fim do arquivo); em partes, dá para rodar ao mesmo tempo.
// Com a 8261 no ar, compara todo o texto do Dashboard (sem a seção nova) entre main e branch.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-historico");
mkdirSync(SAIDA, { recursive: true });

const AGORA = "2026-12-16T17:00:00Z"; // quarta, 14h em Brasília
const DONO = "00000000-0000-4000-8000-0000000000aa";
const FUNC = "00000000-0000-4000-8000-0000000000bb";
const FILIAL = "00000000-0000-4000-8000-0000000000f1";
const PROD = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CLI = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PECA = "30000000-0000-4000-8000-000000000001";
const VENDEDOR = "40000000-0000-4000-8000-000000000001";

// ---------- dados ----------
const produtos = ["Capinha Silicone", "Película 3D", "Cabo USB-C", "Fone Bluetooth", "Carregador 20W", "Suporte Veicular", "Produto sem venda"].map((nome, i) => ({
  id: PROD(i + 1), nome, user_id: DONO, sku: `SKU${i + 1}`, quantidade: 10, custo: 10, preco: 25, lucro: 15, fotos: [], empresa_id: null, deleted_at: null, created_at: "2026-01-10T12:00:00Z", exibir_no_catalogo: true,
}));
const pecas = [{ id: PECA, nome: "Tela Moto G", user_id: DONO, quantidade: 3, custo: 50, preco: 120, fotos: [], empresa_id: null, deleted_at: null, created_at: "2026-01-10T12:00:00Z" }];
const clientes = Array.from({ length: 60 }, (_, i) => ({ id: CLI(i + 1), nome: `Cliente ${i + 1}`, user_id: DONO, deleted_at: null, created_at: "2026-01-01T00:00:00Z" }));
let seq = 0;
const v = (p) => ({
  id: `50000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, user_id: DONO, tipo: "produto", produto_id: null, peca_id: null, dispositivo_id: null, cliente_id: null, funcionario_id: null,
  quantidade: 1, total: 25, custo_unitario: 10, valor_desconto_manual: 0, valor_desconto_cupom: 0, parcela_numero: null, total_parcelas: null, grupo_venda: `g${seq}`, forma_pagamento: "pix",
  segunda_forma_pagamento: null, valor_segunda_forma: null, recebido: true, data_recebimento: null, cancelada: false, deleted_at: null, empresa_id: null, observacoes: "Item", valor_troca: null, ...p,
});
const vendas = [
  // Produto 1: 120 vendas simples em novembro (60 clientes) + casos de dezembro.
  ...Array.from({ length: 120 }, (_, i) => v({ produto_id: PROD(1), cliente_id: CLI((i % 60) + 1), data: new Date(Date.UTC(2026, 10, 1, 12, i * 7)).toISOString() })),
  // 3x a receber, sábado 12/12 22h em Brasília (já é domingo em UTC): R$ 300, 2 un.
  ...[1, 2, 3].map((n) => v({ produto_id: PROD(1), cliente_id: CLI(1), funcionario_id: VENDEDOR, quantidade: 2, total: 100, custo_unitario: 20 / 3, parcela_numero: n, total_parcelas: 3, grupo_venda: "g3x", forma_pagamento: "a_receber", recebido: false, data: "2026-12-13T01:00:00Z" })),
  // Pagamento duplo, hoje: R$ 80.
  v({ produto_id: PROD(1), total: 80, grupo_venda: "gd", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 30, data: "2026-12-16T13:00:00Z" }),
  v({ produto_id: PROD(1), total: 30, custo_unitario: 0, grupo_venda: "gd", forma_pagamento: "dinheiro", observacoes: "pagamento_duplo_secundario", data: "2026-12-16T13:00:00Z" }),
  v({ produto_id: PROD(1), total: 999, cancelada: true, data: "2026-12-15T13:00:00Z" }),
  v({ produto_id: PROD(1), total: 888, deleted_at: "2026-12-15T14:00:00Z", data: "2026-12-15T13:00:00Z" }),
  v({ produto_id: PROD(1), total: 777, empresa_id: FILIAL, data: "2026-12-15T13:00:00Z" }),
  v({ produto_id: PROD(1), total: 40, grupo_venda: null, cliente_id: CLI(2), observacoes: "Peça/Produto utilizado na OS 000123", data: "2026-12-14T13:00:00Z" }),
  // Demais itens.
  v({ produto_id: PROD(2), quantidade: 9, total: 90, custo_unitario: null, data: "2026-12-14T13:00:00Z" }),
  v({ produto_id: PROD(3), quantidade: 4, total: 60, data: "2026-12-10T13:00:00Z" }),
  v({ produto_id: PROD(4), quantidade: 3, total: 150, data: "2026-12-11T13:00:00Z" }),
  v({ produto_id: PROD(5), quantidade: 1, total: 70, data: "2026-12-11T13:00:00Z" }),
  v({ produto_id: PROD(6), quantidade: 1, total: 35, data: "2026-12-11T13:00:00Z" }),
  v({ peca_id: PECA, quantidade: 1, total: 120, custo_unitario: 50, data: "2026-12-09T13:00:00Z" }),
  // Outubro, só para "Últimos 90 dias": 40 itens (mais que uma página da lista) e um aparelho.
  ...Array.from({ length: 40 }, (_, i) => v({ produto_id: PROD(100 + i), total: 10, data: "2026-10-05T13:00:00Z", produtos: { nome: `Item extra ${i + 1}` } })),
  v({ tipo: "dispositivo", dispositivo_id: "70000000-0000-4000-8000-000000000001", total: 1000, custo_unitario: 700, data: "2026-10-06T13:00:00Z" }),
];
vendas.forEach((l) => {
  l.produtos ??= produtos.find((p) => p.id === l.produto_id) ?? null;
  l.pecas = pecas.find((p) => p.id === l.peca_id) ?? null;
});
const ordens = [{ id: "60000000-0000-4000-8000-000000000001", user_id: DONO, numero_os: "000123", status: "entregue", total: 250, servico_id: null, is_teste: false, deleted_at: null, empresa_id: null, avarias: { servicos_realizados: [{ custo: 40 }] }, created_at: "2026-12-14T12:00:00Z", data_saida: "2026-12-16T12:00:00Z" }];
const funcionario = (modulos, recursos) => ({ id: VENDEDOR, nome: "Vendedor Teste", loja_user_id: DONO, funcionario_user_id: FUNC, ativo: true, empresa_id: null, permissoes: { modulos, recursos, dados: { produtos_pecas: true } } });

// ---------- PostgREST mínimo ----------
const comparavel = (x) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? new Date(x).getTime() : x);
function condicao(expr) {
  const nao = expr.startsWith("not.");
  const [, op, val] = (nao ? expr.slice(4) : expr).match(/^(\w+)\.(.*)$/s);
  const limpo = val.replace(/^"|"$/g, "");
  const f = {
    eq: (x) => String(x) === limpo,
    is: (x) => (limpo === "null" ? x == null : x === (limpo === "true")),
    in: (x) => limpo.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/"/g, "")).includes(String(x)),
    gte: (x) => x != null && comparavel(x) >= comparavel(limpo), lte: (x) => x != null && comparavel(x) <= comparavel(limpo),
    gt: (x) => x != null && comparavel(x) > comparavel(limpo), lt: (x) => x != null && comparavel(x) < comparavel(limpo),
    neq: (x) => x != null && String(x) !== limpo, ilike: () => true,
  }[op];
  if (!f) throw new Error(`operador não simulado: ${op}`);
  return nao ? (x) => !f(x) : f;
}
const partes = (s) => { const r = []; let n = 0, a = ""; for (const c of s) { if (c === "(") n++; if (c === ")") n--; if (c === "," && !n) { r.push(a); a = ""; } else a += c; } return a ? [...r, a] : r; };
function logica(s, juntar) {
  const testes = partes(s).map((p) => p.startsWith("and(") ? logica(p.slice(4, -1), "every") : p.startsWith("or(") ? logica(p.slice(3, -1), "some")
    : ((i) => { const c = condicao(p.slice(i + 1)); return (l) => c(l[p.slice(0, i)]); })(p.indexOf(".")));
  return (l) => testes[juntar]((t) => t(l));
}
function consultar(tabela, params) {
  let r = tabela;
  for (const [k, val] of params) {
    if (["select", "order", "offset", "limit", "columns", "on_conflict"].includes(k) || k.includes(".")) continue;
    if (k === "or") r = r.filter(logica(val.slice(1, -1), "some"));
    else { const c = condicao(val); r = r.filter((l) => c(l[k])); }
  }
  for (const o of (params.get("order") ?? "").split(",").filter(Boolean).reverse()) {
    const [col, dir] = o.split(".");
    r = [...r].sort((a, b) => (comparavel(a[col]) > comparavel(b[col]) ? 1 : comparavel(a[col]) < comparavel(b[col]) ? -1 : 0) * (dir === "desc" ? -1 : 1));
  }
  const de = Number(params.get("offset") ?? 0);
  return { total: r.length, linhas: r.slice(de, de + Math.min(1000, Number(params.get("limit") ?? 1000))) };
}

// ---------- navegador ----------
let falhas = 0, feitos = 0;
const ok = (c, m, x) => { feitos++; if (!c) falhas++; console.log(c ? "  ✓" : "  ✗", m, c || x === undefined ? "" : JSON.stringify(x).slice(0, 700)); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });
async function abrir({ porta = 8260, tela = "dashboard", largura = 1440, extra = "", func = null, falharVendas = false, volume = null }) {
  const id = func ? FUNC : DONO;
  const user = { id, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(new Date(AGORA).getTime() / 1000) + 30 * 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 900 }, isMobile: largura < 600, hasTouch: largura < 600, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => {
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s));
    localStorage.setItem("mec_tutorial_completed", "true"); // o tour de 1º acesso entraria no meio do teste
  }, sessao);
  const estado = { escritas: [], vendas: [], falharVendas };
  const doPeriodo = (p) => (p.get("select") ?? "").includes("produtos(nome)") && p.getAll("data").length > 0;
  const tabelas = {
    vendas, produtos, pecas, clientes, ordens_servico: ordens,
    loja_funcionarios: func ? [func] : [{ ...funcionario({}, {}), funcionario_user_id: null }],
    profiles: [{ id, nome: "Loja Teste", user_id: id }],
    assinaturas: [{ id: "a", user_id: DONO, plano_tipo: "profissional_mensal", status: "active", data_inicio: "2026-01-01T00:00:00Z", data_fim: null, created_at: "2026-01-01T00:00:00Z" }],
  };
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(); const url = new URL(req.url());
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: user });
    if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ json: sessao });
    if (url.pathname.includes("/rpc/")) return rota.fulfill({ json: null });
    if (req.method() === "OPTIONS") return rota.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (!["GET", "HEAD"].includes(req.method())) { estado.escritas.push(`${req.method()} ${url.pathname}`); return rota.fulfill({ status: 403, json: { message: "bloqueada" } }); }
    const nome = url.pathname.split("/").pop();
    if (nome === "vendas") { estado.vendas.push(url.searchParams); if (estado.falharVendas) return rota.fulfill({ status: 500, json: { message: "falha simulada" } });
      if (volume && doPeriodo(url.searchParams)) {
        const de = Number(url.searchParams.get("offset") ?? 0);
        const noventa = url.searchParams.getAll("data").some((d) => d.startsWith("gte.2026-09"));
        await new Promise((f) => setTimeout(f, volume.espera));
        return rota.fulfill({ body: JSON.stringify(noventa ? volume.linhas.slice(de, de + 1000) : []), contentType: "application/json", headers: { "access-control-allow-origin": "*" } });
      }
    }
    const { total, linhas } = consultar(tabelas[nome] ?? [], url.searchParams);
    if ((req.headers()["accept"] ?? "").includes("vnd.pgrst.object")) return linhas.length === 1 ? rota.fulfill({ json: linhas[0] }) : rota.fulfill({ status: 406, json: { code: "PGRST116", details: "The result contains 0 rows", message: "0 linhas" } });
    return rota.fulfill({ json: linhas, headers: { "content-range": `0-${linhas.length}/${total}`, "access-control-expose-headers": "content-range", "access-control-allow-origin": "*" } });
  });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(10000);
  await pg.clock.setFixedTime(new Date(AGORA));
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`http://127.0.0.1:${porta}/dev/historico-vendas.html?tela=${tela}${extra}`);
  return { ctx, pg, estado, erros };
}
const limpar = (s) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const texto = async (l) => limpar(await l.innerText());
const secao = (pg, titulo) => pg.locator("section", { has: pg.getByRole("heading", { name: titulo, exact: true }) });
const semRolagemLateral = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const dialogoVendas = (pg) => pg.getByRole("dialog").filter({ hasText: /Histórico de vendas|Historial de ventas/ });
/** Fecha avisos do app (tutorial, instalação) que cubram a tela. */
async function limparAvisos(pg) { for (let i = 0; i < 3 && (await pg.getByRole("dialog").count()); i++) { await pg.keyboard.press("Escape"); await pg.waitForTimeout(250); } }

const cartao = (pg) => pg.locator("[data-vendas-periodo]");
const dialogoPeriodo = (pg) => pg.locator('[role="dialog"]').filter({ has: pg.locator("[data-rolagem]") });
const linhasDe = (l) => l.locator("li").evaluateAll((ls) => ls.map((x) => x.innerText.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()));
const foto = async (pg, nome, alvo) => {
  await pg.waitForTimeout(350); // animação de abertura
  await (alvo ?? pg).screenshot({ path: path.join(SAIDA, `${nome}.png`) });
};
const sufixo = (largura, extra) => `${largura}${extra.includes("escuro") ? "-escuro" : "-claro"}`;
async function escolher(pg, d, rotulo, opcao) {
  await d.getByRole("combobox", { name: rotulo }).click();
  await pg.getByRole("option", { name: opcao, exact: true }).click();
}

async function dashboard(largura, extra = "") {
  console.log(`\nDashboard ${largura}px ${extra}`);
  const { ctx, pg, estado, erros } = await abrir({ largura, extra });
  const c = cartao(pg);
  await c.getByText("Total vendido").waitFor({ timeout: 25000 });
  await limparAvisos(pg);
  const t = await texto(c);
  // 90 + 200 + 60 + 255 + 300 = 905 em 8 vendas.
  ok(t.includes("Total vendido R$ 905,00") && t.includes("Nº de vendas 8") && t.includes("Ticket médio R$ 113,13") && /Melhor dia da semana sábado/i.test(t), "4 números", t.slice(0, 300));
  const dias = await linhasDe(c.getByRole("list", { name: "Vendas por dia da semana" }));
  const esperado = [["90", "Seg", "1 venda"], ["0", "Ter", "0 vendas"], ["200", "Qua", "2 vendas"], ["60", "Qui", "1 venda"], ["255", "Sex", "3 vendas"], ["300", "Sáb", "1 venda"], ["0", "Dom", "0 vendas"]];
  ok(dias.length === 7 && esperado.every(([val, dia, n], i) => dias[i].startsWith(val) && dias[i].includes(dia) && dias[i].endsWith(n)), "segunda a domingo: valor e nº de vendas (22h de sábado = sábado; filial, cancelada, apagada, 2ª forma e OS fora)", dias);
  ok((await c.locator("li[data-melhor]").getAttribute("data-dia")) === "5", "sábado destacado");
  const top = await linhasDe(c.getByRole("list").last());
  ok(top.length === 5 && top[0].includes("Película 3D 9 unidades") && top[1].includes("Cabo USB-C 4 unidades") && top[2].includes("Capinha Silicone 3 unidades") && top[2].includes("380,00") && top[3].includes("Fone Bluetooth 3") && top[4].includes("Tela Moto G 1 unidade"), "5 primeiros por unidades, empate por valor, com peça", top);
  ok(!t.includes("Pela data da venda"), "critério não ocupa o cartão");
  ok(estado.vendas.filter((p) => (p.get("select") ?? "").includes("produtos(nome)")).length <= 2, "o cartão faz uma consulta (duas se a loja ainda estava carregando)");
  ok(await semRolagemLateral(pg) && await c.evaluate((e) => [...e.querySelectorAll("*")].every((x) => x.getBoundingClientRect().right <= e.getBoundingClientRect().right + 1)), "nada passa da largura");
  await c.scrollIntoViewIfNeeded();
  await foto(pg, `cartao-${sufixo(largura, extra)}`, c);

  await c.getByRole("button", { name: "Como calculamos" }).click();
  await pg.getByText("Pela data da venda. Inclui vendas a receber; não inclui OS.").waitFor();
  ok(!(await dialogoPeriodo(pg).count()), "nota do critério abre sem abrir o diálogo");
  await pg.keyboard.press("Escape");

  // Clique num item: histórico; Voltar devolve ao Dashboard, com o foco no item.
  await c.getByRole("button", { name: /Capinha/ }).click();
  await dialogoVendas(pg).getByText("Unidades vendidas").waitFor();
  ok((await texto(dialogoVendas(pg))).includes("Histórico de vendas — Capinha Silicone") && !(await dialogoPeriodo(pg).count()), "clicar no item abre só o histórico dele");
  await dialogoVendas(pg).getByRole("button", { name: "Voltar" }).click();
  await dialogoVendas(pg).waitFor({ state: "detached" });
  ok(await c.getByRole("button", { name: /Capinha/ }).evaluate((e) => e === document.activeElement), "o foco volta para o item");

  // Clique no vazio do cartão (título) e, depois, só pelo teclado.
  const caixa = await c.boundingBox();
  await c.click({ position: { x: caixa.width / 2, y: 30 } });
  await dialogoPeriodo(pg).getByText("Total vendido").waitFor();
  ok(true, "clicar no cartão abre o diálogo");
  await pg.keyboard.press("Escape"); await dialogoPeriodo(pg).waitFor({ state: "detached" });
  const link = c.getByRole("button", { name: "Ver todos os itens" });
  ok(await link.evaluate((e) => e === document.activeElement && e.getAttribute("aria-haspopup") === "dialog"), "Esc fecha e o foco volta para Ver todos os itens");
  await pg.keyboard.press("Enter");
  await dialogoPeriodo(pg).getByText("Total vendido").waitFor();
  ok(await dialogoPeriodo(pg).evaluate((e) => e.contains(document.activeElement)), "Enter abre e o foco entra no diálogo");
  ok(!erros.length && !estado.escritas.filter((e) => e.includes("vendas")).length, "sem erro na página e sem escrita em vendas", { erros, escritas: estado.escritas });
  await ctx.close();
}

async function dialogo(largura, extra = "") {
  console.log(`\nDiálogo ${largura}px ${extra}`);
  const { ctx, pg, estado, erros } = await abrir({ largura, extra });
  await cartao(pg).getByText("Total vendido").waitFor({ timeout: 25000 });
  await limparAvisos(pg);
  const consultas = () => estado.vendas.filter((p) => (p.get("select") ?? "").includes("produtos(nome)") && p.getAll("data").length).length;
  const antes = consultas();
  await cartao(pg).getByRole("button", { name: "Ver todos os itens" }).click();
  const d = dialogoPeriodo(pg);
  await d.getByText("Total vendido").waitFor();
  ok(consultas() === antes, "mês selecionado sai do cache, sem consulta nova");
  const lista = d.getByRole("list", { name: "Mais vendidos" });
  let l = await linhasDe(lista);
  ok(l.length === 7, "lista completa: 6 produtos e 1 peça", l);
  ok(/^1 Película 3D Produto Última venda: 14\/12\/2026 9 unidades R\$ 90,00 Lucro —$/.test(l[0]), "linha: tipo, última venda, unidades, valor; sem custo = —", l[0]);
  ok(/^3 Capinha Silicone Produto Última venda: 16\/12\/2026 3 unidades R\$ 380,00 Lucro R\$ 330,00$/.test(l[2]), "3x conta uma vez (2 un. + 1), com lucro", l[2]);
  ok(l.some((x) => /Tela Moto G Peça .* 1 unidade R\$ 120,00 Lucro R\$ 70,00/.test(x)), "peça na lista", l);
  ok((await texto(d)).includes("Aparelhos entram nos totais, não no ranking de itens."), "ajuda sobre aparelhos");
  await foto(pg, `dialogo-itens-${sufixo(largura, extra)}`);

  await escolher(pg, d, "Ordenar por", "Maior valor"); l = await linhasDe(lista);
  ok(l[0].includes("Capinha") && l[1].includes("Fone") && l[2].includes("Tela Moto G"), "ordem por valor", l);
  await escolher(pg, d, "Ordenar por", "Maior lucro"); l = await linhasDe(lista);
  ok(l[0].includes("Capinha") && l[1].includes("Fone") && l[2].includes("Tela Moto G") && l[6].includes("Película"), "ordem por lucro, sem custo no fim", l);
  await escolher(pg, d, "Tipo de item", "Peças"); l = await linhasDe(lista);
  ok(l.length === 1 && l[0].includes("Tela Moto G"), "filtro Peças", l);
  await escolher(pg, d, "Tipo de item", "Produtos");
  ok((await lista.locator("li").count()) === 6, "filtro Produtos");
  await d.getByRole("searchbox", { name: "Buscar por nome" }).fill("pelicula");
  await pg.waitForTimeout(150); l = await linhasDe(lista);
  ok(l.length === 1 && l[0].includes("Película 3D"), "busca sem acento", l);
  await d.getByRole("searchbox").fill("zzz");
  await d.getByText("Nenhum item encontrado com esses filtros.").waitFor(); ok(true, "nada encontrado");
  await d.getByRole("searchbox").fill("");
  await escolher(pg, d, "Tipo de item", "Todos");

  await escolher(pg, d, "Período", "Mês anterior");
  await d.getByText("R$ 3.000,00").first().waitFor();
  let t = await texto(d);
  ok(t.includes("01/11/2026 a 30/11/2026") && t.includes("Nº de vendas 120") && t.includes("Ticket médio R$ 25,00"), "mês anterior", t.slice(0, 400));
  await escolher(pg, d, "Período", "Últimos 7 dias");
  await d.getByText("R$ 785,00").first().waitFor();
  ok((await texto(d)).includes("10/12/2026 a 16/12/2026"), "últimos 7 dias, com hoje");
  await escolher(pg, d, "Período", "Últimos 30 dias");
  await d.getByText("17/11/2026 a 16/12/2026").waitFor(); ok(true, "últimos 30 dias");
  await escolher(pg, d, "Período", "Últimos 90 dias");
  await d.getByText("R$ 5.305,00").first().waitFor();
  ok((await lista.locator("li").count()) === 30, "30 por vez; aparelho entra no total, não na lista");
  const feitas = consultas();
  await escolher(pg, d, "Período", "Mês anterior"); await d.getByText("R$ 3.000,00").first().waitFor();
  await escolher(pg, d, "Período", "Últimos 90 dias"); await d.getByText("R$ 5.305,00").first().waitFor();
  await pg.waitForTimeout(300);
  ok(consultas() === feitas && feitas === antes + 4, "voltar a um período já visto não consulta de novo", { antes, feitas, agora: consultas() });

  // Histórico por cima: ao voltar, filtros, "mostrar mais" e rolagem continuam.
  await escolher(pg, d, "Ordenar por", "Maior valor");
  await d.getByRole("button", { name: "Mostrar mais (17 restantes)" }).click();
  ok((await lista.locator("li").count()) === 47, "mostrar mais até o fim");
  const item = lista.locator("li").nth(40).getByRole("button");
  await item.scrollIntoViewIfNeeded();
  const rolagem = () => d.locator("[data-rolagem]").evaluate((e) => e.scrollTop);
  const pos = await rolagem();
  for (const fechar of ["Voltar", "Escape"]) {
    await item.click();
    await dialogoVendas(pg).getByText("Unidades vendidas").waitFor();
    if (fechar === "Voltar") { await foto(pg, `historico-do-ranking-${sufixo(largura, extra)}`); await dialogoVendas(pg).getByRole("button", { name: "Voltar" }).click(); }
    else await pg.keyboard.press("Escape");
    await dialogoVendas(pg).waitFor({ state: "detached" });
    ok((await d.count()) === 1 && (await lista.locator("li").count()) === 47 && pos > 0 && Math.abs((await rolagem()) - pos) < 2 && (await d.getByRole("combobox", { name: "Ordenar por" }).innerText()).includes("Maior valor") && await item.evaluate((e) => e === document.activeElement), `${fechar}: volta ao diálogo com lista, ordem, rolagem e foco`, { pos, agora: await rolagem() });
  }
  await escolher(pg, d, "Tipo de item", "Peças");
  await lista.getByRole("button", { name: /Tela Moto G/ }).click();
  await dialogoVendas(pg).getByText("Unidades vendidas").waitFor();
  t = await texto(dialogoVendas(pg));
  ok(t.includes("Histórico de vendas — Tela Moto G") && t.includes("Lucro R$ 70,00"), "histórico de peça a partir do ranking", t.slice(0, 300));
  await dialogoVendas(pg).getByRole("button", { name: "Voltar" }).click(); await dialogoVendas(pg).waitFor({ state: "detached" });

  await escolher(pg, d, "Período", "Mês selecionado");
  await d.getByRole("tab", { name: "Por dia da semana" }).click();
  const resumoDia = d.locator("[data-resumo-dia]");
  ok(/sábado \(melhor dia\) R\$ 300,00 · 1 venda/i.test(await texto(resumoDia)), "começa no melhor dia", await texto(resumoDia));
  await d.locator('li[data-dia="4"] button').click();
  ok(/sexta-feira R\$ 255,00 · 3 vendas/i.test(await texto(resumoDia)) && (await d.locator('li[data-dia="4"] button').getAttribute("aria-pressed")) === "true", "tocar na sexta mostra o resumo dela", await texto(resumoDia));
  await foto(pg, `dialogo-dias-${sufixo(largura, extra)}`);
  await d.getByRole("tab", { name: "Mais vendidos" }).click();
  ok((await d.getByRole("combobox", { name: "Tipo de item" }).innerText()).includes("Peças"), "trocar de aba mantém os filtros");
  ok(await d.evaluate((e) => e.scrollWidth <= e.clientWidth && [...e.querySelectorAll("[data-rolagem]")].every((x) => x.scrollWidth <= x.clientWidth)), "sem rolagem lateral no diálogo");
  ok(!erros.length && !estado.escritas.filter((e) => e.includes("vendas")).length, "sem erro na página e sem escrita em vendas", { erros, escritas: estado.escritas });
  await ctx.close();
}

async function historico(largura, extra = "") {
  console.log(`\nHistórico ${largura}px ${extra}`);
  const { ctx, pg, estado, erros } = await abrir({ tela: "produtos", largura, extra });
  const botoes = pg.getByRole("button", { name: "Ver vendas" });
  await botoes.first().waitFor({ timeout: 25000 });
  await limparAvisos(pg);
  ok((await botoes.count()) === 8, "botão Ver vendas em cada produto e peça", await botoes.count());
  // Lista por nome (o carregamento ordena): abre pela linha/cartão do item.
  const abrirItem = async (nome) => {
    await pg.getByText(nome, { exact: true }).first().locator("xpath=ancestor::*[.//button[@aria-label='Ver vendas']][1]").getByRole("button", { name: "Ver vendas" }).click();
    await dialogoVendas(pg).getByText("Unidades vendidas").waitFor();
  };
  const d = dialogoVendas(pg);
  await abrirItem("Capinha Silicone");
  await d.getByText("Vendedor Teste").waitFor();
  let t = await texto(d);
  // 120×25 + 300 + 80 = 3380; 120+2+1 = 123 un.; custo 1200+40+10.
  ok(t.includes("Unidades vendidas 123") && t.includes("R$ 3.380,00") && t.includes("Lucro R$ 2.130,00"), "totais", t.slice(0, 400));
  ok(t.includes("Primeira venda 01/11/2026") && t.includes("Última venda 16/12/2026"), "primeira e última venda");
  const lista = d.getByRole("list", { name: "Vendas do item" });
  const linhas = await lista.locator("li").evaluateAll((ls) => ls.map((l) => l.innerText.replace(/\s+/g, " ")));
  ok(linhas.length === 50, "50 por vez", linhas.length);
  ok(/Sem cliente 16\/12\/2026 10:00 · PIX \+ Dinheiro/.test(linhas[0]) && linhas[0].includes("80,00"), "pagamento duplo uma vez, sem cliente", linhas[0]);
  ok(/Cliente 1 12\/12\/2026 22:00 · A Receber \(3x\) · Vendedor Teste/.test(linhas[1]) && linhas[1].includes("300,00") && linhas[1].includes("2 un."), "3x numa linha só, hora de Brasília, funcionário", linhas[1]);
  ok(t.includes("Usado em OS: 1 un.") && t.includes("OS 000123"), "usado em OS separado");
  await pg.screenshot({ path: path.join(SAIDA, `historico-${largura}${extra.replace(/\W/g, "")}.png`) });
  await d.getByRole("button", { name: "Carregar mais (72 restantes)" }).click();
  await d.getByRole("button", { name: "Carregar mais (22 restantes)" }).click();
  ok((await lista.locator("li").count()) === 122, "carregar mais até o fim", await lista.locator("li").count());
  ok(!limpar(await lista.innerText()).includes("Cliente não disponível"), "nomes dos clientes em todas as páginas");
  ok(await d.evaluate((e) => e.scrollWidth <= e.clientWidth), "sem rolagem lateral no diálogo");
  await pg.keyboard.press("Escape"); await d.waitFor({ state: "detached" });

  await abrirItem("Película 3D"); t = await texto(d);
  ok(/Lucro —/.test(t) && t.includes("R$ 90,00"), "sem custo: lucro —", t.slice(0, 300));
  await pg.keyboard.press("Escape"); await d.waitFor({ state: "detached" });
  await abrirItem("Produto sem venda");
  ok((await texto(d)).includes("Nenhuma venda deste item ainda."), "produto sem venda");
  await pg.keyboard.press("Escape"); await d.waitFor({ state: "detached" });
  await abrirItem("Tela Moto G"); t = await texto(d);
  ok(t.includes("Unidades vendidas 1") && t.includes("R$ 120,00") && t.includes("Lucro R$ 70,00"), "peça", t.slice(0, 300));
  ok(!erros.length && !estado.escritas.length, "sem erro na página e sem escrita", { erros, escritas: estado.escritas });
  await ctx.close();
}

async function permissoes() {
  console.log("\nFuncionário");
  const a = await abrir({ tela: "produtos", func: funcionario({ produtos_pecas: true, vendas: true }, {}) });
  await a.pg.getByRole("button", { name: "Ver vendas" }).first().waitFor({ timeout: 25000 });
  await limparAvisos(a.pg);
  await a.pg.getByText("Capinha Silicone", { exact: true }).locator("xpath=ancestor::tr").getByRole("button", { name: "Ver vendas" }).click();
  await dialogoVendas(a.pg).getByText("Unidades vendidas").waitFor();
  const t = await texto(dialogoVendas(a.pg));
  ok(t.includes("Unidades vendidas 123") && !t.includes("3.380") && !t.includes("2.130"), "vê as vendas do dono; sem permissão, total e lucro com cadeado", t.slice(0, 300));
  await a.ctx.close();
  const b = await abrir({ tela: "produtos", func: funcionario({ produtos_pecas: true, vendas: false }, {}) });
  await b.pg.getByText("Capinha Silicone", { exact: true }).waitFor({ timeout: 25000 });
  ok((await b.pg.getByRole("button", { name: "Ver vendas" }).count()) === 0, "sem o módulo Vendas, o botão não aparece");
  await b.ctx.close();
}

async function permissoesDashboard() {
  console.log("\nFuncionário no Dashboard");
  const a = await abrir({ func: funcionario({ dashboard: true, vendas: true }, {}) });
  await cartao(a.pg).getByText("Total vendido").waitFor({ timeout: 25000 });
  await limparAvisos(a.pg);
  let t = await texto(cartao(a.pg));
  ok(t.includes("Nº de vendas 8") && !/905|113,13|380|255/.test(t), "vê a loja do dono; valores do cartão com cadeado", t);
  await foto(a.pg, "cartao-sem-permissao", cartao(a.pg));
  await cartao(a.pg).getByRole("button", { name: "Ver todos os itens" }).click();
  const d = dialogoPeriodo(a.pg);
  await d.getByText("Total vendido").waitFor();
  t = await texto(d);
  ok(t.includes("Película 3D") && !t.includes("R$"), "nenhum valor nem lucro no diálogo", t.slice(0, 500));
  await d.getByRole("combobox", { name: "Ordenar por" }).click();
  ok((await a.pg.getByRole("option").allInnerTexts()).join() === "Mais unidades", "sem ordenar por valor ou lucro");
  await a.pg.keyboard.press("Escape");
  await d.getByRole("tab", { name: "Por dia da semana" }).click();
  ok(!/255|300|R\$/.test(await texto(d)), "dia da semana sem valores");
  await foto(a.pg, "dialogo-sem-permissao");
  await a.ctx.close();

  const c = await abrir({ func: funcionario({ dashboard: true, vendas: true }, { ver_total_vendas: true }) });
  await cartao(c.pg).getByText("Total vendido").waitFor({ timeout: 25000 });
  await limparAvisos(c.pg);
  await cartao(c.pg).getByRole("button", { name: "Ver todos os itens" }).click();
  await dialogoPeriodo(c.pg).getByText("Total vendido").waitFor();
  t = await texto(dialogoPeriodo(c.pg));
  ok(t.includes("905,00") && t.includes("380,00") && !t.includes("330,00") && !/Lucro R\$/.test(t), "com total e sem lucro: só o lucro com cadeado", t.slice(0, 500));
  await c.ctx.close();

  const b = await abrir({ func: funcionario({ dashboard: true, vendas: false }, {}) });
  await cartao(b.pg).getByText("Total vendido").waitFor({ timeout: 25000 });
  await limparAvisos(b.pg);
  ok((await cartao(b.pg).getByRole("button").count()) === 1, "sem o módulo Vendas: só a nota do critério é botão");
  await cartao(b.pg).click({ position: { x: 300, y: 30 } });
  ok((await dialogoPeriodo(b.pg).count()) === 0, "sem o módulo Vendas o cartão não abre o diálogo");
  await b.ctx.close();
}

async function erroDeRede() {
  console.log("\nErro de rede e mês sem vendas");
  const { ctx, pg, estado } = await abrir({ falharVendas: true, largura: 360 });
  const c = cartao(pg);
  await c.getByText("Não foi possível carregar as vendas.").waitFor({ timeout: 25000 });
  await limparAvisos(pg);
  await foto(pg, "cartao-erro", c);
  estado.falharVendas = false;
  await c.getByRole("button", { name: "Tentar de novo" }).click();
  await c.getByText("Total vendido").waitFor();
  ok(!(await dialogoPeriodo(pg).count()), "mostra o erro e recupera em Tentar de novo, sem abrir o diálogo");
  await c.getByRole("button", { name: "Ver todos os itens" }).click();
  const d = dialogoPeriodo(pg); await d.getByText("Total vendido").waitFor();
  estado.falharVendas = true;
  await escolher(pg, d, "Período", "Mês anterior");
  await d.getByText("Não foi possível carregar as vendas.").waitFor();
  estado.falharVendas = false;
  await d.getByRole("button", { name: "Tentar de novo" }).click();
  await d.getByText("R$ 3.000,00").first().waitFor();
  ok(true, "erro no diálogo também recupera");
  await ctx.close();

  const guardadas = vendas.splice(0);
  const s = await abrir({ largura: 360 });
  await cartao(s.pg).getByText("As vendas do PDV aparecem aqui.").waitFor({ timeout: 25000 });
  await limparAvisos(s.pg);
  ok(!(await texto(cartao(s.pg))).includes("NaN"), "sem vendas: mensagem e dica");
  await foto(s.pg, "cartao-vazio", cartao(s.pg));
  await s.ctx.close();
  vendas.push(...guardadas);
}

/** 20 mil linhas em 90 dias: tempo de escolher o período até a lista aparecer. */
async function velocidade() {
  console.log("\nVelocidade: 20 mil linhas em 90 dias");
  const fim = Date.parse("2026-12-16T12:00:00Z");
  const linhas = Array.from({ length: 20000 }, (_, i) => ({ ...v({ produto_id: PROD(1000 + (i % 3000)), grupo_venda: `v${i >> 1}`, data: new Date(fim - i * 380_000).toISOString() }), produtos: { nome: `Produto ${i % 3000}` }, pecas: null }));
  for (const espera of [150, 300]) {
    const { ctx, pg, estado } = await abrir({ volume: { linhas, espera } });
    await cartao(pg).getByText("Sem vendas no período.").waitFor({ timeout: 25000 });
    await limparAvisos(pg);
    await cartao(pg).getByRole("button", { name: "Ver todos os itens" }).click();
    const d = dialogoPeriodo(pg);
    const antes = estado.vendas.length;
    await d.getByRole("combobox", { name: "Período" }).click();
    const t0 = performance.now();
    await pg.getByRole("option", { name: "Últimos 90 dias" }).click();
    await d.locator('[aria-busy="true"]').waitFor();
    await d.getByText("R$ 500.000,00").first().waitFor({ timeout: 30000 });
    const ms = Math.round(performance.now() - t0);
    const t1 = performance.now();
    await d.getByRole("searchbox").fill("produto 2999");
    await d.getByText("Produto 2999", { exact: true }).waitFor();
    console.log(`    ${espera} ms por requisição: ${ms} ms, ${estado.vendas.length - antes} requisições; busca ${Math.round(performance.now() - t1)} ms`);
    ok(ms < 3000, `abaixo de 3 s com ${espera} ms por requisição`, ms);
    await ctx.close();
  }
}

async function regressao() {
  const noAr = await fetch("http://127.0.0.1:8261/dev/historico-vendas.html").then((r) => r.ok, () => false);
  if (!noAr) return console.log("\nRegressão main × branch: PULADA (porta 8261 fora do ar)");
  for (const largura of [1440, 390]) {
    console.log(`\nRegressão main × branch ${largura}px`);
    const ler = async (porta) => {
      const { ctx, pg } = await abrir({ porta, largura });
      await pg.getByText("Top 5 Produtos Menos Vendidos").waitFor({ timeout: 25000 });
      // Main: a seção antiga (dois cartões) ou, depois de publicado, a própria "Vendas do período".
      await pg.getByText(/Seu melhor dia: sábado|Melhor dia da semana/).first().waitFor();
      await limparAvisos(pg);
      const semNova = () => pg.evaluate(() => {
        const main = document.querySelector("main").cloneNode(true);
        const h = [...main.querySelectorAll("h2")].find((e) => e.textContent === "Vendas por dia da semana");
        h?.closest("section").parentElement.remove();
        main.querySelector("[data-vendas-periodo]")?.remove();
        // O atalho do Relatório do dia saiu do Dashboard: fica fora da comparação dos dois lados.
        main.querySelector('[data-testid="atalho-relatorio-do-dia"]')?.remove();
        // "Top 5 Mais Vendidos" saiu num commit à parte: fica fora da comparação dos dois lados.
        [...main.querySelectorAll("*")].filter((e) => e.children.length === 0 && e.textContent === "Top 5 Produtos Mais Vendidos").forEach((e) => e.parentElement.parentElement.remove());
        return main.textContent.replace(/\s+/g, " ");
      });
      let antes, agora = await semNova(); // espera os números pararem de mudar
      for (let i = 0; i < 20 && antes !== agora; i++) { antes = agora; await pg.waitForTimeout(700); agora = await semNova(); }
      if (porta === 8260) ok((await pg.getByTestId("atalho-relatorio-do-dia").count()) === 0, "Dashboard sem o atalho do Relatório do dia");
      await ctx.close();
      return agora;
    };
    const [main, branch] = await Promise.all([ler(8261), ler(8260)]);
    ok(main === branch, `todo o texto antigo igual (${main.length} caracteres)`, { main, branch });
    ok(main.includes("330,00") && main.includes("1.512,00"), "os números comparados não são zeros (hoje e mês)", main.slice(0, 900));
  }
}

const roteiros = {
  dashboard: () => dashboard(1440), dashboardCelular: () => dashboard(360, "&tema=escuro"),
  cartaoEscuro: () => dashboard(1440, "&tema=escuro"), cartaoCelularClaro: () => dashboard(360),
  dialogo: () => dialogo(1440), dialogoCelular: () => dialogo(360, "&tema=escuro"),
  dialogoEscuro: () => dialogo(1440, "&tema=escuro"), dialogoCelularClaro: () => dialogo(360),
  historico: () => historico(1440, "&tema=escuro"), historicoCelular: () => historico(390),
  permissoes, permissoesDashboard, erroDeRede, velocidade, regressao,
};
const pedidos = process.env.ROTEIROS?.split(",") ?? Object.keys(roteiros);
for (const r of pedidos) await roteiros[r]().catch((e) => ok(false, `roteiro interrompido (${r}): ${e.message.slice(0, 600)}`));
await navegador.close();
console.log(`\n${feitos} verificações, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
