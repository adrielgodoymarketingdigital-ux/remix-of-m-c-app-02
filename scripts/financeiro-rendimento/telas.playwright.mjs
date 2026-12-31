// App REAL (Extrato, Financeiro, Dashboard, Relatorios e fechamento do caixa),
// main x branch, com a rede bloqueada. As funcoes e a tabela do Extrato rodam no
// Postgres local; o resto e um Supabase simulado em memoria. Dados ficticios.
//   PLAYWRIGHT_PATH=... PGLITE_DIR=... URL_MAIN=http://127.0.0.1:8141 URL_BRANCH=http://127.0.0.1:8142 \
//     SAIDA=<pasta> PARTE=numeros|extrato|perfis node scripts/financeiro-rendimento/telas.playwright.mjs
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { criarBanco, D, F, G, MIGRATION } from "./banco-local.mjs";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const { URL_MAIN, URL_BRANCH, SAIDA = "telas-rendimento", PARTE } = process.env;
mkdirSync(SAIDA, { recursive: true });
const AGORA = "2026-12-29T20:00:00.000Z";
const exp = Math.floor(Date.parse(AGORA) / 1000) + 86400;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const EMAIL = { [D]: "loja@exemplo.test", [F]: "func@exemplo.test", [G]: "ger@exemplo.test" };
const sessao = (id) => { const user = { id, email: EMAIL[id], aud: "authenticated", role: "authenticated", email_confirmed_at: "2026-01-01T00:00:00Z", created_at: "2026-01-01T00:00:00Z" };
  return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", exp })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user }; };

let ok = 0; const falhas = [];
const confere = (nome, obtido, esperado = true) => {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) { ok++; console.log(`ok    ${nome}`); }
  else { falhas.push(nome); console.log(`FALHA ${nome}: ${JSON.stringify(obtido)?.slice(0, 900)} != ${JSON.stringify(esperado)?.slice(0, 900)}`); }
};

// ------------------------------------------------------------------ dados
const base = { user_id: D, empresa_id: null, deleted_at: null, cancelada: false };
const venda = (id, dia, o) => ({ ...base, id, data: `${dia}T15:00:00+00:00`, tipo: "produto", quantidade: 1, total: 100, custo_unitario: 40, forma_pagamento: "dinheiro", recebido: true,
  data_recebimento: null, parcela_numero: null, total_parcelas: null, observacoes: null, peca_id: null, grupo_venda: id, valor_desconto_manual: 0, valor_desconto_cupom: 0, valor_troca: null,
  segunda_forma_pagamento: null, valor_segunda_forma: null, funcionario_id: null, produtos: { nome: "Capa", custo: 40, preco: 100 }, dispositivos: null, clientes: null, pecas: null, created_at: `${dia}T15:00:00+00:00`, ...o });
const os = (n, dia, total, custo) => ({ ...base, id: `os${n}`, numero_os: n, status: "entregue", total, forma_pagamento: "pix", data_saida: `${dia}T14:00:00+00:00`, data_caixa: dia, created_at: `${dia}T12:00:00+00:00`,
  segunda_forma_pagamento: null, valor_segunda_forma: null, servico_id: null, servico: null, clientes: { nome: "Cliente" }, avarias: { dados_pagamento: { forma: "pix" }, servicos_realizados: [{ nome: "Tela", custo, preco: total }] } });
const conta = (id, o) => ({ ...base, id, nome: "Conta", descricao: null, categoria: null, os_numero: null, status: "pendente", tipo: "pagar", valor: 50, valor_pago: 0, data: "2026-12-10", data_pagamento: null, recorrente: false, created_at: "2026-12-01T12:00:00+00:00", usa_historico_pagamentos: false, compra_estoque: false, ...o });
const TABELAS = {
  vendas: [venda("v1", "2026-12-29", {}), venda("v2", "2026-12-15", { total: 1500, custo_unitario: 900, forma_pagamento: "credito", tipo: "dispositivo", produtos: null, dispositivos: { marca: "X", modelo: "Y", custo: 900 } }), venda("v3", "2026-11-15", { total: 300 })],
  ordens_servico: [os("1", "2026-12-29", 250, 90), os("2", "2026-12-12", 400, 120), os("3", "2026-11-12", 200, 50)],
  vendas_avulsas: [{ id: "a1", user_id: D, valor: 35, descricao: "Avulsa", forma_pagamento: "dinheiro", created_at: "2026-12-29T16:00:00+00:00", deleted_at: null }],
  servicos_avulsos: [{ ...base, id: "s1", nome: "Limpeza", preco: 60, custo: 5, status: "entregue", created_at: "2026-12-29T16:30:00+00:00" }],
  contas: [conta("c1", { nome: "Aluguel", categoria: "Aluguel", valor: 800, status: "pago", data_pagamento: "2026-12-10" }), conta("c2", { nome: "Taxa", categoria: "Taxa de Cartão", descricao: "Taxa 3% da bandeira VISA sobre R$ 1500", valor: 45, status: "pago", data_pagamento: "2026-12-15", data: "2026-12-15" }),
    conta("c3", { tipo: "receber", nome: "Manual", valor: 120, status: "recebido", data_pagamento: "2026-12-11" }), conta("c4", { tipo: "receber", valor: 70, data: "2026-12-29" })],
  caixas: [{ id: "caixa-1", user_id: D, proprietario_id: D, empresa_id: null, data_abertura: "2026-12-29T11:00:00+00:00", data_fechamento: null, saldo_inicial: 200, saldo_final: null, total_vendas: 0, total_dinheiro: 0, total_pix: 0, total_cartao: 0, total_a_receber: 0, total_servicos: 0, total_devolucoes_troca: 0, observacoes: null, status: "aberto", created_at: "2026-12-29T11:00:00+00:00" }],
  caixa_movimentacoes: [{ id: "m1", caixa_id: "caixa-1", user_id: D, tipo: "sangria", valor: 30, motivo: "troco", created_at: "2026-12-29T17:00:00+00:00" }],
  assinaturas: [{ id: "as", user_id: D, plano_tipo: "profissional_ultra_anual", status: "active", data_inicio: "2026-01-01T00:00:00+00:00", data_fim: "2027-12-31T00:00:00+00:00", data_proxima_cobranca: "2027-12-31T00:00:00+00:00", created_at: "2026-01-01T00:00:00+00:00", updated_at: "2026-01-01T00:00:00+00:00", bloqueado_admin: false }],
  profiles: [{ id: D, user_id: D, nome: "Loja Teste", email: EMAIL[D], celular: "11999999999", idioma: "pt-BR", onboarding_completed: true, created_at: "2026-01-01T00:00:00+00:00" }],
  configuracoes_loja: [{ id: "cfg", user_id: D, nome_loja: "Loja Teste", empresa_id: null }],
  user_onboarding: [{ id: "on", user_id: D, onboarding_completed: true, step_lucro_visualizado: true }],
  loja_funcionarios: [{ id: "fu", funcionario_user_id: F, loja_user_id: D, empresa_id: null, ativo: true, nome: "Func", permissoes: { modulos: { dashboard: true, financeiro: true, relatorios: true }, recursos: {}, dados: {} } }],
};

// ------------------------------------------------------ PostgREST de bolso
const partir = (s) => { const r = []; let n = 0, i = 0; for (let j = 0; j <= s.length; j++) { if (j === s.length || (s[j] === "," && !n)) { r.push(s.slice(i, j)); i = j + 1; } else if (s[j] === "(") n++; else if (s[j] === ")") n--; } return r; };
const cmp = (a, b) => { if (typeof a === "number") return a - Number(b); if (/T/.test(a) || /T/.test(b)) return Date.parse(a) - Date.parse(b); return a < b ? -1 : a > b ? 1 : 0; };
function passa(l, col, exp) {
  if (exp.startsWith("not.")) return !passa(l, col, exp.slice(4));
  const i = exp.indexOf("."), op = exp.slice(0, i), v = exp.slice(i + 1), x = l[col] ?? null;
  if (op === "is") return v === "null" ? x === null : String(x) === v;
  if (x === null) return false;
  if (op === "in") return partir(v.slice(1, -1)).map((s) => s.replace(/^"|"$/g, "")).includes(String(x));
  if (op === "eq") return typeof x === "string" && /T/.test(x) ? cmp(x, v) === 0 : String(x) === v;
  if (op === "neq") return String(x) !== v;
  if (op === "gt") return cmp(x, v) > 0; if (op === "gte") return cmp(x, v) >= 0; if (op === "lt") return cmp(x, v) < 0; if (op === "lte") return cmp(x, v) <= 0;
  if (op === "like" || op === "ilike") return new RegExp(`^${v.replace(/[%*]/g, ".*")}$`, "i").test(x);
  throw new Error(`filtro nao simulado: ${col}=${exp}`);
}
function logico(l, expr) {
  if (expr.startsWith("and(")) return partir(expr.slice(4, -1)).every((e) => logico(l, e));
  if (expr.startsWith("or(")) return partir(expr.slice(3, -1)).some((e) => logico(l, e));
  const i = expr.indexOf("."); return passa(l, expr.slice(0, i), expr.slice(i + 1));
}
const RESERVADOS = ["select", "order", "limit", "offset", "columns", "on_conflict"];
const filtrar = (linhas, q) => { let r = linhas.filter((l) => [...q].every(([k, v]) => RESERVADOS.includes(k) || k.includes(".") || (k === "or" ? partir(v.slice(1, -1)).some((e) => logico(l, e)) : passa(l, k, v))));
  return q.get("limit") ? r.slice(0, Number(q.get("limit"))) : r; };

const nav = await chromium.launch({ channel: process.env.CANAL_NAVEGADOR });
async function abrir(url, rota, { banco, uid = D, lang = "pt-BR", largura = 1366, falhaRpc = false } = {}) {
  const reg = { erros: [], gravou: [], tabelas: new Set(), downloads: [] };
  const ctx = await nav.newContext({ viewport: { width: largura, height: largura < 500 ? 812 : 900 }, timezoneId: "America/Sao_Paulo", locale: lang, serviceWorkers: "block", isMobile: largura < 500, hasTouch: largura < 500, acceptDownloads: true });
  await ctx.addInitScript((s) => { localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s)); }, sessao(uid));
  await ctx.route("**/*", async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method();
    if (u.hostname === "127.0.0.1" || ["data:", "blob:"].includes(u.protocol)) return r.continue();
    if (!u.hostname.endsWith(".supabase.co")) return r.abort();
    if (u.pathname.startsWith("/auth/v1/user")) return r.fulfill({ json: sessao(uid).user });
    if (u.pathname.startsWith("/auth/v1/")) return r.fulfill({ json: sessao(uid) });
    if (!u.pathname.startsWith("/rest/v1/")) return r.fulfill({ json: {} });
    const nome = u.pathname.split("/").pop(), objeto = (req.headers().accept ?? "").includes("vnd.pgrst.object");
    const responde = (l, status = 200) => objeto ? (l.length ? r.fulfill({ status, json: l[0] }) : r.fulfill({ status: 406, json: { code: "PGRST116", message: "0 rows", details: "The result contains 0 rows" } })) : r.fulfill({ status, json: l, headers: { "content-range": `0-${l.length}/${l.length}`, "access-control-expose-headers": "content-range" } });
    if (u.pathname.includes("/rpc/")) {
      if (nome === "agora_servidor") return r.fulfill({ json: AGORA });
      if (!/^fn_(extrato|aplicacoes)/.test(nome)) return r.fulfill({ json: nome.startsWith("is_") || nome.startsWith("has_") ? false : null });
      if (falhaRpc && nome === "fn_aplicacoes_resumo") return r.fulfill({ status: 500, json: { code: "57014", message: "timeout" } });
      const a = req.postDataJSON() ?? {}, ks = Object.keys(a);
      try { return r.fulfill({ json: (await banco.como(uid, `SELECT to_jsonb(x) j FROM public.${nome}(${ks.map((k, i) => `${k} => $${i + 1}`).join(",")}) x`, Object.values(a))).map((l) => l.j) }); }
      catch (e) { return r.fulfill({ status: e.code === "42883" ? 404 : 400, json: { code: e.code === "42883" ? "PGRST202" : e.code, message: e.message } }); }
    }
    if (nome === "extrato_lancamentos_manuais") {
      reg.tabelas.add(nome);
      try {
        if (m === "GET") return responde(filtrar((await banco.como(uid, "SELECT to_jsonb(x) j FROM extrato_lancamentos_manuais x")).map((l) => l.j), u.searchParams));
        const id = u.searchParams.get("id")?.slice(3), c = m === "DELETE" ? null : req.postDataJSON();
        reg.gravou.push({ m, c });
        if (m === "DELETE") return responde((await banco.como(uid, "DELETE FROM extrato_lancamentos_manuais WHERE id = $1 RETURNING to_jsonb(extrato_lancamentos_manuais) j", [id])).map((l) => l.j));
        const ks = Object.keys(c), vs = Object.values(c);
        const sql = m === "POST" ? `INSERT INTO extrato_lancamentos_manuais (${ks}) VALUES (${ks.map((_, i) => `$${i + 1}`)}) RETURNING id` : `UPDATE extrato_lancamentos_manuais SET ${ks.map((k, i) => `${k} = $${i + 1}`)} WHERE id = $${ks.length + 1} RETURNING id`;
        return responde(await banco.como(uid, sql, m === "POST" ? vs : [...vs, id]), m === "POST" ? 201 : 200);
      } catch (e) { return r.fulfill({ status: 400, json: { code: e.code, message: e.message } }); }
    }
    if (m === "PATCH" && nome === "caixas") { reg.gravou.push({ m, c: req.postDataJSON() }); return r.fulfill({ json: [{ id: "caixa-1" }] }); }
    if (m !== "GET" && m !== "HEAD") return r.fulfill({ status: 201, json: objeto ? {} : [] });
    let linhas = TABELAS[nome] ?? [];
    if (nome === "profiles") linhas = linhas.map((p) => ({ ...p, idioma: lang }));
    // O espanhol hoje so vale para admin do MecApp.
    if (nome === "user_roles" && lang === "es") linhas = [{ id: "ur", user_id: uid, role: "admin" }];
    if (nome === "empresa_usuarios" && uid === G) linhas = [{ gerente_id: G, proprietario_id: D, empresa_id: "aaaaaaaa-0000-4000-8000-000000000002" }];
    return responde(filtrar(linhas, u.searchParams));
  });
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => reg.erros.push(e.message));
  pg.on("download", (d) => reg.downloads.push(d));
  await pg.clock.setFixedTime(new Date(AGORA));
  await pg.goto(url + rota, { waitUntil: "domcontentloaded" });
  return { pg, reg, fechar: () => ctx.close() };
}
/** Espera o texto da tela parar de mudar. */
async function assentar(pg, seletor = "main") {
  await pg.locator(seletor).first().waitFor({ timeout: 45000 });
  let antes = "", iguais = 0;
  for (let i = 0; i < 60 && iguais < 4; i++) {
    const t = await pg.locator(seletor).first().innerText().catch(() => "");
    iguais = t === antes && t.length > 40 && !/carregando/i.test(t) ? iguais + 1 : 0; antes = t; await pg.waitForTimeout(250);
  }
  return antes;
}
const semBloco = async (pg, s) => { await pg.evaluate((q) => document.querySelectorAll(q).forEach((e) => e.remove()), s); };
const texto = async (pg) => (await pg.locator("main").first().innerText()).replace(/\s+/g, " ").trim();
const pdfTexto = async (d) => [...readFileSync(await d.path()).toString("latin1").matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1]);
const novoBanco = async (migrado, lancamentos = false) => {
  const b = await criarBanco({ massa: false });
  await b.db.query("INSERT INTO extrato_lancamentos_manuais (user_id,tipo,valor,motivo,data) VALUES ($1,'entrada',10000,'Saldo inicial','2026-12-01')", [D]);
  if (migrado) await b.db.exec(MIGRATION);
  if (lancamentos) await b.db.exec(`INSERT INTO extrato_lancamentos_manuais (user_id,tipo,valor,data,natureza,conta_no_saldo,periodo_inicio,periodo_fim,motivo) VALUES
    ('${D}','saida',3000,'2026-12-20','aplicacao',true,NULL,NULL,'Banco X'),('${D}','entrada',25,'2026-12-28','rendimento',false,'2026-12-01','2026-12-31',NULL),
    ('${D}','entrada',12,'2026-12-29','rendimento',true,'2026-12-29','2026-12-29',NULL),('${D}','saida',900,'2026-12-29','retirada',true,NULL,NULL,'casa'),('${D}','entrada',400,'2026-12-29','resgate',true,NULL,NULL,NULL)`);
  return b;
};
// O atalho do Relatório do dia saiu do Dashboard: fica fora da comparação dos dois lados.
const ATALHO = '[data-testid="atalho-relatorio-do-dia"]';
const BLOCO = "[data-movimentos-financeiros]", PAINEL = "[data-painel-aplicacoes]";

// ---------------------------------------------------------------- numeros
async function numeros() {
  const cenarios = { main: [URL_MAIN, await novoBanco(false)], "antes do SQL": [URL_BRANCH, await novoBanco(false)], "depois do SQL, sem lancamentos": [URL_BRANCH, await novoBanco(true)], "depois do SQL, com lancamentos": [URL_BRANCH, await novoBanco(true, true)] };
  const medir = async ([url, banco]) => {
    const r = {};
    await Promise.all([
      (async () => { const x = await abrir(url, "/dashboard", { banco }); await assentar(x.pg); r.atalhoNoDashboard = await x.pg.locator(ATALHO).count(); await semBloco(x.pg, ATALHO); r.dashboard = await texto(x.pg); r.leuExtratoNoDashboard = x.reg.tabelas.size; r.erros = x.reg.erros; await x.fechar(); })(),
      (async () => { const x = await abrir(url, "/financeiro", { banco }); await assentar(x.pg); // A secao de lucros carrega uma vez ao montar; reaplica o filtro como a pessoa faria.
        await x.pg.getByRole("button", { name: "Este mês", exact: true }).last().click();
        await x.pg.waitForFunction(() => { const v = /Total Faturado\s*R\$\s*([\d.,]+)/.exec(document.querySelector("main").innerText)?.[1]; return v && v !== "0,00"; }, null, { timeout: 30000 }); await assentar(x.pg);
        r.bloco = (await x.pg.locator(BLOCO).count()) ? (await x.pg.locator(BLOCO).innerText()).replace(/\s+/g, " ") : null; await semBloco(x.pg, BLOCO); r.financeiro = await texto(x.pg);
        await x.pg.getByRole("button", { name: "Exportar PDF" }).click(); await x.pg.getByRole("button", { name: "Gerar PDF" }).click();
        for (let i = 0; i < 60 && !x.reg.downloads.length; i++) await x.pg.waitForTimeout(200); r.pdf = await pdfTexto(x.reg.downloads[0]); await x.fechar(); })(),
      (async () => { const x = await abrir(url, "/relatorios", { banco }); await assentar(x.pg); await x.pg.waitForTimeout(500); await x.pg.locator("main").evaluate((m) => { let e = [...m.querySelectorAll("*")].find((n) => !n.children.length && n.textContent.trim() === "Relatório Financeiro (DRE)"); while (!e.querySelector("button") && e.tagName !== "BUTTON") e = e.parentElement; (e.tagName === "BUTTON" ? e : e.querySelector("button")).click(); }); for (let i = 0; i < 60 && !x.reg.downloads.length; i++) await x.pg.waitForTimeout(200); r.dre = await pdfTexto(x.reg.downloads[0]); await x.fechar(); })(),
      (async () => { const x = await abrir(url, "/dev/caixa-abertura.html?tela=fechamento&lang=pt-BR", { banco }); await x.pg.waitForFunction(() => document.title.startsWith("gaveta") && document.querySelector("#saldo-contado") && !document.querySelector("#saldo-contado").disabled, null, { timeout: 45000 });
        r.gaveta = await x.pg.title(); r.fechamento = (await x.pg.locator('[role="dialog"]').innerText()).replace(/\s+/g, " "); r.leuExtratoNoCaixa = x.reg.tabelas.size; await x.fechar(); })(),
    ]);
    return r;
  };
  const res = Object.fromEntries(await Promise.all(Object.entries(cenarios).map(async ([n, c]) => [n, await medir(c)])));
  const M = res.main;
  const pega = (s, re) => re.exec(s)?.[1];
  console.log("      main:", JSON.stringify({ gaveta: M.gaveta, tela: pega(M.financeiro, /(Total Faturado.*?Margem de Lucro\s[\d.,]+%)/), dashboard: M.dashboard.slice(0, 700), dre: M.dre.slice(0, 45), fechamento: M.fechamento.slice(0, 300) }));
  const plano = (l) => l.join(" ");
  confere("main: telas com valores de verdade (faturado 2.465, lucro liquido 510, DRE certo)", [/Total Faturado R\$\s2\.465,00/.test(M.financeiro), /Lucro Líquido R\$\s510,00/.test(M.financeiro), M.dashboard.length > 200, M.gaveta, /2\.465,00/.test(plano(M.pdf)), /DRE|FINANCEIRO/i.test(plano(M.dre)) && /Lucro L/i.test(plano(M.dre))], [true, true, true, "gaveta 305", true, true]);
  for (const n of Object.keys(cenarios).slice(1)) {
    const r = res[n], com = n.includes("com");
    confere(`${n}: Dashboard identico a main`, r.dashboard, M.dashboard);
    confere(`${n}: Dashboard sem o atalho do Relatorio do dia`, r.atalhoNoDashboard, 0);
    confere(`${n}: Financeiro (faturado, lucro, margem, contas) identico a main`, r.financeiro, M.financeiro);
    confere(`${n}: fechamento do caixa e gaveta identicos a main`, [r.fechamento, r.gaveta], [M.fechamento, M.gaveta]);
    // Rodape e numero de pagina saem da conta: o bloco pode empurrar o resto para outra pagina.
    const semRodape = (p) => p.filter((x) => !/^(Gerado em|Página \d|Loja Teste$)/.test(x));
    const sem = (t) => { const p = semRodape(t), i = p.findIndex((x) => x.startsWith("Movimentos financeiros")); return i < 0 ? [p, null] : [[...p.slice(0, i), ...p.slice(i + 11)], p.slice(i, i + 11)]; };
    for (const k of ["pdf", "dre"]) {
      const [resto, bloco] = sem(r[k]);
      confere(`${n}: PDF ${k} ${com ? "= main + bloco a parte" : "identico a main"}`, com ? resto : r[k], com ? semRodape(M[k]) : M[k]);
      confere(`${n}: bloco no PDF ${k}`, bloco ? bloco.filter((x) => /\d/.test(x)).map((x) => x.replace(/[^\d.,]/g, "")) : null, com ? ["37,00", "3.000,00", "400,00", "900,00"] : null);
    }
    confere(`${n}: bloco na tela`, r.bloco === null ? null : r.bloco.match(/[\d.]+,\d\d/g), com ? ["37,00", "3.000,00", "400,00", "900,00"] : null);
    confere(`${n}: Dashboard e caixa nao leem a tabela; sem erro de JS`, [r.leuExtratoNoDashboard, r.leuExtratoNoCaixa, r.erros], [0, 0, []]);
  }
}

// ---------------------------------------------------------------- extrato
const cartoes = async (pg) => pg.evaluate(() => { const v = (r) => [...document.querySelectorAll("main section")].find((s) => s.innerText.trim().startsWith(r) || s.querySelector("p,span")?.innerText.trim() === r)?.innerText.match(/-?R\$\s?-?[\d.]+,\d\d|-?[\d.]+,\d\d/)?.[0].replace(/[^\d,.-]/g, ""); return { saldo: v("Saldo Atual"), entradas: v("Entradas"), saidas: v("Saídas") }; });
const doPainel = (pg, c) => pg.locator(`${PAINEL} [data-valor="${c}"]`).innerText().then((t) => t.replace(/[^\d,.-]/g, ""));
const eventos = (pg) => pg.locator("[data-evento]").evaluateAll((l) => l.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
const salvar = async (pg) => { await pg.getByRole("dialog").getByRole("button", { name: "Salvar" }).click(); await pg.getByRole("dialog").waitFor({ state: "detached" }); await pg.waitForTimeout(700); };
async function fluxo() {
  const banco = await novoBanco(true);
  const { pg, reg, fechar } = await abrir(URL_BRANCH, "/extrato", { banco }); await assentar(pg);
  await pg.locator(PAINEL).getByText("Saldo aplicado").waitFor();
  confere("inicio: Extrato 10.000,00 e aplicado 0,00", [(await cartoes(pg)).saldo, await doPainel(pg, "saldoAplicado")], ["10.000,00", "0,00"]);
  const abre = (n) => pg.locator(PAINEL).getByRole("button", { name: n, exact: true }).click();
  await abre("Aplicar"); await pg.fill("#movimento-valor", "3.000,00"); await pg.fill("#movimento-motivo", "Banco X"); await salvar(pg);
  await abre("Lançar rendimento");
  confere("rendimento: mes sugerido e dezembro de 2026; data = hoje", [await pg.getByRole("button", { name: "Mês" }).getAttribute("aria-pressed"), await pg.getByRole("combobox", { name: "Mês" }).innerText(), await pg.getByRole("combobox", { name: "Ano" }).innerText(), await pg.inputValue("#movimento-data")], ["true", "dezembro", "2026", "2026-12-29"]);
  await pg.fill("#movimento-valor", "25"); confere("rendimento sem dizer onde ficou: Salvar desligado", await pg.getByRole("button", { name: "Salvar" }).isDisabled());
  confere("rendimento sem a chave Contar no saldo", await pg.getByRole("dialog").getByRole("switch").count(), 0);
  await pg.getByRole("radio", { name: "Na aplicação" }).click(); await pg.screenshot({ path: `${SAIDA}/rendimento-1366.png` }); await salvar(pg);
  confere("EXEMPLO: Extrato 7.000,00, aplicado 3.025,00, rendimento 25,00", [(await cartoes(pg)).saldo, await doPainel(pg, "saldoAplicado"), await doPainel(pg, "rendimentoAcumulado")], ["7.000,00", "3.025,00", "25,00"]);
  confere("lista: rotulos do dono", (await eventos(pg)).slice(0, 2).sort(), ["Aplicação: Banco X Movimento do dono − R$ 3.000,00", "Rendimento de 01/12/2026 a 31/12/2026 Movimento do dono Ficou na aplicação + R$ 25,00"]);
  confere("historico: 1 linha", (await pg.locator(`${PAINEL} tbody tr`).allInnerTexts()).map((t) => t.replace(/\s+/g, " ").replace(/^.*?R\$/, "R$")), ["R$ 3.000,00 R$ 0,00 R$ 25,00 R$ 3.025,00"]);
  await abre("Lançar rendimento"); await pg.getByText("Já existe um rendimento lançado").waitFor(); ok++; console.log("ok    aviso de rendimento repetido");
  await pg.getByRole("combobox", { name: "Mês" }).click(); await pg.getByRole("option", { name: "novembro" }).click();
  await pg.waitForFunction(() => document.querySelector("#movimento-data")?.value !== "2026-12-29", null, { timeout: 5000 }).catch(() => {}); await pg.getByText("Já existe um rendimento").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  confere("novembro: aviso some e a data vai para 30/11", [await pg.getByText("Já existe um rendimento").count(), await pg.inputValue("#movimento-data")], [0, "2026-11-30"]);
  await pg.getByRole("button", { name: "Cancelar" }).click();
  await abre("Resgatar"); await pg.fill("#movimento-valor", "3025,00"); confere("resgate igual ao saldo: sem aviso", await pg.getByText("O resgate é maior").count(), 0);
  await pg.fill("#movimento-valor", "3025,01"); confere("resgate maior: avisa e deixa salvar", [await pg.getByText("O resgate é maior que o saldo aplicado").count(), await pg.getByRole("button", { name: "Salvar" }).isEnabled()], [1, true]);
  await pg.fill("#movimento-valor", "500"); await salvar(pg);
  confere("resgate 500: Extrato 7.500,00, aplicado 2.525,00", [(await cartoes(pg)).saldo, await doPainel(pg, "saldoAplicado")], ["7.500,00", "2.525,00"]);
  await abre("Registrar retirada"); await pg.fill("#movimento-valor", "900"); await pg.getByRole("switch").click(); await salvar(pg);
  confere("retirada ja fora do saldo: nada muda", [(await cartoes(pg)).saldo, await doPainel(pg, "saldoAplicado")], ["7.500,00", "2.525,00"]);
  // edicao
  const menu = async (t, item) => { await pg.locator("[data-sonner-toast]").waitFor({ state: "detached", timeout: 4000 }).catch(() => pg.evaluate(() => document.querySelectorAll("[data-sonner-toast]").forEach((e) => { e.style.display = "none"; }))); await pg.getByRole("button", { name: `Mais ações de "${t}"` }).click(); await pg.getByRole("menuitem", { name: item }).click(); };
  await menu("Rendimento de 01/12/2026 a 31/12/2026", "Editar lançamento"); await pg.locator("#movimento-valor").waitFor();
  confere("editar rendimento: preenchido, sem chave, sem aviso de repetido", [await pg.inputValue("#movimento-valor"), await pg.getByRole("dialog").getByRole("switch").count(), await pg.getByRole("dialog").getByText("Contar no saldo").count(), await pg.getByRole("radio", { name: "Na aplicação" }).isChecked(), await pg.getByText("Já existe um rendimento").count()], ["25,00", 0, 0, true, 0]);
  await pg.getByRole("radio", { name: "Na conta da loja" }).click(); await salvar(pg);
  confere("rendimento passou para a conta: Extrato 7.525,00, aplicado 2.500,00", [(await cartoes(pg)).saldo, await doPainel(pg, "saldoAplicado"), await doPainel(pg, "rendimentoAcumulado")], ["7.525,00", "2.500,00", "25,00"]);
  await menu("Resgate", "Excluir lançamento"); await pg.getByRole("button", { name: "Excluir" }).click(); await pg.waitForTimeout(900);
  confere("excluir o resgate: volta", [(await cartoes(pg)).saldo, await doPainel(pg, "saldoAplicado")], ["7.025,00", "3.000,00"]);
  await menu("Saldo inicial", "Editar lançamento"); confere("lancamento manual: edicao de sempre, com a chave", [await pg.getByText("Contar no saldo e nos relatórios").count(), await pg.getByRole("switch", { name: "Contar no saldo e nos relatórios" }).count()], [1, 1]);
  await pg.getByRole("button", { name: "Cancelar" }).click();
  await pg.screenshot({ path: `${SAIDA}/extrato-1366.png`, fullPage: true }); confere("sem erro de JS", reg.erros, []); await fechar();
}
async function semSql() {
  const banco = await novoBanco(false), m = await abrir(URL_MAIN, "/extrato", { banco }), b = await abrir(URL_BRANCH, "/extrato", { banco });
  await Promise.all([assentar(m.pg), assentar(b.pg)]); await b.pg.getByText("Este recurso ainda está sendo ativado").waitFor();
  const btn = b.pg.locator(PAINEL).getByRole("button"); confere("antes do SQL: 4 botoes desligados com aviso", [await btn.count(), await btn.evaluateAll((l) => l.every((x) => x.disabled))], [4, true]);
  await b.pg.screenshot({ path: `${SAIDA}/antes-do-sql.png` }); await b.pg.getByRole("button", { name: "Lançar entrada/saída" }).click(); await b.pg.fill("#lancamento-valor", "50"); await b.pg.getByRole("button", { name: "Lançar entrada", exact: true }).click(); await b.pg.waitForTimeout(900);
  confere("antes do SQL: lancamento manual grava as mesmas colunas de sempre", Object.keys(b.reg.gravou[0].c), ["user_id", "empresa_id", "tipo", "valor", "motivo", "data", "categoria", "conta_no_saldo"]);
  confere("antes do SQL: saldo 10.050,00", (await cartoes(b.pg)).saldo, "10.050,00"); await m.pg.reload(); await assentar(m.pg); await assentar(b.pg); await semBloco(b.pg, PAINEL);
  confere("antes do SQL: resto do Extrato identico a main", await texto(b.pg), await texto(m.pg)); confere("antes do SQL: sem erro de JS", b.reg.erros, []); await m.fechar(); await b.fechar();
}
// ---------------------------------------------------------------- perfis
async function perfis() {
  const banco = await novoBanco(true, true);
  const cenas = [
    async () => { const x = await abrir(URL_BRANCH, "/extrato", { banco, uid: F }); await assentar(x.pg); const l = await eventos(x.pg);
      confere("funcionario: sem painel", await x.pg.locator(PAINEL).count(), 0);
      confere("funcionario: 5 linhas neutras", l.filter((t) => t.startsWith("Movimento financeiro do dono Movimento financeiro")).length, 5);
      confere("funcionario: nenhuma palavra que revele o tipo", /retirada|aplica|resgat|rendimento|Banco X|casa/i.test(await texto(x.pg)), false);
      confere("funcionario: menu so no lancamento manual", await x.pg.getByRole("button", { name: /^Mais ações/ }).count(), 1);
      confere("funcionario: mesmo Saldo", (await cartoes(x.pg)).saldo, "6.512,00"); await x.pg.screenshot({ path: `${SAIDA}/funcionario.png`, fullPage: true }); await x.fechar(); },
    async () => { const x = await abrir(URL_BRANCH, "/financeiro", { banco, uid: F }); await assentar(x.pg); confere("funcionario: Financeiro sem o bloco", await x.pg.locator(BLOCO).count(), 0); await x.fechar(); },
    async () => { const x = await abrir(URL_BRANCH, "/extrato", { banco, falhaRpc: true }); await assentar(x.pg); confere("falha ao carregar: erro com Tentar de novo e botoes desligados; lista segue", [await x.pg.getByRole("button", { name: "Tentar de novo" }).count(), await x.pg.getByRole("button", { name: "Aplicar" }).isDisabled(), (await eventos(x.pg)).length], [1, true, 6]); await x.fechar(); },
    ...["pt-BR", "es"].map((lang) => async () => { const x = await abrir(URL_BRANCH, "/extrato", { banco, lang, largura: 375 }); await assentar(x.pg);
      await x.pg.locator("[data-cartao-mes]").first().waitFor(); const es = lang === "es";
      confere(`375px ${lang}: sem rolagem lateral, 1 cartao, tabela escondida`, [await x.pg.evaluate(() => document.documentElement.scrollWidth <= 375), await x.pg.locator("[data-cartao-mes]").count(), await x.pg.locator(`${PAINEL} table`).isVisible()], [true, 1, false]);
      confere(`375px ${lang}: titulo`, await x.pg.locator("#titulo-aplicacoes").innerText(), es ? "Inversiones" : "Aplicações");
      const fora = await x.pg.locator(PAINEL).evaluate((p) => [...p.querySelectorAll("button, dd, dt, p")].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > 375)).map((e) => e.innerText)); confere(`375px ${lang}: nada cortado no painel`, fora, []);
      await x.pg.locator(PAINEL).screenshot({ path: `${SAIDA}/painel-375-${lang}.png` });
      await x.pg.locator(PAINEL).getByRole("button", { name: es ? "Registrar rendimiento" : "Lançar rendimento" }).click(); await x.pg.getByRole("button", { name: es ? "Periodo" : "Período" }).click();
      const d = await x.pg.getByRole("dialog").boundingBox(); confere(`375px ${lang}: dialogo cabe`, [d.x >= 0, d.x + d.width <= 375, d.height <= 812, await x.pg.getByRole("dialog").evaluate((e) => e.scrollWidth <= e.clientWidth)], [true, true, true, true]);
      await x.pg.waitForTimeout(300); await x.pg.screenshot({ path: `${SAIDA}/dialogo-375-${lang}.png` }); 
      const tocaveis = []; for (const n of es ? ["Guardar", "Cancelar"] : ["Salvar", "Cancelar"]) { const bt = x.pg.getByRole("dialog").getByRole("button", { name: n, exact: true }); await bt.scrollIntoViewIfNeeded({ timeout: 5000 }); tocaveis.push(await bt.evaluate((e) => { const q = e.getBoundingClientRect(), y = q.bottom - 4; return q.bottom <= innerHeight && (e.disabled || e.contains(document.elementFromPoint(q.x + q.width / 2, y))); })); }
      confere(`375px ${lang}: Salvar e Cancelar alcancaveis`, tocaveis, [true, true]);
      confere(`375px ${lang}: sem erro de JS`, x.reg.erros, []); await x.fechar(); }),
  ];
  await Promise.all(cenas.map((c) => c()));
}
try {
  const partes = { numeros, extrato: () => Promise.all([fluxo(), semSql()]), perfis };
  for (const [n, f] of Object.entries(partes)) if (!PARTE || PARTE === n) await f();
} catch (e) { falhas.push("excecao"); console.log("FALHA excecao:", e.message.slice(0, 1500), e.stack?.match(/telas\.playwright\.mjs:\d+/g)?.slice(0, 3)); }
await Promise.race([nav.close(), new Promise((r) => setTimeout(r, 3000))]);
console.log(`\n${ok} ok, ${falhas.length} falhas`);
process.exit(falhas.length ? 1 : 0);
