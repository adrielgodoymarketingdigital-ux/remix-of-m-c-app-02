// Conta a pagar do fornecedor na OS: telas reais com o Supabase simulado em memória.
// Dados fictícios; toda a rede externa é bloqueada (nada chega à produção).
//   VITE_SUPABASE_URL=https://falso.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=falsa npx vite --port 8247 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-conta-fornecedor-os/tela.playwright.mjs [pasta-capturas]
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas.local");
const URL_PAGINA = process.env.BASE_URL ?? "http://127.0.0.1:8247/dev/conta-fornecedor-os.html";
mkdirSync(SAIDA, { recursive: true });

const DONO = "00000000-0000-4000-8000-0000000000aa", FUNC = "00000000-0000-4000-8000-0000000000ff";
const dia = (n) => { const d = new Date(Date.now() + n * 864e5); return d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }); };
const ONTEM = dia(-1), NOVA = dia(1);
let falhas = 0;
const ok = (c, m, x) => { if (!c) falhas++; console.log(c ? "  ✓" : "  ✗", m, c || x === undefined ? "" : JSON.stringify(x).slice(0, 600)); };

const LINHA = { id: "s1", nome: "Reparo de placa", preco: 300, custo: 150, lucro: 150, peca_fornecedor_id: "f1", peca_fornecedor_nome: "Parceira", peca_status_pagamento: "a_pagar", peca_data_pagamento: ONTEM };
const CONTA = { id: "c1", tipo: "pagar", nome: "Peça: Reparo de placa - Parceira (OS 10)", valor: 150, valor_pago: 0, status: "pendente", data: ONTEM, data_vencimento: null, fornecedor_id: "f1", empresa_id: null, os_numero: "10", user_id: DONO, created_at: new Date(Date.now() - 864e5).toISOString(), categoria: "Fornecedores", descricao: "x", recorrente: false, usa_historico_pagamentos: false };
const banco = (servicos, contas) => ({
  ordens_servico: [{ id: "os-10", numero_os: "10", user_id: DONO, empresa_id: null, created_at: new Date(Date.now() - 864e5).toISOString(), status: "em_andamento", defeito_relatado: "Não liga", total: 300, cliente_id: "cli", dispositivo_tipo: "celular", dispositivo_marca: "Marca Y", dispositivo_modelo: "Modelo X", dispositivo_cor: "", tempo_garantia: 90, avarias: { servicos_realizados: servicos, dados_pagamento: { subtotal: 300, total: 300, desconto: 0, entrada: 0, saldo: 300 } }, cliente: { id: "cli", nome: "TESTE-CLAUDE Cliente", telefone: "11900000000" } }],
  contas, fornecedores: [{ id: "f1", nome: "Parceira", ativo: true, user_id: DONO }], servicos: [], clientes: [{ id: "cli", nome: "TESTE-CLAUDE Cliente", telefone: "11900000000", user_id: DONO }],
  os_status_config: [{ id: "st", user_id: DONO, slug: "em_andamento", nome: "Em andamento", cor: "#3b82f6", ordem: 1, ativo: true, is_sistema: true }],
  loja_funcionarios: [],
});
const contem = (a, p) => Array.isArray(p) ? Array.isArray(a) && p.every((x) => a.some((y) => contem(y, x))) : p && typeof p === "object" ? !!a && Object.entries(p).every(([k, v]) => contem(a[k], v)) : a === p;
function filtrar(linhas, params) {
  return linhas.filter((l) => [...params].every(([col, bruto]) => {
    if (["select", "order", "limit", "offset", "or", "columns", "on_conflict"].includes(col)) return true;
    const [, op, v] = bruto.match(/^(not\.is|\w+)\.(.*)$/s) ?? [];
    const x = l[col] ?? null;
    if (op === "eq") return String(x) === v;
    if (op === "neq") return String(x) !== v;
    if (op === "is") return v === "null" ? x === null : String(x) === v;
    if (op === "not.is") return x !== null;
    if (op === "in") return v.slice(1, -1).split(",").map((s) => s.replace(/"/g, "")).includes(String(x));
    if (op === "cs") return contem(x, JSON.parse(v));
    const [a, b] = v?.length > 10 ? [Date.parse(x), Date.parse(v)] : [String(x), v];
    if (op === "gte") return a >= b;
    if (op === "lte") return a <= b;
    return true;
  }));
}

async function abrir(nav, db, usuario = DONO) {
  const ctx = await nav.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const u = { id: usuario, email: "teste-claude@exemplo.test", aud: "authenticated", role: "authenticated" };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 864000;
  const sessao = { access_token: `${b64({ alg: "HS256" })}.${b64({ sub: u.id, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 864000, expires_at: exp, refresh_token: "x", user: u };
  await ctx.addInitScript((s) => {
    localStorage.setItem("sb-falso-auth-token", JSON.stringify(s));
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => q.includes("standalone") ? { ...mm(q), matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);
  }, sessao);
  const escritas = [], externos = [];
  await ctx.route("**/*", (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method();
    if (url.hostname === "127.0.0.1" || !url.protocol.startsWith("http")) return rota.continue();
    if (url.hostname !== "falso.supabase.co") { externos.push(url.hostname); return rota.abort(); }
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: u });
    if (url.pathname.startsWith("/auth/")) return rota.fulfill({ json: sessao });
    if (url.pathname.includes("/rpc/")) {
      const f = url.pathname.split("/").pop();
      return rota.fulfill({ json: f === "get_loja_owner_id" ? DONO : /numero|proximo/.test(f) ? "11" : null });
    }
    const tabela = url.pathname.match(/\/rest\/v1\/(\w+)/)?.[1];
    if (!tabela) return rota.fulfill({ json: {} });
    const linhas = (db[tabela] ??= []);
    let saida;
    if (metodo === "GET" || metodo === "HEAD") saida = filtrar(linhas, url.searchParams);
    else {
      const corpo = req.postData() ? JSON.parse(req.postData()) : null;
      escritas.push({ metodo, tabela, corpo });
      if (metodo === "POST") { saida = [corpo].flat().map((l) => ({ id: `n-${tabela}-${linhas.length}`, created_at: new Date().toISOString(), ...l })); linhas.push(...saida); }
      else { saida = filtrar(linhas, url.searchParams); if (metodo === "PATCH") saida.forEach((l) => Object.assign(l, corpo)); else db[tabela] = linhas.filter((l) => !saida.includes(l)); }
    }
    saida = saida.map((l) => ({ ...l, servicos: l.avarias?.servicos_realizados ?? l.servicos }));
    const faixa = { "content-range": `0-${Math.max(0, saida.length - 1)}/${saida.length}` };
    if ((req.headers().accept ?? "").includes("pgrst.object")) return saida[0] ? rota.fulfill({ json: saida[0] }) : rota.fulfill({ status: 406, json: { code: "PGRST116", message: "0 rows", details: "The result contains 0 rows" } });
    return rota.fulfill({ json: saida, headers: faixa });
  });
  const page = await ctx.newPage();
  const erros = [];
  page.on("pageerror", (e) => erros.push(String(e)));
  page.setDefaultTimeout(12000);
  await page.goto(URL_PAGINA);
  return { ctx, page, db, escritas, externos, erros };
}

const pagar = (db) => db.contas.filter((c) => c.tipo === "pagar");
const foto = (page, nome) => page.screenshot({ path: path.join(SAIDA, `${nome}.png`) });
async function novoServico(page, data = ONTEM) {
  await page.getByRole("button", { name: "Novo", exact: true }).first().click();
  const d = page.getByRole("dialog").filter({ hasText: "Criar Novo Serviço" });
  await d.locator("#nome-servico").fill("Reparo de placa");
  await d.locator("#custo-servico").fill("150");
  await d.locator("#preco-servico").fill("300");
  await d.getByRole("combobox").click();
  await page.getByRole("option", { name: "Parceira" }).click();
  await d.locator("#a_pagar").click();
  await d.locator("#data-pagamento").fill(data);
  await d.getByRole("button", { name: "Criar e Adicionar" }).click();
  await d.waitFor({ state: "hidden" });
}
const salvou = (page, texto) => page.getByText(texto).first().waitFor();
async function mudarData(page) {
  await page.getByText("Fornecedor: Parceira").first().click();
  if (process.env.DEPURAR) console.log("   campos de data:", await page.locator('input[type="date"]').evaluateAll((els) => els.map((e) => [e.id, e.value, e.getAttribute("aria-label"), e.parentElement?.textContent?.slice(0, 40)])));
  // Só o campo do fornecedor (a página tem outras datas, como a da retirada).
  await page.locator("div.space-y-1").filter({ hasText: /^Data de Vencimento/ }).locator('input[type="date"]').fill(NOVA);
}
async function combo(page, id, valor) {
  await page.locator(`#${id}`).click();
  await page.keyboard.type(valor);
  await page.getByRole("option", { name: valor }).first().click();
}

const cenas = {
  async "editar a data: ficha e conta refletem, sem recarregar"(nav) {
    const t = await abrir(nav, banco([LINHA], [CONTA]));
    await t.page.locator('[data-abrir="ficha"]').click();
    await t.page.getByText("Peça: Reparo de placa").first().waitFor();
    ok(await t.page.getByText(/Vencido: R\$/).count() > 0, "ficha antes: vencida");
    await foto(t.page, "1-ficha-antes");
    await t.page.keyboard.press("Escape");
    await t.page.locator('[data-abrir="editar"]').click();
    await mudarData(t.page);
    await t.page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await salvou(t.page, "Ordem atualizada");
    ok(pagar(t.db).length === 1 && t.db.contas[0].data === NOVA, "a mesma conta mudou de data", pagar(t.db));
    ok(t.db.ordens_servico[0].avarias.servicos_realizados[0].peca_conta_id === "c1", "id da conta guardado no serviço");
    ok(!("peca_valor" in t.db.ordens_servico[0].avarias.servicos_realizados[0]), "sem peca_valor na linha");
    await t.page.locator("#defeitoRelatado").waitFor({ state: "hidden" });
    await t.page.locator('[data-abrir="ficha"]').click();
    await t.page.getByText("Contas a pagar").first().waitFor();
    // Espera a data velha sair (10 s, menos que os 30 s do cache: sem invalidar, ela
    // fica). Não dá para esperar só a nova: ela pode ser a do fim do "Período".
    await t.page.getByText(ONTEM.split("-").reverse().join("/")).first().waitFor({ state: "hidden", timeout: 10000 }).catch(() => {});
    if (NOVA.slice(0, 7) === dia(0).slice(0, 7)) {
      const cartao = t.page.locator("article").filter({ hasText: "Peça: Reparo de placa" });
      ok(await cartao.getByText(NOVA.split("-").reverse().join("/")).count() === 1, "ficha: o cartão da conta mostra a data nova");
    }
    ok(await t.page.getByText(ONTEM.split("-").reverse().join("/")).count() === 0 && await t.page.getByText(/Vencido: R\$/).count() === 0, "ficha depois: data nova, nada vencido, na mesma sessão");
    ok(await t.page.getByText("Sem prazo").count() === 0, "ficha: nunca 'Sem prazo'");
    await foto(t.page, "2-ficha-depois");
    return t;
  },
  async "botão Novo na OS aberta: desistir não deixa conta; salvar cria uma"(nav) {
    const t = await abrir(nav, banco([], []));
    await t.page.locator('[data-abrir="editar"]').click();
    await novoServico(t.page);
    ok(t.escritas.filter((e) => e.tabela === "contas").length === 0, "criar o serviço não grava conta");
    await foto(t.page, "3-servico-novo");
    await t.page.keyboard.press("Escape");
    await t.page.waitForTimeout(500);
    ok(pagar(t.db).length === 0, "desistir da OS: nenhuma conta solta", pagar(t.db));
    if (await t.page.getByRole("button", { name: "Novo", exact: true }).count()) await t.page.getByRole("button", { name: "Close" }).first().click().catch(() => {});
    await t.page.locator('[data-abrir="editar"]').click();
    await novoServico(t.page);
    await t.page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await salvou(t.page, "Ordem atualizada");
    ok(pagar(t.db).length === 1 && pagar(t.db)[0].os_numero === "10" && pagar(t.db)[0].data === ONTEM, "salvar: uma conta, com a OS", pagar(t.db));
    await t.page.locator("#defeitoRelatado").waitFor({ state: "hidden" });
    await t.page.locator('[data-abrir="editar"]').click();
    await mudarData(t.page);
    await t.page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await t.page.locator("#defeitoRelatado").waitFor({ state: "hidden" });
    ok(pagar(t.db).length === 1 && pagar(t.db)[0].data === NOVA, "corrigir a data depois: a mesma conta", pagar(t.db));
    return t;
  },
  async "OS Simplificada: cria uma conta ao salvar"(nav) {
    const t = await abrir(nav, banco([], []));
    await t.page.locator('[data-abrir="simplificada"]').click();
    await preencherNova(t.page);
    await novoServico(t.page);
    ok(pagar(t.db).length === 0, "antes de salvar: nenhuma conta");
    await t.page.getByRole("button", { name: "Criar Ordem" }).click();
    await salvou(t.page, "Ordem criada");
    conferirNova(t);
    return t;
  },
  async "OS nova por funcionário: a conta vai para o dono"(nav) {
    const db = banco([], []);
    db.loja_funcionarios = [{ id: "lf", funcionario_user_id: FUNC, loja_user_id: DONO, ativo: true, nome: "TESTE-CLAUDE", permissoes: { modulos: {}, recursos: { criar_servico_os: true } } }];
    const t = await abrir(nav, db, FUNC);
    await t.page.locator('[data-abrir="nova"]').click();
    await preencherNova(t.page);
    await novoServico(t.page);
    ok(pagar(t.db).length === 0, "antes de salvar: nenhuma conta");
    await t.page.getByRole("button", { name: "Criar Ordem" }).click();
    await salvou(t.page, "Ordem criada");
    conferirNova(t);
    return t;
  },
};
async function preencherNova(page) {
  await page.locator("#clienteNome").fill("TESTE-CLAUDE Novo");
  await page.keyboard.press("Tab");
  const tel = page.locator("#clienteTelefone");
  if (await tel.count()) await tel.fill("11900000001");
  await page.getByRole("combobox").filter({ hasText: "Selecione o tipo" }).click();
  await page.getByRole("option").first().click();
  await combo(page, "dispositivoMarca", "Samsung");
  await combo(page, "dispositivoModelo", "Galaxy A10");
  await page.locator("#defeitoRelatado").fill("Não liga");
}
function conferirNova(t) {
  const c = pagar(t.db), os = t.db.ordens_servico.at(-1), linha = os.avarias.servicos_realizados[0];
  ok(c.length === 1, "uma conta só", c);
  ok(c[0]?.user_id === DONO && c[0]?.os_numero === os.numero_os && c[0]?.data === ONTEM && c[0]?.valor === 150, "dono, OS, data e valor certos", c[0]);
  ok(linha.peca_conta_id === c[0]?.id && linha.peca_data_pagamento === ONTEM && !("peca_valor" in linha), "serviço guarda o id e a data, sem peca_valor", linha);
}

const nav = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM_CANAL ? { channel: process.env.CHROMIUM_CANAL } : {}) });
// Cada cena tem o próprio contexto e banco: rodam ao mesmo tempo.
const saidas = await Promise.allSettled(Object.entries(cenas).map(async ([nome, fn]) => {
  const t = await fn(nav);
  ok(t.erros.length === 0, `${nome}: sem erro de página`, t.erros);
}));
saidas.forEach((s, i) => { if (s.status === "rejected") { falhas++; console.log("  ✗", Object.keys(cenas)[i], String(s.reason).slice(0, 900)); } });
for (const [i, c] of nav.contexts().entries()) if (saidas.some((s) => s.status === "rejected")) for (const p of c.pages()) await foto(p, `falha-${i}`).catch(() => {});
await nav.close();
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
