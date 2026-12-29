// Fiscal 8: painel da OS, tela Fiscal e painel admin com os componentes REAIS
// (dev/produtos-producao.html). Supabase e Edge Functions simulados aqui; rede externa
// bloqueada: nada chega ao emissor.
//
//   npx vite --port 8263 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-fiscal/produtos-producao-8.playwright.mjs <pasta-saida>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-produtos-producao");
mkdirSync(SAIDA, { recursive: true });
const DONO = "00000000-0000-4000-8000-0000000000aa";
const CSC = "CSC-FALSO-0123456789-ABCDEF";
let falhas = 0, feitos = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });

const producaoVazia = { decisao: "liberada", csc_salvo: false, csc_enviado: false, nfce_serie: null, nfce_proximo: null, nfe_serie: null, nfe_proximo: null };
const producaoPronta = { ...producaoVazia, csc_salvo: true, csc_enviado: true, nfce_serie: "1", nfce_proximo: 100, nfe_serie: "1", nfe_proximo: 50 };

async function abrir({ largura, tema, idioma }, tela, inicial = {}) {
  const user = { id: DONO, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: DONO, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const estado = { ambiente: "producao", producao: { ...producaoPronta }, nota: null, funcoes: [], rpcs: [], responder: {}, decisao: "nao_decidida", aceite: { versao: "v1-2026-12", hash_sha256: "0".repeat(64), aceito_em: "2026-12-20T12:00:00Z" }, ...inicial };
  const perfil = { id: "p1", user_id: null, ativo: true, validado_em: "2027-01-01", confirmado_em: null, regime_tributario: "simples_nacional", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", aliquota_credito_sn: null, uf: "SP", tipo_item: "produto" };
  const cliente = { id: "c1", nome: "Maria Aparecida Conceição dos Santos Oliveira", cpf: "52998224725", cnpj: null, estado: "SP" };
  const os = { id: "os-1", numero_os: "77", forma_pagamento: "pix", segunda_forma_pagamento: null, valor_segunda_forma: null, cliente, avarias: { servicos_realizados: [{ id: "s", nome: "Troca", preco: 100 }], produtos_utilizados: [{ id: "p", nome: "Película 3D de vidro temperado para iPhone 15 Pro Max", tipo: "produto", quantidade: 1, preco_total: 40 }], dados_pagamento: { forma: "pix" } } };
  const tabelas = {
    user_roles: null, ordens_servico: os, fiscal_perfis_tributarios: [perfil], configuracoes_loja: { inscricao_estadual: "110042490114", estado: "SP" }, pecas: [],
    produtos: [{ id: "p", ncm: "39199090", cest: null, unidade: "UN", perfil_tributario_id: "p1", tem_nota_entrada: true }],
  };
  const rpcs = {
    fiscal_meu_acesso: () => true, fiscal_csc_configurado: () => true,
    fiscal_minha_producao_produtos: () => (estado.producao ? [estado.producao] : { erro: true }),
    fiscal_meu_aceite_termos: () => [estado.aceite],
    fiscal_admin_producao_estado: () => [{ automatica: false, teto: 40, externas: 1, usadas: 2, livres: 38, incertas: 0, lojas_pela_automatica: 0 }],
    fiscal_admin_producao_lojas_v2: () => [{ user_id: DONO, nome_loja: "Loja Teste", cnpj: "11222333000181", decisao: "liberada", situacao: "liberada_admin", vaga_estado: "ativa", empresa_criada: true, em_andamento: false, vaga_id: "v1", notas_teste: 1 }],
    fiscal_admin_produtos_producao: () => [{ user_id: DONO, nome_loja: "Loja Teste", decisao: estado.decisao, titular: false, empresa_ativa: true, csc_enviado: false, nfce_numerada: false, nfe_numerada: true }],
    fiscal_admin_definir_produtos_producao: (c) => { estado.decisao = c.p_decisao; return null; },
  };
  const funcoes = {
    "fiscal-produtos-emitir": (c) => { estado.nota = { ...notaBase(), status: "processando", ambiente: estado.ambiente }; return { nota: estado.nota }; },
    "fiscal-produtos-consultar": () => {
      if (estado.nota.motivo_cancelamento) Object.assign(estado.nota, { status: "cancelada", cancelada_em: "2027-01-05T12:00:00Z" });
      else Object.assign(estado.nota, { status: "autorizada", numero: "100", xml_url: "u/n.xml", pdf_url: "u/n.pdf" });
      return { nota: estado.nota };
    },
    "fiscal-produtos-cancelar": (c) => { Object.assign(estado.nota, { motivo_cancelamento: c.motivo, cancelamento_solicitado_em: new Date().toISOString() }); return { nota: estado.nota, cancelamento: "aguardando" }; },
    "fiscal-termos-aceitar": (c) => { estado.aceite = { ...c, aceito_em: "2027-01-05T12:00:00Z" }; return {}; },
    "fiscal-csc-salvar": () => { estado.producao.csc_salvo = true; return { csc_configurado: true, emissor: "depois" }; },
    "fiscal-produtos-numeracao": (c) => { Object.assign(estado.producao, { [`${c.modelo}_serie`]: c.serie, [`${c.modelo}_proximo`]: Number(c.proximo_numero), csc_enviado: true }); return { gravada: true }; },
  };
  const celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: 740 }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s)), sessao);
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    if (metodo === "OPTIONS") return rota.fulfill({ status: 204, headers });
    if (url.pathname.startsWith("/auth/v1/user")) return rota.fulfill({ json: user, headers });
    if (url.pathname.startsWith("/auth/v1/token")) return rota.fulfill({ json: sessao, headers });
    const nome = url.pathname.split("/").pop();
    if (url.pathname.includes("/functions/v1/")) {
      const corpo = req.postDataJSON();
      estado.funcoes.push({ nome, corpo });
      const recusa = estado.responder[nome];
      if (recusa) return rota.fulfill({ status: recusa.status, json: { error: recusa.error }, headers });
      return rota.fulfill({ json: funcoes[nome]?.(corpo) ?? {}, headers });
    }
    if (url.pathname.includes("/rpc/")) {
      const corpo = req.postDataJSON(); estado.rpcs.push({ nome, corpo });
      const r = rpcs[nome]?.(corpo) ?? null;
      return r?.erro ? rota.fulfill({ status: 404, json: { message: "função não existe" }, headers }) : rota.fulfill({ json: r, headers });
    }
    if (metodo !== "GET") return rota.fulfill({ status: 403, json: {}, headers });
    if (nome === "fiscal_config") return rota.fulfill({ json: { id: "cfg", user_id: DONO, empresa_id: null, ambiente: estado.ambiente, spedy_company_id: "e", regime_tributario: "simples_nacional", serie_nfce: "1", serie_nfe: "1", certificado_status: "valido", certificado_validade: "2030-01-01" }, headers });
    if (nome === "notas_fiscais") return rota.fulfill({ json: /nfce/.test(url.search) && estado.nota ? [estado.nota] : [], headers });
    const t = tabelas[nome], unico = (req.headers().accept ?? "").includes("vnd.pgrst.object");
    return rota.fulfill({ json: t === undefined ? [] : unico ? t : t === null ? [] : [t].flat(), headers });
  });
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`http://127.0.0.1:8263/dev/produtos-producao.html?tela=${tela}&tema=${tema}&idioma=${idioma}`);
  return { ctx, pg, estado, erros };
}
const notaBase = () => ({ id: "n1", tipo: "nfce", ambiente: "producao", status: "autorizada", tentativa: 1, numero: null, motivo_erro: null, incerto: false, xml_url: null, pdf_url: null, created_at: "2027-01-04T12:00:00Z", motivo_cancelamento: null, cancelada_em: null, cancelamento_solicitado_em: null });

async function cenario(c) {
  const nome = `${c.largura}-${c.tema}-${c.idioma}`, es = c.idioma === "es";
  const linhas = [`\n${nome}`];
  const ok = (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m} ${v || x === undefined ? "" : JSON.stringify(x).slice(0, 500)}`); };
  const comum = async ({ pg, erros }, m) => {
    const sobra = await pg.evaluate(() => { const d = document.querySelector('[role="dialog"],[role="alertdialog"]') ?? document.documentElement; return d.scrollWidth - d.clientWidth; });
    ok(sobra <= 1, `${m}: sem rolagem lateral`, sobra);
    ok(!/nfse\.|perfisFiscais\.|\{\{/.test(await pg.locator("body").innerText()), `${m}: sem chave de tradução crua`);
    ok(erros.length === 0, `${m}: sem erro de página`, erros);
  };
  const foto = (pg, n) => pg.screenshot({ path: path.join(SAIDA, `${nome}-${n}.png`), fullPage: true });

  const os = async () => {
    const a = await abrir(c, "os"), { pg, estado } = a, id = (x) => pg.getByTestId(x);
    await id("aba-produtos").click({ timeout: 60000 });
    await pg.waitForFunction(() => document.querySelector('[data-testid="nota-produtos-emitir"]:not([disabled])'));
    ok((es ? /FACTURA REAL/ : /NOTA REAL/).test(await id("nota-produtos-aviso-real").innerText()) && await id("nota-produtos-aviso-teste").count() === 0, "OS liberada: diz que é nota REAL");
    await id("nota-produtos-emitir").click(); await id("nota-produtos-dialog-real").waitFor();
    ok(estado.funcoes.length === 0 && await id("nota-produtos-confirmar-real").isDisabled(), "abre o diálogo e só confirma com a caixa marcada");
    await pg.waitForFunction(() => /77/.test(document.querySelector('[data-testid="nota-produtos-resumo-real"]')?.textContent ?? ""));
    const resumo = await id("nota-produtos-resumo-real").innerText();
    ok(/40,00/.test(resumo) && /\*\*\*/.test(resumo) && !/52998224725/.test(resumo), "resumo com valor e documento mascarado", resumo);
    await comum(a, "diálogo real"); await foto(pg, "os-1-dialogo");
    await id("nota-produtos-checkbox-real").click(); await id("nota-produtos-confirmar-real").click();
    await pg.waitForFunction(() => document.querySelector('[data-testid="nota-produtos-status"]'));
    ok(JSON.stringify(estado.funcoes[0]) === JSON.stringify({ nome: "fiscal-produtos-emitir", corpo: { ordem_servico_id: "os-1", confirmarNotaReal: true } }), "emite com confirmarNotaReal", estado.funcoes[0]);
    await id("nota-produtos-atualizar").click();
    await id("nota-produtos-cancelar").waitFor();
    ok(await id("nota-produtos-atualizar").count() === 1 && await id("nota-produtos-pdf").count() === 1, "autorizada: consultar, PDF e cancelar");
    await id("nota-produtos-cancelar").click(); await id("dialog-cancelar-nfse").waitFor();
    const dlg = await id("dialog-cancelar-nfse").innerText();
    ok((es ? /plazo y reglas de la Sefaz/ : /O cancelamento tem prazo e regras da Sefaz\. Depois do prazo, fale com seu contador\./).test(dlg) && !/NFS-e/.test(dlg), "texto do prazo da Sefaz, sem falar de NFS-e", dlg);
    await id("cancelar-nfse-checkbox").click(); await id("cancelar-nfse-motivo").fill("curto demais");
    ok(await id("cancelar-nfse-continuar").isDisabled(), "motivo curto não continua");
    await id("cancelar-nfse-motivo").fill("Cliente desistiu da compra"); await comum(a, "diálogo de cancelamento"); await foto(pg, "os-2-cancelar");
    await id("cancelar-nfse-continuar").click();
    ok(!estado.funcoes.some((f) => f.nome === "fiscal-produtos-cancelar"), "ainda não pediu nada");
    await id("cancelar-nfse-confirmar").click();
    await id("nota-produtos-cancelamento").waitFor();
    ok(JSON.stringify(estado.funcoes.at(-1).corpo) === JSON.stringify({ nota_id: "n1", motivo: "Cliente desistiu da compra", confirmarCancelamento: true }), "pedido de cancelamento", estado.funcoes.at(-1));
    ok(await id("nota-produtos-status").getAttribute("data-status") === "autorizada" && await id("nota-produtos-cancelar").count() === 0, "aguardando: segue autorizada e sem repetir o pedido");
    await foto(pg, "os-3-aguardando");
    await id("nota-produtos-atualizar").click(); await id("nota-produtos-cancelada").waitFor();
    ok(await id("nota-produtos-emitir").count() === 1 && /05\/01\/2027/.test(await id("nota-produtos-cancelada").innerText()), "cancelada: mostra a data e volta a oferecer emitir");
    await comum(a, "OS"); await a.ctx.close();
  };

  const osFechada = async () => {
    for (const [m, inicial] of [["não liberada", { producao: { ...producaoPronta, decisao: "nao_decidida" } }], ["bloqueada", { producao: { ...producaoPronta, decisao: "bloqueada" } }], ["SQL não aplicado", { producao: null }]]) {
      const a = await abrir(c, "os", inicial), id = (x) => a.pg.getByTestId(x);
      await id("aba-produtos").click({ timeout: 60000 }); await id("nota-produtos-valor").waitFor();
      ok((es ? /todavía no está habilitada/ : /A nota de produtos em produção ainda não está liberada/).test(await id("nota-produtos-producao").innerText()) && await id("nota-produtos-emitir").isDisabled(), `OS ${m}: texto atual e botão travado`);
      if (m === "não liberada") { await comum(a, "OS não liberada"); await foto(a.pg, "os-4-nao-liberada"); }
      await a.ctx.close();
    }
    const t = await abrir(c, "os", { ambiente: "homologacao" }), id = (x) => t.pg.getByTestId(x);
    await id("aba-produtos").click({ timeout: 60000 });
    await t.pg.waitForFunction(() => document.querySelector('[data-testid="nota-produtos-emitir"]:not([disabled])'));
    ok(await id("nota-produtos-aviso-teste").count() === 1 && await id("nota-produtos-aviso-real").count() === 0, "homologação: continua nota de teste");
    await id("nota-produtos-emitir").click(); await id("nota-produtos-status").waitFor();
    ok(JSON.stringify(t.estado.funcoes[0].corpo) === '{"ordem_servico_id":"os-1"}' && !t.estado.rpcs.some((r) => r.nome === "fiscal_minha_producao_produtos"), "homologação: como antes, sem confirmarNotaReal", t.estado.funcoes[0]);
    await t.ctx.close();
    // Recusado: explica e deixa pedir de novo.
    const r = await abrir(c, "os", { nota: { ...notaBase(), numero: "9", xml_url: "x", pdf_url: "x", motivo_cancelamento: "Motivo anterior qualquer", motivo_erro: "O prazo da Sefaz para cancelar esta nota já passou. Fale com seu contador." } });
    await r.pg.getByTestId("aba-produtos").click({ timeout: 60000 });
    ok(await r.pg.getByTestId("nota-produtos-cancelamento").getAttribute("data-estado") === "recusado" && await r.pg.getByTestId("nota-produtos-cancelar").count() === 1, "cancelamento recusado: explica e permite tentar de novo");
    await foto(r.pg, "os-5-recusado"); await r.ctx.close();
  };

  const fiscal = async () => {
    const a = await abrir(c, "fiscal", { producao: { ...producaoVazia } }), { pg, estado } = a, id = (x) => pg.getByTestId(x);
    await id("secao-numeracao-produtos").waitFor({ timeout: 60000 });
    ok((es ? /exactamente/ : /exatamente como aparecem no portal da Sefaz, inclusive os zeros/).test(await id("csc-producao-ajuda").innerText()), "CSC: copiar igual ao portal da Sefaz");
    ok(await pg.locator("#numeracao-serie-nfce").isDisabled() && await pg.locator("#numeracao-serie-nfe").isEnabled(), "NFC-e espera o CSC; NF-e não");
    await pg.locator("#fiscal-csc-id").fill("000001"); await pg.locator("#fiscal-csc-token").fill(CSC); await id("csc-salvar").click();
    await id("csc-cadastrado").waitFor();
    ok(estado.funcoes[0].corpo.csc_id === "000001" && !(await pg.content()).includes(CSC), "CSC enviado com os zeros e some da tela");
    await pg.waitForFunction(() => !document.querySelector("#numeracao-serie-nfce").disabled);
    await pg.locator("#numeracao-serie-nfce").fill("1a"); await pg.locator("#numeracao-proximo-nfce").fill("101");
    ok(await pg.locator("#numeracao-serie-nfce").inputValue() === "1" && await id("numeracao-nfce-gravar").isDisabled(), "só números; não grava sem conferir");
    await id("numeracao-nfce-conferi").click(); await comum(a, "tela Fiscal"); await foto(pg, "fiscal-1"); await id("numeracao-nfce-gravar").click();
    await id("numeracao-nfce-gravada").waitFor();
    ok(JSON.stringify(estado.funcoes.at(-1).corpo) === JSON.stringify({ modelo: "nfce", serie: "1", proximo_numero: "101", confirmar: true }), "numeração enviada", estado.funcoes.at(-1));
    ok(/101/.test(await id("numeracao-nfce-gravada").innerText()) && await pg.locator("#numeracao-serie-nfce").count() === 0, "gravada: só mostra, sem campo");
    estado.responder["fiscal-produtos-numeracao"] = { status: 409, error: "O emissor já está em um número maior nesta série." };
    await pg.locator("#numeracao-serie-nfe").fill("1"); await pg.locator("#numeracao-proximo-nfe").fill("2"); await id("numeracao-nfe-conferi").click(); await id("numeracao-nfe-gravar").click();
    await pg.getByText("O emissor já está em um número maior nesta série.").waitFor();
    ok(await pg.locator("#numeracao-proximo-nfe").inputValue() === "2" && await id("numeracao-nfe").getAttribute("data-gravada") === "false", "recusa: mostra o motivo e mantém o digitado");
    await a.ctx.close();
    const n = await abrir(c, "fiscal", { producao: { ...producaoVazia, decisao: "nao_decidida" } });
    await n.pg.getByTestId("csc-motivo").waitFor({ timeout: 60000 });
    ok(await n.pg.getByTestId("secao-numeracao-produtos").count() === 0 && await n.pg.locator("#fiscal-csc-token").isDisabled(), "não liberada: sem numeração e CSC travado, com o motivo");
    await n.ctx.close();
  };

  const admin = async () => {
    const a = await abrir(c, "admin"), { pg, estado } = a, caixa = pg.getByTestId("produtos-producao");
    await caixa.waitFor({ timeout: 60000 });
    ok(await caixa.getAttribute("data-decisao") === "nao_decidida" && /Libera NFC-e\/NF-e com valor fiscal para esta loja\. Só libere depois de testar em homologação\./.test(await caixa.innerText()), "admin: não decidida, com o texto de ajuda");
    await comum(a, "painel admin"); await foto(pg, "admin-1");
    const gravou = () => estado.rpcs.filter((r) => r.nome === "fiscal_admin_definir_produtos_producao");
    await pg.getByRole("button", { name: "Liberar nota de produtos" }).click();
    ok(gravou().length === 0, "admin: liberar pede confirmação");
    await comum(a, "confirmação do admin"); await foto(pg, "admin-2");
    await pg.getByRole("button", { name: "Já testei, liberar" }).click();
    await pg.waitForFunction(() => document.querySelector('[data-testid="produtos-producao"]')?.getAttribute("data-decisao") === "liberada");
    ok(JSON.stringify(gravou()[0].corpo) === JSON.stringify({ p_user_id: DONO, p_decisao: "liberada" }) && /Falta na loja/.test(await pg.getByTestId("produtos-producao-falta").innerText()), "admin: libera e mostra o que falta", gravou());
    await pg.getByRole("button", { name: "Bloquear produtos" }).click();
    await pg.waitForFunction(() => document.querySelector('[data-testid="produtos-producao"]')?.getAttribute("data-decisao") === "bloqueada");
    ok(true, "admin: bloqueia"); await a.ctx.close();
  };
  const termos = async () => {
    const a = await abrir(c, "termos"), { pg, estado } = a, aviso = pg.getByTestId("aviso-termos-fiscais");
    await aviso.waitFor({ timeout: 60000 });
    ok(/v2-2027-01/.test(await aviso.innerText()) && /9\. Nota de produtos \(NFC-e e NF-e\)/.test(await aviso.innerText()), "termos: quem aceitou a v1 vê a v2, com o item da nota de produtos");
    ok(await pg.getByTestId("termos-fiscais-acoes").evaluate((e) => getComputedStyle(e).position) === "static", "termos: a barra do Aceitar não fica fixa sobre a tela Fiscal");
    await comum(a, "termos"); await foto(pg, "termos-1");
    await aviso.getByRole("checkbox").click(); await aviso.getByRole("button", { name: "Aceitar" }).click();
    await aviso.waitFor({ state: "detached" });
    ok(estado.funcoes[0].nome === "fiscal-termos-aceitar" && estado.funcoes[0].corpo.versao === "v2-2027-01", "termos: aceita e o aviso some");
    await a.ctx.close();
  };
  const r = await Promise.allSettled([os(), osFechada(), fiscal(), admin(), termos()]);
  r.forEach((x) => { if (x.status === "rejected") ok(false, `PAROU: ${x.reason.message.slice(0, 600)}`); });
  console.log(linhas.join("\n"));
}

// Dois cenários por vez.
const cenarios = [
  { largura: 360, tema: "claro", idioma: "pt" }, { largura: 360, tema: "escuro", idioma: "es" },
  { largura: 1280, tema: "escuro", idioma: "pt" }, { largura: 1280, tema: "claro", idioma: "es" },
];
for (const par of [cenarios.slice(0, 2), cenarios.slice(2)]) await Promise.all(par.map(cenario));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`);
process.exit(falhas ? 1 : 0);
