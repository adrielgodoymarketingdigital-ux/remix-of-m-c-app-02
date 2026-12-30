// Prazo de cancelamento nas telas REAIS da OS (NFS-e, NFC-e, NF-e) e de Vendas.
// Supabase e Edge Functions simulados aqui; rede externa bloqueada: nada chega ao emissor.
//   npx vite --port 8263 --strictPort --host 127.0.0.1     (OS)
//   npx vite --port 8273 --strictPort --host 127.0.0.1     (Vendas)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-fiscal/prazo-cancelamento.playwright.mjs <pasta-saida>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-prazo-cancelamento");
mkdirSync(SAIDA, { recursive: true });
const DONO = "00000000-0000-4000-8000-0000000000aa", ITEM = "10000000-0000-4000-8000-000000000001";
const SERVIDOR = Date.parse("2027-01-06T17:00:00Z");
// O aparelho está 3 dias adiantado: se a tela usasse a hora dele, tudo apareceria encerrado.
const APARELHO = new Date(SERVIDOR + 3 * 86400_000);
const ha = (min) => new Date(SERVIDOR - min * 60_000).toISOString();
const RECUSA_SEFAZ = "Prazo de cancelamento encerrado. O prazo da Sefaz para cancelar esta nota já passou. Fale com seu contador.";
const RECUSA_MUNICIPIO = "Prazo de cancelamento encerrado. O prazo definido pelo município para cancelar esta nota já passou. Fale com seu contador.";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
let falhas = 0, feitos = 0;
const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });

const nota = (tipo, extra = {}) => ({ id: `n-${tipo}`, origem: "os", origem_id: "os-1", tipo, ambiente: "homologacao", status: "autorizada", tentativa: 1, numero: "100", motivo_erro: null, incerto: false, xml_url: "u/n.xml", pdf_url: "u/n.pdf", created_at: ha(40), motivo_cancelamento: null, cancelada_em: null, cancelamento_solicitado_em: null, cancelamento_recusado_em: null, ...extra });

/** o.notas: notas da OS ou da venda; o.prazo: resposta da RPC (undefined = SQL não aplicado); o.recusa: erro do cancelar. */
async function abrir({ largura, idioma }, tela, o) {
  const user = { id: DONO, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(APARELHO.getTime() / 1000) + 30 * 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: DONO, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const funcoes = [];
  const item = { nome: "Película 3D", user_id: DONO, sku: "S1", quantidade: 10, custo: 5, preco: 40, lucro: 1, fotos: [], empresa_id: null, deleted_at: null, created_at: "2026-01-10T12:00:00Z", ncm: "39199090", cest: null, unidade: "UN", perfil_tributario_id: "p1", tem_nota_entrada: true, id: ITEM };
  const os = { id: "os-1", numero_os: "77", forma_pagamento: "pix", segunda_forma_pagamento: null, valor_segunda_forma: null, cliente: { id: "c1", nome: "Maria Teste", cpf: "52998224725", cnpj: null, estado: "SP" }, avarias: { servicos_realizados: [{ id: "s", nome: "Troca", preco: 100 }], produtos_utilizados: [{ id: ITEM, nome: "Película 3D", tipo: "produto", quantidade: 1, preco_total: 40 }], dados_pagamento: { forma: "pix" } } };
  const venda = { id: "v1", user_id: DONO, tipo: "produto", produto_id: ITEM, peca_id: null, dispositivo_id: null, cliente_id: null, funcionario_id: null, quantidade: 1, total: 40, custo_unitario: 5, valor_desconto_manual: 0, valor_desconto_cupom: 0, valor_troca: null, parcela_numero: null, total_parcelas: null, grupo_venda: "g-1", numero_venda: "1", forma_pagamento: "pix", segunda_forma_pagamento: null, valor_segunda_forma: null, recebido: true, cancelada: false, deleted_at: null, empresa_id: null, observacoes: "Película 3D", data: APARELHO.toISOString(), clientes: null, produtos: { nome: "Película 3D" } };
  const tabelas = {
    fiscal_config: [{ id: "cfg", user_id: DONO, empresa_id: null, ambiente: "homologacao", spedy_company_id: "e", regime_tributario: "simples_nacional", serie_nfce: "1", serie_nfe: "1", certificado_status: "valido", certificado_validade: "2030-01-01" }],
    ordens_servico: tela === "vendas" ? [] : [os], produtos: [item], vendas: tela === "vendas" ? [venda] : [],
    fiscal_perfis_tributarios: [{ id: "p1", user_id: null, ativo: true, validado_em: "2027-01-01", confirmado_em: null, regime_tributario: "simples_nacional", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", aliquota_credito_sn: null, uf: "SP", tipo_item: "produto" }],
    configuracoes_loja: [{ id: "cl", user_id: DONO, empresa_id: null, nome_loja: "Loja Teste", inscricao_estadual: "110042490114", estado: "SP" }],
    profiles: [{ id: DONO, nome: "Loja Teste", user_id: DONO }],
    assinaturas: [{ id: "a", user_id: DONO, plano_tipo: "profissional_mensal", status: "active", data_inicio: "2026-01-01T00:00:00Z", data_fim: null, created_at: "2026-01-01T00:00:00Z" }],
  };
  const celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: celular ? 740 : 900 }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => { localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s)); localStorage.setItem("mec_tutorial_completed", "true"); }, sessao);
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
    const json = (corpo, status = 200) => rota.fulfill({ status, json: corpo, headers });
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (metodo === "OPTIONS") return rota.fulfill({ status: 204, headers });
    if (url.pathname.startsWith("/auth/v1/user")) return json(user);
    if (url.pathname.startsWith("/auth/v1/token")) return json(sessao);
    const nome = url.pathname.split("/").pop();
    if (url.pathname.includes("/functions/v1/")) {
      const corpo = req.postDataJSON(), n = o.notas.find((x) => x.id === corpo.nota_id);
      funcoes.push({ nome, corpo });
      if (/cancelar/.test(nome)) {
        if (o.recusa) return json({ error: o.recusa, motivo: "cancelamento_recusado" }, 422);
        Object.assign(n, { motivo_cancelamento: corpo.motivo, motivo_erro: null, cancelamento_recusado_em: null, cancelamento_solicitado_em: APARELHO.toISOString() });
        return json({ nota: n, cancelamento: "aguardando" });
      }
      if (/consultar/.test(nome) && o.aoConsultar) Object.assign(n, o.aoConsultar);
      return json({ nota: n });
    }
    if (nome === "fiscal_prazo_cancelamento") return o.prazo ? json([{ tipo: "x", agora: new Date(SERVIDOR).toISOString(), ...o.prazo }]) : json({ code: "PGRST202", message: "função não existe" }, 404);
    if (nome === "fiscal_meu_acesso" || nome === "fiscal_csc_configurado") return json(true);
    if (url.pathname.includes("/rpc/")) return json(null);
    if (metodo !== "GET" && metodo !== "HEAD") return json([]);
    const q = url.searchParams.get("tipo") ?? "";
    const linhas = nome === "notas_fiscais" ? o.notas.filter((n) => !q || (q.startsWith("eq.") ? q === `eq.${n.tipo}` : q.includes(n.tipo))) : tabelas[nome] ?? [];
    if (Number(url.searchParams.get("offset") ?? 0) > 0) return json([]);
    const unico = (req.headers().accept ?? "").includes("vnd.pgrst.object");
    if (unico) return linhas[0] ? json(linhas[0]) : json({ code: "PGRST116", message: "0" }, 406);
    return rota.fulfill({ json: linhas, headers: { ...headers, "content-range": `0-${linhas.length}/${linhas.length}` } });
  });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(15000);
  await pg.clock.setFixedTime(APARELHO);
  const erros = []; pg.on("pageerror", (x) => erros.push(x.message));
  const porta = tela === "vendas" ? 8273 : 8263, pagina = tela === "vendas" ? "pdv-nota" : "produtos-producao";
  await pg.goto(`http://127.0.0.1:${porta}/dev/${pagina}.html?tela=${tela}&idioma=${idioma}`);
  if (idioma === "es") {
    const emEs = () => pg.waitForFunction(() => document.documentElement.lang === "es", null, { timeout: 12000 });
    await emEs().catch(async () => { await pg.reload(); await emEs(); });
  }
  return { ctx, pg, erros, funcoes, id: (x) => pg.getByTestId(x) };
}

async function cenario(c) {
  const nome = `${c.largura}-${c.idioma}`, es = c.idioma === "es", linhas = [`\n${nome}`];
  const ok = (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m} ${v || x === undefined ? "" : JSON.stringify(x).slice(0, 500)}`); };
  const comum = async ({ pg, erros }, m, foto) => {
    const sobra = await pg.evaluate(() => { const d = document.querySelector('[data-testid="dialog-cancelar-nfse"]') ?? document.documentElement; return d.scrollWidth - d.clientWidth; });
    ok(sobra <= 1, `${m}: sem rolagem lateral`, sobra);
    ok(!/nfse\.|\{\{/.test(await pg.locator("body").innerText()) && erros.length === 0, `${m}: sem chave crua e sem erro de página`, erros);
    await pg.screenshot({ path: path.join(SAIDA, `${nome}-${foto}.png`) });
  };
  const preencher = async ({ id }) => {
    await id("cancelar-nfse-motivo").fill("Cliente desistiu da compra"); await id("cancelar-nfse-checkbox").click();
    ok(await id("cancelar-nfse-continuar").isEnabled(), "Continuar liberado");
    await id("cancelar-nfse-continuar").click();
  };
  const abrirProdutos = async (o, extra) => {
    const a = await abrir(c, "os", { notas: [nota(o.tipo, extra)], ...o });
    await a.id("aba-produtos").click(); await a.id("nota-produtos-cancelar").click(); await a.id("dialog-cancelar-nfse").waitFor();
    return a;
  };

  const dentro = async () => {
    const a = await abrirProdutos({ tipo: "nfce", prazo: { autorizada_em: ha(18), minutos: 30 } }), { id } = a;
    const t = await id("cancelar-nota-prazo").innerText();
    ok(t === (es ? "Quedan 12 minutos para cancelar." : "Restam 12 minutos para cancelar."), "NFC-e dentro do prazo, pela hora do servidor", t);
    await comum(a, "NFC-e dentro", "1-dentro");
    await preencher(a);
    ok((es ? /¿El cliente ya se llevó la mercadería\?/ : /O cliente já levou a mercadoria\?/).test(await id("cancelar-nota-mercadoria").innerText()) && await id("cancelar-nota-devolucao").count() === 0 && await id("cancelar-nfse-confirmar").isEnabled(), "pergunta da mercadoria, sem exigir resposta");
    await id("cancelar-nota-mercadoria-sim").click();
    const d = await id("cancelar-nota-devolucao").innerText();
    ok(es ? /el camino es la devolución/.test(d) : d === "Se a mercadoria saiu, o caminho é a devolução. A devolução por nota ainda não está disponível no MecApp; fale com o seu contador.", "Sim: explica a devolução", d);
    ok(await id("cancelar-nfse-confirmar").isEnabled(), "Sim: cancelar continua disponível");
    await comum(a, "mercadoria", "2-mercadoria");
    await id("cancelar-nota-mercadoria-nao").click();
    ok(await id("cancelar-nota-devolucao").count() === 0, "Não: sem aviso");
    await id("cancelar-nfse-confirmar").click(); await id("nota-produtos-cancelamento").waitFor();
    ok(JSON.stringify(a.funcoes.at(-1).corpo) === JSON.stringify({ nota_id: "n-nfce", motivo: "Cliente desistiu da compra", confirmarCancelamento: true }), "pedido igual ao de antes", a.funcoes);
    await a.ctx.close();
  };
  const horas = async () => {
    const a = await abrirProdutos({ tipo: "nfe", prazo: { autorizada_em: ha(18 * 60 + 5), minutos: 1440 } });
    const t = await a.id("cancelar-nota-prazo").innerText();
    ok(t === (es ? "Quedan 5 horas para cancelar." : "Restam 5 horas para cancelar."), "NF-e em horas", t);
    await comum(a, "NF-e dentro", "7-nfe-dentro");
    await a.ctx.close();
    const v = await abrirProdutos({ tipo: "nfe", prazo: { autorizada_em: ha(1441), minutos: 1440 } });
    const x = await v.id("cancelar-nota-prazo").innerText();
    ok(x === (es ? "El plazo normal ya pasó. Todavía puede intentarlo; quien decide es la Sefaz." : "O prazo normal já passou. Você ainda pode tentar; quem decide é a Sefaz."), "NF-e vencida: avisa", x);
    await comum(v, "NF-e vencida", "8-nfe-vencida");
    await preencher(v);
    await v.id("cancelar-nfse-confirmar").click(); await v.id("nota-produtos-cancelamento").waitFor();
    ok(v.funcoes.at(-1).nome === "fiscal-produtos-cancelar", "NF-e vencida: o pedido segue mesmo assim", v.funcoes);
    await v.ctx.close();
  };
  const fora = async () => {
    const a = await abrirProdutos({ tipo: "nfce", prazo: { autorizada_em: ha(31), minutos: 30 }, recusa: RECUSA_SEFAZ });
    const t = await a.id("cancelar-nota-prazo").innerText();
    ok(t === (es ? "El plazo normal ya pasó. Todavía puede intentarlo; quien decide es la Sefaz." : "O prazo normal já passou. Você ainda pode tentar; quem decide é a Sefaz."), "prazo encerrado: avisa", t);
    await comum(a, "encerrado", "3-encerrado");
    await preencher(a);
    await a.id("cancelar-nfse-confirmar").click();
    await a.pg.getByText(es ? /Plazo de cancelación vencido\./ : /Prazo de cancelamento encerrado\./).waitFor();
    ok(a.funcoes.at(-1).nome === "fiscal-produtos-cancelar" && await a.id("cancelar-nfse-confirmar").isEnabled(), "encerrado: tenta mesmo assim, recusa traduzida e o botão segue ativo");
    await a.ctx.close();
  };
  const semHora = async () => {
    for (const [m, prazo] of [["sem hora confiável", { autorizada_em: null, minutos: 30 }], ["SQL não aplicado", undefined]]) {
      const a = await abrirProdutos({ tipo: "nfce", prazo });
      await a.pg.waitForTimeout(500);
      const t = await a.id("dialog-cancelar-nfse").innerText();
      ok(await a.id("cancelar-nota-prazo").count() === 0 && (es ? /plazo y reglas de la Sefaz/ : /prazo e regras da Sefaz/).test(t), `${m}: só o aviso genérico`, t);
      await preencher(a);
      ok(await a.id("cancelar-nfse-confirmar").isEnabled() && a.erros.length === 0, `${m}: cancela normalmente`);
      await a.ctx.close();
    }
  };
  const nfse = async () => {
    const recusada = { motivo_erro: RECUSA_MUNICIPIO, cancelamento_recusado_em: ha(1) };
    const a = await abrir(c, "os", { notas: [nota("nfse")], aoConsultar: recusada }), { id, pg } = a;
    await id("nfse-os-cancelar").click(); await id("dialog-cancelar-nfse").waitFor();
    const t = await id("cancelar-nota-prazo").innerText();
    ok(t === (es ? "El plazo lo define su municipio." : "O prazo é definido pelo seu município."), "NFS-e: prazo do município", t);
    await comum(a, "NFS-e", "4-nfse");
    await preencher(a);
    ok(await id("cancelar-nota-mercadoria").count() === 0, "NFS-e: sem pergunta de mercadoria");
    await id("cancelar-nfse-confirmar").click(); await id("nfse-os-cancelamento-aguardando").waitFor();
    ok(await id("nfse-os-cancelar").count() === 0, "aguardando: não oferece outro pedido");
    await pg.getByRole("button", { name: es ? "Actualizar estado" : "Atualizar status" }).click();
    await id("nfse-os-cancelamento-recusado").waitFor();
    const caixa = await id("nfse-os").innerText();
    ok((es ? /Plazo de cancelación vencido/ : /Prazo de cancelamento encerrado/).test(caixa) && await id("nfse-os-cancelamento-aguardando").count() === 0, "município recusou: mostra o motivo e sai do aguardando", caixa);
    ok(await pg.getByRole("button", { name: es ? "Actualizar estado" : "Atualizar status" }).isEnabled() && await id("nfse-os-cancelar").isEnabled(), "recusada: consulta de novo e pode pedir outra vez");
    await pg.waitForTimeout(300); await comum(a, "NFS-e recusada", "5-nfse-recusada");
    await a.ctx.close();
  };
  const vendas = async () => {
    const a = await abrir(c, "vendas", { notas: [nota("nfce", { origem: "venda", origem_id: "g-1" })], prazo: { autorizada_em: ha(18), minutos: 30 } }), { id, pg } = a;
    const celular = c.largura < 600;
    const linha = pg.locator(celular ? "article" : "tr").filter({ has: pg.locator('[data-selo="autorizada"]') }).first();
    if (celular) await linha.getByRole("button", { name: /Nota fiscal|Emitir nota|[Ff]actura/ }).click();
    else { await linha.getByTitle(/Mais ações|Más acciones/).click(); await id("venda-acao-nota").last().click(); }
    await id("nota-produtos-cancelar").click(); await id("cancelar-nota-prazo").waitFor();
    const t = await id("cancelar-nota-prazo").innerText();
    ok(t === (es ? "Quedan 12 minutos para cancelar." : "Restam 12 minutos para cancelar."), "Vendas: mesmo aviso", t);
    await preencher(a); await id("cancelar-nota-mercadoria-sim").click();
    ok(await id("cancelar-nota-devolucao").count() === 1 && await id("cancelar-nfse-confirmar").isEnabled(), "Vendas: mercadoria e botão disponível");
    await comum(a, "Vendas", "6-vendas");
    await a.ctx.close();
  };
  for (const grupo of [[dentro, horas, fora], [semHora, nfse, vendas]]) anotar(await Promise.allSettled(grupo.map((f) => f())));
  function anotar(rs) { rs.forEach((x) => { if (x.status === "rejected") ok(false, `PAROU: ${x.reason.message.slice(0, 700)}`); }); }
  console.log(linhas.join("\n"));
}

const cenarios = [{ largura: 1280, idioma: "pt" }, { largura: 375, idioma: "es" }, { largura: 375, idioma: "pt" }, { largura: 1280, idioma: "es" }];
for (const par of [cenarios.slice(0, 2), cenarios.slice(2)]) await Promise.all(par.map(cenario));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`);
process.exit(falhas ? 1 : 0);
