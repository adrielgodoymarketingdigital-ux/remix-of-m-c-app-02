// Fiscal 9: nota de produtos no PDV e em Vendas, com as telas REAIS (dev/pdv-nota.html).
// Supabase e Edge Functions simulados aqui; rede externa bloqueada: nada chega ao emissor.
//
//   npx vite --port 8273 --strictPort --host 127.0.0.1    (nesta árvore)
//   npx vite --port 8274 --strictPort --host 127.0.0.1    (cópia da origin/main com dev/pdv-nota.html e src/dev/pdvNota)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-fiscal/pdv-nota-9.playwright.mjs <pasta-saida>
// ROTEIROS=fechar,regressao roda só esses (nomes no fim do arquivo). "regressao" precisa da 8274.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-pdv-nota");
mkdirSync(SAIDA, { recursive: true });
const AGORA = "2027-01-06T17:00:00Z";
const DONO = "00000000-0000-4000-8000-0000000000aa";
const ID = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
let falhas = 0, feitos = 0;
const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });

const produto = (n, nome, preco, extra = {}) => ({ id: ID(n), nome, user_id: DONO, sku: `S${n}`, quantidade: 10, custo: 5, preco, lucro: 1, fotos: [], empresa_id: null, deleted_at: null, created_at: "2026-01-10T12:00:00Z", ncm: "39199090", cest: null, unidade: "UN", perfil_tributario_id: "p1", tem_nota_entrada: true, ...extra });
const venda = (grupo, extra = {}) => ({ id: `v-${grupo}-${extra.produto_id ?? "1"}`, user_id: DONO, tipo: "produto", produto_id: ID(1), peca_id: null, dispositivo_id: null, cliente_id: null, funcionario_id: null, quantidade: 1, total: 40, custo_unitario: 5, valor_desconto_manual: 0, valor_desconto_cupom: 0, valor_troca: null, parcela_numero: null, total_parcelas: null, grupo_venda: grupo, numero_venda: grupo.slice(-3), forma_pagamento: "pix", segunda_forma_pagamento: null, valor_segunda_forma: null, recebido: true, cancelada: false, deleted_at: null, empresa_id: null, observacoes: "Película 3D", data: "2027-01-06T12:00:00Z", clientes: null, produtos: { nome: "Película 3D" }, ...extra });
const nota = (origem_id, status, extra = {}) => ({ id: `n-${origem_id}`, origem: "venda", origem_id, tipo: "nfce", ambiente: "homologacao", status, tentativa: 1, numero: status === "autorizada" ? "100" : null, motivo_erro: null, incerto: false, xml_url: null, pdf_url: null, created_at: "2027-01-06T12:01:00Z", motivo_cancelamento: null, cancelada_em: null, cancelamento_solicitado_em: null, ...extra });
const producaoPronta = { decisao: "liberada", csc_salvo: true, csc_enviado: true, nfce_serie: "1", nfce_proximo: 100, nfe_serie: "1", nfe_proximo: 50 };

const comparavel = (x) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? new Date(x).getTime() : x);
/** PostgREST mínimo: eq, in, is, gte/lte, order e página. Operador não simulado = passa. */
function consultar(tabela, params) {
  let r = tabela;
  for (const [k, val] of params) {
    if (["select", "order", "offset", "limit", "columns", "on_conflict", "or"].includes(k) || k.includes(".")) continue;
    const m = val.match(/^(\w+)\.(.*)$/s); if (!m) continue;
    const alvo = m[2].replace(/^"|"$/g, "");
    const f = {
      eq: (x) => String(x) === alvo, is: (x) => (alvo === "null" ? x == null : x === (alvo === "true")),
      in: (x) => alvo.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/"/g, "")).includes(String(x)),
      gte: (x) => comparavel(x) >= comparavel(alvo), lte: (x) => comparavel(x) <= comparavel(alvo),
    }[m[1]];
    if (f) r = r.filter((l) => f(l[k]));
  }
  for (const o of (params.get("order") ?? "").split(",").filter(Boolean).reverse()) {
    const [col, dir] = o.split(".");
    r = [...r].sort((a, b) => (comparavel(a[col]) > comparavel(b[col]) ? 1 : comparavel(a[col]) < comparavel(b[col]) ? -1 : 0) * (dir === "desc" ? -1 : 1));
  }
  const de = Number(params.get("offset") ?? 0);
  return r.slice(de, de + Number(params.get("limit") ?? 1000));
}

async function abrir({ largura = 1280, tema = "claro", idioma = "pt", porta = 8273 }, tela, inicial = {}) {
  const user = { id: DONO, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.parse(AGORA) / 1000) + 30 * 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: DONO, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const e = {
    fiscal: true, ambiente: "homologacao", producao: { ...producaoPronta }, aceite: true, limite: false, pdv: "perguntar", certificado: "valido",
    vendas: [], notas: [], autorizaDepoisDe: 1, consultas: 0, recusa: {}, chamadas: [], ...inicial,
  };
  const tabelas = {
    produtos: [produto(1, "Película 3D de vidro temperado", 40), produto(2, "Capinha Silicone", 25), produto(3, "Cabo sem cadastro fiscal", 20, { ncm: null, perfil_tributario_id: null })],
    clientes: [
      { id: "c1", nome: "Maria Teste", cpf: "52998224725", cnpj: null, telefone: "11999990000", user_id: DONO, deleted_at: null, created_at: "2026-01-01T00:00:00Z" },
      { id: "c2", nome: "Empresa Teste Ltda", cpf: null, cnpj: "11222333000181", telefone: "11999990001", endereco: "Rua A", numero: "10", bairro: "Centro", cidade: "São Paulo", estado: "SP", cep: "01001000", inscricao_estadual: null, user_id: DONO, deleted_at: null, created_at: "2026-01-01T00:00:00Z" },
    ],
    caixas: [{ id: "cx1", proprietario_id: DONO, status: "aberto", data_abertura: "2027-01-06T11:00:00Z", valor_abertura: 100, empresa_id: null, user_id: DONO }],
    fiscal_perfis_tributarios: [{ id: "p1", user_id: null, ativo: true, validado_em: "2027-01-01", confirmado_em: null, regime_tributario: "simples_nacional", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", aliquota_credito_sn: null, uf: "SP", tipo_item: "produto" }],
    configuracoes_loja: [{ id: "cl", user_id: DONO, empresa_id: null, nome_loja: "Loja Teste", inscricao_estadual: "110042490114", estado: "SP", cnpj: "11222333000181" }],
    profiles: [{ id: DONO, nome: "Loja Teste", user_id: DONO }],
    assinaturas: [{ id: "a", user_id: DONO, plano_tipo: "profissional_mensal", status: "active", data_inicio: "2026-01-01T00:00:00Z", data_fim: null, created_at: "2026-01-01T00:00:00Z" }],
  };
  const config = () => ({ id: "cfg", user_id: DONO, empresa_id: null, ambiente: e.ambiente, spedy_company_id: "e", regime_tributario: "simples_nacional", serie_nfce: "1", serie_nfe: "1", certificado_status: e.certificado, certificado_validade: "2030-01-01", pdv_ao_fechar: e.pdv });
  const rpcs = {
    fiscal_meu_acesso: () => e.fiscal, fiscal_csc_configurado: () => true,
    fiscal_minha_producao_produtos: () => [e.producao],
    fiscal_minha_producao: () => [{ estado: "ativa", situacao: "liberada_admin", certificado_status: "valido", certificado_validade: "2030-01-01" }],
    fiscal_meu_uso_v2: () => [{ usadas: e.limite ? 10 : 1, limite: 10, sem_limite: false }],
    fiscal_meu_aceite_termos: () => (e.aceite ? [{ versao: e.versaoTermos, hash_sha256: e.hashTermos, aceito_em: "2027-01-05T12:00:00Z" }] : []),
  };
  const funcoes = {
    "fiscal-produtos-emitir": (c) => { const n = nota(c.grupo_venda, "processando", { ambiente: e.ambiente, tentativa: e.notas.length + 1, id: `n${e.notas.length + 1}` }); e.notas.push(n); return { nota: n }; },
    "fiscal-produtos-consultar": (c) => {
      const n = e.notas.find((x) => x.id === c.nota_id); e.consultas++;
      if (n.motivo_cancelamento) Object.assign(n, { status: "cancelada", cancelada_em: "2027-01-06T17:00:00Z" });
      else if (e.consultas >= e.autorizaDepoisDe) Object.assign(n, e.rejeita ? { status: "rejeitada", motivo_erro: e.rejeita } : { status: "autorizada", numero: "100", xml_url: "u/n.xml", pdf_url: "u/n.pdf" });
      return { nota: n };
    },
    "fiscal-produtos-cancelar": (c) => { const n = e.notas.find((x) => x.id === c.nota_id); Object.assign(n, { motivo_cancelamento: c.motivo, cancelamento_solicitado_em: AGORA }); return { nota: n, cancelamento: "aguardando" }; },
    "fiscal-config-salvar": (c) => { e.pdv = c.pdv_ao_fechar; return { config: config() }; },
  };
  const celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: celular ? 740 : 900 }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => { localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s)); localStorage.setItem("mec_tutorial_completed", "true"); }, sessao);
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (metodo === "OPTIONS") return rota.fulfill({ status: 204, headers });
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: user, headers });
    if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ json: sessao, headers });
    const nome = url.pathname.split("/").pop();
    const corpo = metodo === "GET" || metodo === "HEAD" ? null : (() => { try { return req.postDataJSON(); } catch { return null; } })();
    const tipo = url.pathname.includes("/functions/v1/") ? "funcao" : url.pathname.includes("/rpc/") ? "rpc" : metodo;
    e.chamadas.push({ tipo, nome, corpo, busca: decodeURIComponent(url.search) });
    if (tipo === "funcao") {
      const recusa = e.recusa[nome];
      if (recusa) return rota.fulfill({ status: 400, json: { error: recusa }, headers });
      return rota.fulfill({ json: funcoes[nome]?.(corpo) ?? {}, headers });
    }
    if (tipo === "rpc") return rota.fulfill({ json: rpcs[nome]?.(corpo) ?? null, headers });
    const unico = (req.headers().accept ?? "").includes("vnd.pgrst.object");
    if (metodo === "POST" && nome === "vendas") {
      const [l] = [corpo].flat();
      const gravada = { ...venda(l.grupo_venda), ...l, id: `v${e.vendas.length + 1}`, numero_venda: "000321", data: AGORA };
      e.vendas.push(gravada);
      return rota.fulfill({ status: 201, json: unico ? gravada : [gravada], headers });
    }
    if (metodo !== "GET" && metodo !== "HEAD") return rota.fulfill({ status: metodo === "POST" ? 201 : 200, json: unico ? {} : [], headers });
    const fonte = nome === "vendas" ? e.vendas : nome === "notas_fiscais" ? e.notas : nome === "fiscal_config" ? [config()] : tabelas[nome] ?? [];
    const linhas = consultar(fonte, url.searchParams);
    if (unico) return linhas.length === 1 ? rota.fulfill({ json: linhas[0], headers }) : rota.fulfill({ status: 406, json: { code: "PGRST116", details: "The result contains 0 rows", message: "0" }, headers });
    return rota.fulfill({ json: linhas, headers: { ...headers, "content-range": `0-${linhas.length}/${linhas.length}` } });
  });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(20000);
  await pg.clock.setFixedTime(new Date(AGORA));
  const erros = []; pg.on("pageerror", (x) => erros.push(x.message));
  // O aceite precisa valer para o texto atual: versão e hash calculados pelo próprio código.
  await pg.goto(`http://127.0.0.1:${porta}/dev/perfis-fiscais.html`, { waitUntil: "commit" }).catch(() => {});
  const termos = await pg.evaluate(async () => { const m = await import("/src/lib/fiscal/termos.ts"); return { v: m.VERSAO_TERMOS_FISCAIS, h: await m.hashTermos() }; });
  Object.assign(e, { versaoTermos: termos.v, hashTermos: termos.h });
  e.chamadas.length = 0;
  await pg.goto(`http://127.0.0.1:${porta}/dev/pdv-nota.html?tela=${tela}&tema=${tema}&idioma=${idioma}`);
  // Servidor frio: o Vite pode recarregar as dependências e o idioma falhar na primeira vez.
  if (idioma === "es") {
    const emEs = () => pg.waitForFunction(() => document.documentElement.lang === "es", null, { timeout: 12000 });
    await emEs().catch(async () => { await pg.reload(); await emEs(); });
  }
  return { ctx, pg, e, erros, id: (x) => pg.getByTestId(x) };
}

const funcoesDe = (e) => e.chamadas.filter((c) => c.tipo === "funcao" && c.nome.startsWith("fiscal-"));
const finalizar = (pg) => pg.locator('[data-walkthrough="pdv-finalizar"]');
const esperar = async (f, ms = 25000) => { const ate = Date.now() + ms; while (Date.now() < ate) { if (await f()) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };

/** Põe itens no carrinho e escolhe a forma, pela tela. */
async function montarVenda(pg, { itens = ["Película 3D", "Capinha"], forma = 1, cliente = null, desconto = null, es = false } = {}) {
  await finalizar(pg).waitFor({ timeout: 60000 });
  // A loja com fiscal só fica pronta depois das leituras; espera a rede assentar.
  await pg.waitForLoadState("networkidle").catch(() => {});
  // A conta simulada é pt-BR e o SincronizarIdioma volta para ela: reaplica depois de a tela carregar.
  if (es) await pg.evaluate(async () => (await import("/src/lib/i18n/instancia.ts")).aplicarIdioma("es"));
  if (cliente) {
    await pg.getByPlaceholder(es ? /Buscar/ : /Buscar cliente|cliente/i).first().fill(cliente);
    await pg.locator("button", { hasText: cliente }).first().click();
  }
  for (const nome of itens) {
    await pg.locator('[data-walkthrough="pdv-adicionar-item"]').click();
    const d = pg.getByRole("dialog");
    await d.getByRole("tab").nth(1).click();
    await d.locator("input").first().fill(nome);
    await d.getByRole("button", { name: es ? /Agregar|Añadir|Adicionar/ : "Adicionar" }).first().click();
    if (await d.count()) await pg.keyboard.press("Escape");
    await d.waitFor({ state: "detached" });
  }
  const combo = pg.getByRole("combobox").filter({ hasText: /Selecione|Seleccione/ }).last();
  await combo.click();
  await pg.getByRole("option").nth(forma).click();
  if (desconto) await pg.locator('input[class*="w-20"]').first().fill(desconto);
  await esperar(() => finalizar(pg).isEnabled());
}

const semRolagem = (pg) => pg.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].pop() ?? document.documentElement; return d.scrollWidth - d.clientWidth; });
function relator(titulo) {
  const linhas = [`\n${titulo}`];
  const ok = (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m}${v || x === undefined ? "" : ` ${JSON.stringify(x).slice(0, 700)}`}`); };
  const comum = async (a, m) => {
    const sobra = await semRolagem(a.pg);
    ok(sobra <= 1, `${m}: sem rolagem lateral`, sobra);
    const t = await a.pg.locator("body").innerText();
    ok(!/\b(nfse|fechar|notaVenda|aoFechar|nota)\.[a-z]|\{\{/.test(t), `${m}: sem chave de tradução crua`);
    ok(a.erros.length === 0, `${m}: sem erro de página`, a.erros);
  };
  const foto = async (pg, n) => { await pg.waitForTimeout(300); await pg.screenshot({ path: path.join(SAIDA, `${titulo.replace(/[^\w-]+/g, "_")}-${n}.png`) }); };
  return { linhas, ok, comum, foto };
}

const ROTEIROS = {};
const VISUAIS = [{ largura: 360 }, { largura: 360, tema: "escuro", idioma: "es" }, { largura: 1280, tema: "escuro" }, { largura: 1280, idioma: "es" }];

for (const c of VISUAIS) ROTEIROS[`fechar-${c.largura}-${c.tema ?? "claro"}-${c.idioma ?? "pt"}`] = async (r) => {
  const es = c.idioma === "es", a = await abrir(c, "pdv", { autorizaDepoisDe: 2 }), { pg, e, id } = a;
  await montarVenda(pg, { es });
  await finalizar(pg).click(); await id("pdv-fechar-pedido").waitFor();
  r.ok(e.vendas.length === 0, "abrir o resumo não grava nada");
  await esperar(async () => !(await id("pdv-acao-nota").locator("button").isDisabled()));
  const t = await id("pdv-fechar-pedido").innerText();
  r.ok(/Consumidor Final/.test(t) && /Película 3D/.test(t) && /Capinha/.test(t) && /65,00/.test(t), "itens, Consumidor Final e total", t);
  r.ok(es ? /Generar NFC-e/.test(t) && /¿Qué hacer/.test(t) : /Gerar NFC-e/.test(t) && /O que fazer após fechar o pedido\?/.test(t), "pergunta e cartão NFC-e");
  r.ok(await id("pdv-fechar-confirmar").isDisabled() && await pg.locator('[data-marcado="true"]').count() === 0, "\"perguntar\": nada marcado, Fechar desabilitado");
  await r.comum(a, "resumo"); await r.foto(pg, "1-resumo");
  await id("pdv-acao-nota").click();
  r.ok(await id("pdv-fechar-ambiente").count() === 1, "avisa que é nota de teste");
  await id("pdv-fechar-confirmar").scrollIntoViewIfNeeded(); await r.foto(pg, "2-nota-marcada");
  await id("pdv-fechar-confirmar").click();
  await id("pdv-andamento-nota").waitFor();
  await esperar(async () => (await id("pdv-andamento-nota").getAttribute("data-fase")) === "processando", 5000);
  await r.comum(a, "processando"); await r.foto(pg, "3-processando");
  const ordem = e.chamadas.filter((x) => (x.tipo === "POST" && x.nome === "vendas") || x.nome === "fiscal-produtos-emitir").map((x) => x.nome);
  r.ok(ordem.join() === "vendas,vendas,fiscal-produtos-emitir", "venda gravada ANTES da nota", ordem);
  const envio = funcoesDe(e)[0].corpo;
  r.ok(JSON.stringify(envio) === JSON.stringify({ grupo_venda: e.vendas[0].grupo_venda }) && e.vendas.every((v) => v.grupo_venda === envio.grupo_venda), "manda só o identificador da venda", envio);
  r.ok(await esperar(async () => (await id("pdv-andamento-nota").getAttribute("data-fase")) === "autorizada"), "processando → autorizada sozinha");
  const fim = await id("pdv-andamento-texto").innerText();
  r.ok(/100/.test(fim) && /NFC-e/.test(fim), "mostra o número", fim);
  r.ok(await id("pdv-nota-xml").count() === 1 && await id("pdv-nota-pdf").count() === 1, "botões XML e PDF");
  r.ok(funcoesDe(e).filter((f) => f.nome === "fiscal-produtos-emitir").length === 1, "emitiu uma vez só");
  await r.comum(a, "autorizada"); await r.foto(pg, "4-autorizada");
  await id("pdv-andamento-imprimir").click();
  r.ok(await esperar(async () => await id("pdv-andamento-nota").count() === 0 && await pg.getByRole("dialog").count() === 1), "imprimir comprovante abre o recibo atual");
  await a.ctx.close();
};

ROTEIROS.opcoes = async (r) => {
  await Promise.all([["comprovante", 1], ["so_fechar", 0]].map(async ([acao, dialogos]) => {
    const a = await abrir({}, "pdv", { pdv: acao === "so_fechar" ? "so_fechar" : "perguntar" }), { pg, e, id } = a;
    await montarVenda(pg); await finalizar(pg).click(); await id("pdv-fechar-pedido").waitFor();
    if (acao === "so_fechar") r.ok(await id("pdv-acao-so_fechar").getAttribute("data-marcado") === "true", "configuração \"só fechar\" já vem marcada");
    else await id(`pdv-acao-${acao}`).click();
    await id("pdv-fechar-confirmar").click();
    await esperar(() => e.vendas.length === 2); await pg.waitForTimeout(1200);
    r.ok(await pg.getByRole("dialog").count() === dialogos && funcoesDe(e).length === 0, `${acao}: ${dialogos ? "abre o recibo" : "não abre nada"} e não chama a nota`);
    await a.ctx.close();
  }));
  const a = await abrir({}, "pdv"), { pg, e, id } = a;
  await montarVenda(pg); await finalizar(pg).click(); await id("pdv-fechar-cancelar").click();
  await pg.waitForTimeout(400);
  r.ok(e.vendas.length === 0 && await finalizar(pg).isEnabled(), "Cancelar volta ao carrinho sem gravar");
  await a.ctx.close();
};

ROTEIROS.pendencias = async (r) => {
  await Promise.all([
    (async () => {
      const a = await abrir({ largura: 360 }, "pdv", { pdv: "emitir" }), { pg, e, id } = a;
      await montarVenda(pg, { itens: ["Cabo sem"] }); await finalizar(pg).click(); await id("pdv-fechar-pendencias").waitFor();
      const t = await id("pdv-fechar-pendencias").innerText();
      r.ok(/NCM/.test(t) && /Cabo sem cadastro fiscal/.test(t) && /perfil fiscal/i.test(t), "diz o que falta e em qual item", t);
      r.ok(await id("pdv-acao-nota").locator("button").isDisabled() && await pg.locator('[data-marcado="true"]').count() === 0, "\"emitir\" com pendência: cartão travado e nada marcado em silêncio");
      await r.comum(a, "pendências"); await id("pdv-fechar-pendencias").scrollIntoViewIfNeeded(); await r.foto(pg, "1");
      await id("pdv-acao-so_fechar").click(); await id("pdv-fechar-confirmar").click();
      r.ok(await esperar(() => e.vendas.length === 1) && funcoesDe(e).length === 0, "fecha a venda mesmo assim, sem nota");
      await a.ctx.close();
    })(),
    (async () => {
      const a = await abrir({}, "pdv"), { pg, e, id } = a;
      await montarVenda(pg, { forma: 5 });
      await pg.locator('input[type="date"]').first().fill("2027-02-10");
      await finalizar(pg).click(); await id("pdv-fechar-pendencias").waitFor();
      r.ok(await pg.locator('[data-codigo="venda_a_receber"]').count() === 1 && await id("pdv-acao-nota").locator("button").isDisabled(), "venda a receber bloqueia a nota");
      r.ok(e.vendas.length === 0, "nada gravado ainda");
      await a.ctx.close();
    })(),
    (async () => {
      const a = await abrir({}, "pdv", { pdv: "emitir" }), { pg, e, id } = a;
      await montarVenda(pg, { cliente: "Empresa Teste Ltda" }); await finalizar(pg).click(); await id("pdv-fechar-pedido").waitFor();
      r.ok(await esperar(async () => (await id("pdv-acao-nota").getAttribute("data-marcado")) === "true"), "\"emitir\" sem pendência: nota já marcada");
      const t = await id("pdv-fechar-pedido").innerText();
      r.ok(/Gerar NF-e/.test(t) && !/Gerar NFC-e/.test(t) && /Empresa Teste/.test(t), "cliente com CNPJ: Gerar NF-e", t);
      r.ok(funcoesDe(e).length === 0, "não emite antes de fechar");
      await a.ctx.close();
    })(),
  ]);
};

ROTEIROS.producao = async (r) => {
  const a = await abrir({ largura: 360 }, "pdv", { ambiente: "producao", pdv: "emitir" }), { pg, e, id } = a;
  await montarVenda(pg, { cliente: "Maria Teste", desconto: "6,50" }); await finalizar(pg).click();
  r.ok(await esperar(async () => (await id("pdv-acao-nota").getAttribute("data-marcado")) === "true"), "produção liberada: nota disponível");
  await id("pdv-fechar-confirmar").click(); await id("nota-produtos-dialog-real").waitFor();
  r.ok(e.vendas.length === 0 && await id("nota-produtos-confirmar-real").isDisabled(), "pede a confirmação forte antes de gravar");
  const t = await id("nota-produtos-resumo-real").innerText();
  r.ok(/58,50/.test(t) && /Maria Teste/.test(t) && !/52998224725/.test(t), "resumo com valor (já com desconto) e documento mascarado", t);
  await r.comum(a, "nota real"); await r.foto(pg, "1");
  await id("nota-produtos-checkbox-real").click(); await id("nota-produtos-confirmar-real").click();
  await esperar(() => funcoesDe(e).length > 0);
  r.ok(JSON.stringify(funcoesDe(e)[0]?.corpo) === JSON.stringify({ grupo_venda: e.vendas[0].grupo_venda, confirmarNotaReal: true }), "só depois grava e emite com confirmarNotaReal", funcoesDe(e)[0]);
  await a.ctx.close();
};

ROTEIROS.falha = async (r) => {
  await Promise.all([
    { titulo: "recusa do servidor", ini: { recusa: { "fiscal-produtos-emitir": "Falta o NCM do item." } }, motivo: /^Venda salva\. A nota não saiu: Falta o NCM do item\. Você pode tentar de novo em Vendas\.$/ },
    { titulo: "rejeitada", ini: { rejeita: "CSC não confere" }, motivo: /^Venda salva\. A nota não saiu: CSC não confere\. Você pode tentar de novo em Vendas\.$/ },
  ].map(async ({ titulo, ini, motivo }) => {
    const a = await abrir({ largura: 360 }, "pdv", ini), { pg, e, id } = a;
    await montarVenda(pg); await finalizar(pg).click();
    await esperar(async () => !(await id("pdv-acao-nota").locator("button").isDisabled()));
    await id("pdv-acao-nota").click(); await id("pdv-fechar-confirmar").click();
    await esperar(async () => (await id("pdv-andamento-nota").getAttribute("data-fase").catch(() => "")) === "falhou");
    const t = await id("pdv-andamento-texto").innerText();
    r.ok(motivo.test(t), `${titulo}: texto pedido`, t);
    const de = e.chamadas.findIndex((x) => x.nome === "fiscal-produtos-emitir");
    const escritas = e.chamadas.slice(de).filter((x) => ["POST", "PATCH", "DELETE"].includes(x.tipo) && ["vendas", "produtos", "contas"].includes(x.nome));
    r.ok(e.vendas.length === 2 && escritas.length === 0, `${titulo}: a venda não é alterada`, escritas);
    await r.comum(a, titulo); await r.foto(pg, titulo.replace(/ /g, "_"));
    await a.ctx.close();
  }));
};

ROTEIROS.configuracao = async (r) => {
  const a = await abrir({ largura: 360 }, "pdv"), { pg, e, id } = a;
  await finalizar(pg).waitFor({ timeout: 60000 }); await pg.waitForLoadState("networkidle").catch(() => {});
  await pg.getByRole("button", { name: "Configurações", exact: true }).last().click();
  await id("pdv-menu-ao-fechar").click(); await id("pdv-ao-fechar").waitFor();
  r.ok(await id("pdv-ao-fechar-perguntar").getAttribute("data-state") === "checked", "padrão: perguntar sempre");
  await r.comum(a, "opção"); await r.foto(pg, "1");
  await id("pdv-ao-fechar-emitir").click();
  r.ok(await esperar(async () => (await id("pdv-ao-fechar-emitir").getAttribute("data-state")) === "checked"), "muda para emitir");
  r.ok(JSON.stringify(funcoesDe(e)) === JSON.stringify([{ tipo: "funcao", nome: "fiscal-config-salvar", corpo: { pdv_ao_fechar: "emitir" }, busca: "" }]), "grava só pdv_ao_fechar, pelo servidor", funcoesDe(e));
  await a.ctx.close();
};

const LISTA = () => ({
  vendas: [
    venda("g-001"), venda("g-002"), venda("g-003"), venda("g-004"), venda("g-005"),
    venda("g-006", { produto_id: ID(1) }), venda("g-006", { produto_id: ID(2), total: 25, observacoes: "Capinha", produtos: { nome: "Capinha" } }),
    venda("g-007", { observacoes: "Peça/Produto utilizado na OS 000123" }),
  ],
  notas: [nota("g-002", "processando"), nota("g-003", "autorizada", { xml_url: "u/n.xml", pdf_url: "u/n.pdf" }), nota("g-004", "rejeitada", { motivo_erro: "CSC não confere" }), nota("g-005", "cancelada", { motivo_cancelamento: "Cliente desistiu da compra" })],
});
for (const c of [{ largura: 360 }, { largura: 1280, tema: "escuro", idioma: "es" }]) ROTEIROS[`vendas-${c.largura}`] = async (r) => {
  const celular = c.largura < 600, a = await abrir(c, "vendas", LISTA()), { pg, e, id } = a;
  await id("venda-selo-nota").first().waitFor({ timeout: 60000 });
  const selos = (await id("venda-selo-nota").evaluateAll((l) => l.map((x) => x.dataset.selo))).sort();
  r.ok(JSON.stringify(selos) === JSON.stringify(["autorizada", "cancelada", "processando", "rejeitada", "sem_nota", "sem_nota"]), "um selo por venda (grupo conta 1; item de OS não tem)", selos);
  const cortados = await id("venda-selo-nota").evaluateAll((l) => l.filter((x) => x.lastElementChild.scrollWidth > x.lastElementChild.clientWidth).map((x) => x.innerText));
  r.ok(cortados.length === 0, "selos com o texto inteiro", cortados);
  await r.comum(a, "lista"); await id("venda-selo-nota").first().scrollIntoViewIfNeeded(); await r.foto(pg, "1-lista");
  const abrirNota = async (selo, n = 0) => {
    const linha = pg.locator(celular ? "article" : "tr").filter({ has: pg.locator(`[data-selo="${selo}"]`) }).nth(n);
    if (!celular) await linha.getByTitle(/Mais ações|Más acciones/).click();
    if (celular) await linha.getByRole("button", { name: /Nota fiscal|Emitir nota/ }).click(); else await id("venda-acao-nota").last().click();
    await id("venda-nota-dialogo").waitFor();
  };
  const fecharDialogo = async () => { await pg.keyboard.press("Escape"); await id("venda-nota-dialogo").waitFor({ state: "detached" }); };

  await abrirNota("rejeitada");
  await id("nota-produtos-motivo").waitFor();
  r.ok(/CSC não confere/.test(await id("nota-produtos-motivo").innerText()), "rejeitada mostra o motivo");
  await fecharDialogo();

  // Venda com nota autorizada: não cancela e nada é alterado.
  const tentar = async (selo) => {
    const linha = pg.locator(celular ? "article" : "tr").filter({ has: pg.locator(`[data-selo="${selo}"]`) }).first();
    if (celular) await linha.getByRole("button", { name: "Cancelar Venda" }).click();
    else { await linha.getByTitle(/Mais ações|Más acciones/).click(); await pg.getByRole("menuitem").last().click(); }
    const d = pg.locator('[role="dialog"],[role="alertdialog"]').last(); await d.waitFor();
    const motivo = d.locator("textarea"); if (await motivo.count()) await motivo.fill("Cliente desistiu");
    await d.getByRole("button", { name: /Confirmar|Cancelar venda|Cancelar Venta|Cancelar venta/i }).last().click();
    await pg.waitForTimeout(900);
    const texto = await pg.locator("body").innerText();
    await d.getByRole("button", { name: /^(Voltar|Volver|Close|Não|Cancelar)$/i }).first().click(); await d.waitFor({ state: "detached" });
    return texto;
  };
  const antes = e.chamadas.length;
  const t1 = await tentar("autorizada");
  r.ok((c.idioma === "es" ? /Cancele la factura antes de cancelar la venta/ : /Cancele a nota fiscal antes de cancelar a venda/).test(t1), "cancelar venda com nota autorizada: bloqueia com o texto pedido", t1.slice(-400));
  const mexeu = e.chamadas.slice(antes).filter((x) => ["POST", "PATCH", "DELETE", "funcao"].includes(x.tipo));
  r.ok(mexeu.length === 0, "nada alterado e nota não é cancelada sozinha", mexeu);

  await abrirNota("sem_nota");
  await pg.waitForFunction(() => document.querySelector('[data-testid="nota-produtos-emitir"]:not([disabled])'));
  await r.comum(a, "diálogo da nota"); await r.foto(pg, "2-emitir");
  await id("nota-produtos-emitir").click();
  r.ok(await esperar(async () => (await id("nota-produtos-status").getAttribute("data-status").catch(() => "")) === "autorizada"), "Vendas: emite e acompanha até autorizada");
  r.ok(await id("nota-produtos-xml").count() === 1 && await id("nota-produtos-pdf").count() === 1 && await id("nota-produtos-atualizar").count() + 1 >= 1, "Vendas: baixar XML/PDF");
  await r.foto(pg, "3-autorizada");
  await id("nota-produtos-cancelar").click(); await id("dialog-cancelar-nfse").waitFor();
  await id("cancelar-nfse-checkbox").click(); await id("cancelar-nfse-motivo").fill("curto");
  r.ok(await id("cancelar-nfse-continuar").isDisabled(), "Vendas: motivo curto não cancela");
  await id("cancelar-nfse-motivo").fill("Cliente desistiu da compra"); await r.comum(a, "cancelar nota");
  await id("cancelar-nfse-continuar").click(); await id("cancelar-nfse-confirmar").click();
  r.ok(await esperar(() => e.chamadas.some((x) => x.nome === "fiscal-produtos-cancelar" && x.corpo.confirmarCancelamento === true)), "Vendas: cancela a nota com confirmação");
  await a.ctx.close();
};

/** Uma camada faltando: PDV e Vendas sem nada novo. */
ROTEIROS.indisponivel = async (r) => {
  await Promise.all([
    ["termos não aceitos", { aceite: false }], ["limite do mês (só conta nota real)", { limite: true, ambiente: "producao", producao: producaoPronta }], ["certificado vencido", { certificado: "vencido" }], ["produção não liberada", { ambiente: "producao", producao: { ...producaoPronta, decisao: "negada" } }],
  ].map(async ([m, ini]) => {
    const a = await abrir({}, "pdv", ini), { pg, e, id } = a;
    await montarVenda(pg); await finalizar(pg).click();
    const gravou = await esperar(() => e.vendas.length === 2, 8000);
    r.ok(gravou && await id("pdv-fechar-pedido").count() === 0 && funcoesDe(e).length === 0, `${m}: fecha direto, sem diálogo e sem nota`);
    await a.ctx.close();
  }));
};

/** Loja sem fiscal: mesmas telas e mesmas chamadas da origin/main (8274). */
ROTEIROS.regressao = async (r) => {
  const limpo = (h) => h.replace(/radix-:[\w]+:/g, "radix").replace(/:r[\w]+:/g, "id").replace(/127\.0\.0\.1:\d+/g, "host").replace(/\?t=\d+/g, "").replace(/\s+/g, " ");
  const chamadas = (e, desde = 0) => e.chamadas.slice(desde).map((c) => JSON.stringify([c.tipo, c.nome, c.corpo, c.busca]).replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, (u) => (u === DONO || u.startsWith("10000000") ? u : "uuid"))).sort();
  // Fiscal simples: a única chamada nova permitida é a leitura da situação do fiscal da loja.
  const unicas = (e) => [...new Set(chamadas(e))].filter((c) => c !== '["rpc","fiscal_meu_painel",{},""]').join("\n");
  const passar = async (porta, largura) => {
    const passos = {};
    const a = await abrir({ porta, largura }, "pdv", { fiscal: false }), { pg, e } = a;
    const html = async () => { await pg.waitForTimeout(500); return limpo(await pg.locator("body").evaluate((b) => { const k = b.cloneNode(true); k.querySelectorAll("script,style").forEach((s) => s.remove()); return k.innerHTML; })); };
    await finalizar(pg).waitFor({ timeout: 60000 }); await pg.waitForLoadState("networkidle").catch(() => {});
    passos["PDV vazio"] = await html();
    await pg.getByRole("button", { name: "Configurações", exact: true }).last().click(); passos["menu Configurações"] = await html(); await pg.keyboard.press("Escape");
    await montarVenda(pg); passos["carrinho pronto"] = await html();
    const antes = e.chamadas.length;
    await finalizar(pg).click(); await esperar(() => e.vendas.length === 2); await pg.getByRole("dialog").first().waitFor();
    passos["recibo após fechar"] = await html();
    passos["chamadas ao fechar"] = chamadas(e, antes).join("\n");
    passos["todas as chamadas do PDV"] = unicas(e);
    await a.ctx.close();
    const b = await abrir({ porta, largura }, "vendas", { ...LISTA(), fiscal: false });
    await b.pg.getByText("Capinha").first().waitFor({ timeout: 60000 }); await b.pg.waitForLoadState("networkidle").catch(() => {}); await b.pg.waitForTimeout(500);
    passos["Vendas"] = limpo(await b.pg.locator("#root").evaluate((x) => x.innerHTML));
    passos["todas as chamadas de Vendas"] = unicas(b.e);
    await b.ctx.close();
    return passos;
  };
  for (const largura of [360, 1280]) {
    const [nova, main] = await Promise.all([passar(8273, largura), passar(8274, largura)]);
    for (const k of Object.keys(main)) {
      let i = 0; while (i < main[k].length && main[k][i] === nova[k][i]) i++;
      r.ok(nova[k] === main[k] && main[k].length > 100, `${largura}px ${k}: idêntico à main (${main[k].length} caracteres)`, { main: main[k].slice(Math.max(0, i - 80), i + 160), nova: nova[k].slice(Math.max(0, i - 80), i + 160) });
    }
  }
};

const pedidos = (process.env.ROTEIROS ?? "").split(",").filter(Boolean);
const fila = Object.entries(ROTEIROS).filter(([n]) => !pedidos.length || pedidos.some((p) => n.startsWith(p)));
const PARALELO = 3;
await Promise.all(Array.from({ length: PARALELO }, async () => {
  for (let item = fila.shift(); item; item = fila.shift()) {
    const r = relator(item[0]);
    try { await item[1](r); } catch (x) { r.ok(false, `parou: ${String(x.message).slice(0, 500)}`); }
    console.log(r.linhas.join("\n"));
  }
}));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} conferências ok`);
process.exit(falhas ? 1 : 0);
