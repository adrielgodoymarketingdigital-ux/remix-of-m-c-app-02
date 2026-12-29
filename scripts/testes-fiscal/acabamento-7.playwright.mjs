// Fiscal 7: botão Aceitar no celular (A), validade do certificado (B) e cópia do
// XML/PDF (D). Telas REAIS (dev/fiscal-acabamento.html), Supabase simulado aqui e
// rede externa bloqueada.
//
//   npx vite --port 8271 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-fiscal/acabamento-7.playwright.mjs <pasta-saida>
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");
const SAIDA = path.resolve(process.argv[2] ?? "capturas-fiscal-7");
mkdirSync(SAIDA, { recursive: true });
const DONO = "00000000-0000-4000-8000-0000000000aa", NOTA = "00000000-0000-4000-8000-0000000000b1", NOTA_P = "00000000-0000-4000-8000-0000000000b2";
let falhas = 0, feitos = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const hojeBR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const emDias = (n) => new Date(Date.parse(`${hojeBR}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });

async function abrir({ tela, largura, altura = 740, tema = "claro", idioma = "pt", ...o }) {
  const user = { id: DONO, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const sessao = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: DONO, exp, role: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "x", user };
  const nota = (id, tipo) => ({ id, tipo, status: o.statusNota ?? "autorizada", tentativa: 1, numero: "12", motivo_erro: null, incerto: false, xml_url: `${DONO}/${id}.xml`, pdf_url: `${DONO}/${id}.pdf`, created_at: "2026-12-20T12:00:00Z", motivo_cancelamento: null, cancelada_em: null, cancelamento_solicitado_em: null });
  const estado = { aceites: 0, funcoes: [], assinadas: [], copias: o.copias ?? [], copiaFunciona: o.copiaFunciona ?? true };
  const config = o.config === null ? [] : [{ id: "c1", user_id: DONO, empresa_id: null, ambiente: o.ambiente ?? "homologacao", ativo: false, spedy_company_id: "emp-falsa", certificado_status: "valido", certificado_validade: null, regime_tributario: "simples_nacional", ...o.config }];
  const celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  await ctx.addInitScript((s) => {
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s));
    window.__abertas = [];
    window.open = (u) => { window.__abertas.push(String(u)); return null; };
  }, sessao);
  await ctx.route("**/*", async (rota) => {
    const req = rota.request(), url = new URL(req.url()), metodo = req.method(), p = url.pathname;
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return rota.continue();
    if (!url.hostname.endsWith(".supabase.co")) return rota.abort();
    const json = (corpo, status = 200) => rota.fulfill({ status, json: corpo, headers });
    if (metodo === "OPTIONS") return rota.fulfill({ status: 204, headers });
    if (p.startsWith("/auth/v1/user")) return json(user);
    if (p.startsWith("/auth/v1/token")) return json(sessao);
    if (p.includes("/rpc/")) {
      const nome = p.split("/").pop();
      if (nome === "fiscal_meu_acesso") return json(o.visivel ?? true);
      if (nome === "fiscal_minha_producao") return json(o.producao ? [o.producao] : []);
      return json([]);
    }
    if (p.includes("/functions/v1/")) {
      const nome = p.split("/").pop();
      estado.funcoes.push({ nome, corpo: nome.includes("consultar") ? req.postDataJSON() : null });
      if (nome === "fiscal-termos-aceitar") { estado.aceites++; return json({ ok: true }); }
      if (nome.endsWith("-consultar")) {
        const id = req.postDataJSON().nota_id;
        if (estado.copiaFunciona) estado.copias = ["xml", "pdf"].map((tipo) => ({ tipo, nota_id: id, caminho: `${DONO}/${id}/${tipo}.${tipo}` }));
        return json({ nota: nota(id, "nfse"), copia: { pendentes: estado.copiaFunciona ? [] : ["xml", "pdf"], sem_xml_cancelamento: false } });
      }
      return json({});
    }
    if (p.startsWith("/storage/v1/object/sign/")) {
      estado.assinadas.push({ caminho: decodeURIComponent(p.replace("/storage/v1/object/sign/", "")), corpo: req.postDataJSON() });
      return json({ signedURL: `${p.replace("/storage/v1", "")}?token=falso` });
    }
    const filtro = (c) => (url.searchParams.get(c) ?? "").replace("eq.", "");
    if (metodo !== "GET") return json([], 403);
    if (p.endsWith("/fiscal_config")) return json(config);
    if (p.endsWith("/notas_fiscais_arquivos")) return o.copiasComErro ? json({ message: "tabela ausente" }, 404) : json(estado.copias.filter((c) => c.nota_id === filtro("nota_id")));
    if (p.endsWith("/notas_fiscais")) return json(filtro("tipo") === "nfse" ? [nota(NOTA, "nfse")] : [nota(NOTA_P, "nfce")]);
    if (p.endsWith("/ordens_servico")) return json([{ numero_os: "1", avarias: { servicos: [{ nome: "Troca de tela", preco: 100 }], produtos_utilizados: [{ id: "i1", nome: "Película", quantidade: 1, preco_unitario: 30, preco_total: 30, tipo: "produto" }] }, cliente: null }]);
    return json([]);
  });
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`http://127.0.0.1:8271/dev/fiscal-acabamento.html?tela=${tela}&tema=${tema}&idioma=${idioma}`);
  return { ctx, pg, estado, erros };
}

const relatorio = (nome) => {
  const linhas = [`\n${nome}`];
  return { linhas, ok: (c, m, x) => { feitos++; if (!c) falhas++; linhas.push(`  ${c ? "✓" : "✗"} ${m} ${c || x === undefined ? "" : JSON.stringify(x).slice(0, 400)}`); } };
};
const fecho = async ({ pg, erros, ctx }, ok, linhas) => {
  const s = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(s <= 1, "sem rolagem lateral", s);
  ok(!/validadeCertificado\.|nfse\.os\.|ativacaoFiscal\./.test(await pg.locator("body").innerText()), "sem chave de tradução crua");
  ok(erros.length === 0, "sem erro de página", erros);
  await ctx.close();
  console.log(linhas.join("\n"));
};

/** A: o Aceitar está na tela sem rolar, por cima de tudo, e aceita com um toque. */
async function termos({ largura, altura, tema, idioma }) {
  const nome = `termos-${largura}x${altura}-${tema}-${idioma}`, { linhas, ok } = relatorio(nome);
  const j = await abrir({ tela: "termos", largura, altura, tema, idioma, config: null }), { pg, estado } = j;
  const botao = pg.getByRole("button", { name: "Aceitar", exact: true });
  await botao.waitFor({ timeout: 60000 });
  await pg.waitForTimeout(400);
  const medir = () => botao.evaluate((b) => {
    const r = b.getBoundingClientRect(), nav = [...document.querySelectorAll("nav")].find((n) => getComputedStyle(n).position === "fixed" && n.offsetHeight > 0);
    const no = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { topo: r.top, fim: r.bottom, janela: innerHeight, nav: nav?.getBoundingClientRect().top ?? null, alcancavel: !!no && b.contains(no) || no === b };
  });
  if (largura < 1024) {
    const m = await medir();
    ok(m.nav !== null, "menu inferior presente (teste vale)", m);
    ok(m.topo >= 0 && m.fim <= (m.nav ?? 0), "Aceitar inteiro acima do menu inferior, sem rolar", m);
    // Fim da rolagem: o texto dos termos não fica preso atrás da barra.
    await pg.screenshot({ path: path.join(SAIDA, `${nome}.png`) });
    await pg.evaluate(() => { document.scrollingElement.scrollTo(0, 1e6); document.querySelectorAll("main").forEach((e) => e.scrollTo(0, 1e6)); });
    await pg.waitForTimeout(700); // rolagem suave
    await pg.screenshot({ path: path.join(SAIDA, `${nome}-fim.png`) });
    const livre = await pg.evaluate(() => document.querySelector('[data-testid="termos-fiscais-texto"]').getBoundingClientRect().bottom <= document.querySelector('[data-testid="termos-fiscais-acoes"]').getBoundingClientRect().top);
    ok(livre, "rolando até o fim, a barra não cobre o texto dos termos");
  } else {
    ok(await pg.getByTestId("termos-fiscais-acoes").evaluate((e) => getComputedStyle(e).position) === "static", "desktop: botão no lugar de sempre");
    await botao.scrollIntoViewIfNeeded();
    await pg.screenshot({ path: path.join(SAIDA, `${nome}.png`) });
  }
  ok(await botao.isDisabled(), "desligado antes de marcar Li e concordo");
  await pg.getByRole("checkbox").click();
  ok((await medir()).alcancavel, "nada por cima do botão", await medir());
  await botao.click();
  await pg.waitForTimeout(300);
  ok(estado.aceites === 1, "um toque aceita", estado.aceites);
  await fecho(j, ok, linhas);
}

/** B na tela Fiscal e no painel da OS. */
async function validade({ largura, tema, idioma }) {
  const { linhas, ok } = relatorio(`validade-${largura}-${tema}-${idioma}`);
  const es = idioma === "es";
  const aviso = (pg) => pg.getByTestId("aviso-validade-certificado");
  const casos = [
    [31, null, null], [30, "vence_em_breve", es ? /vence en 30 días/ : /vence em 30 dias\. Renove com sua certificadora e envie o novo aqui para não parar de emitir notas\./],
    [1, "vence_esta_semana", es ? /vence en 1 día\./ : /vence em 1 dia\./], [0, "vence_esta_semana", es ? /vence hoy/ : /vence hoje/],
    [-1, "vencido", es ? /venció el/ : /venceu em/], [null, null, null],
  ];
  await Promise.all(casos.map(async ([dias, situacao, texto]) => {
    const config = { certificado_validade: dias === null ? null : emDias(dias), certificado_status: dias === null ? null : "valido" };
    const f = await abrir({ tela: "fiscal", largura, tema, idioma, config });
    // Só mede depois da configuração carregada (antes disso o estado é "nao_conectado").
    await f.pg.locator(`[data-testid="conexao-emissor"][data-estado="${dias === null ? "falta_certificado" : "pronto"}"]`).waitFor({ timeout: 60000 });
    await f.pg.waitForTimeout(300);
    ok(situacao ? await aviso(f.pg).getAttribute("data-situacao") === situacao && texto.test(await aviso(f.pg).innerText()) : await aviso(f.pg).count() === 0, `Fiscal, ${dias} dias: ${situacao ?? "nenhum aviso"}`);
    const forms = await f.pg.locator("#fiscal-certificado-arquivo").count();
    ok(forms === (dias === 31 ? 0 : 1), `Fiscal, ${dias} dias: envio do certificado ${dias === 31 ? "escondido" : "disponível"}`, forms);
    if (situacao) await f.pg.screenshot({ path: path.join(SAIDA, `fiscal-${dias}-${largura}-${tema}-${idioma}.png`) });
    if (dias === 1) {
      await aviso(f.pg).getByRole("button").click();
      await f.pg.waitForTimeout(900);
      ok(await f.pg.getByTestId("conexao-emissor").evaluate((e) => { const t = e.getBoundingClientRect().top; return t >= 0 && t < innerHeight; }), "botão leva ao envio do certificado");
    }
    ok(f.erros.length === 0, `Fiscal, ${dias} dias: sem erro de página`, f.erros);
    await f.ctx.close();
  }));
  for (const [dias, espera] of [[8, false], [7, true], [-1, true]]) {
    const s = await abrir({ tela: "os", largura, tema, idioma, config: { certificado_validade: emDias(dias) } });
    await s.pg.getByTestId("nfse-os").waitFor({ timeout: 60000 });
    ok(await aviso(s.pg).count() === (espera ? 1 : 0), `OS, ${dias} dias: ${espera ? "aviso" : "nada"}`);
    if (espera) {
      await s.pg.getByTestId("aba-produtos").click();
      await s.pg.getByTestId("nota-produtos-os").waitFor();
      ok(await aviso(s.pg).isVisible(), `OS, ${dias} dias: aparece também na aba de produtos`);
    }
    await s.ctx.close();
  }
  console.log(linhas.join("\n"));
}

/** B: quem vê e de qual certificado. */
async function quemVe() {
  const { linhas, ok } = relatorio("validade: quem vê");
  const vencendo = { certificado_validade: emDias(3) };
  const f = await abrir({ tela: "os", largura: 360, config: vencendo, visivel: false });
  await f.pg.waitForTimeout(3000);
  ok(await f.pg.getByTestId("aviso-validade-certificado").count() === 0 && await f.pg.getByTestId("nfse-os").count() === 0, "sem acesso ao fiscal (funcionário): nada aparece");
  await f.ctx.close();
  const real = (dias) => ({ situacao: "liberada_admin", estado: "ativa", certificado_status: "valido", certificado_validade: emDias(dias) });
  const a = await abrir({ tela: "os", largura: 360, ambiente: "producao", config: vencendo, producao: real(200) });
  await a.pg.getByTestId("nfse-os").waitFor({ timeout: 60000 }); await a.pg.waitForTimeout(500);
  ok(await a.pg.getByTestId("aviso-validade-certificado").count() === 0, "dono em produção: o certificado de teste vencendo não avisa");
  await a.ctx.close();
  const b = await abrir({ tela: "fiscal", largura: 360, ambiente: "producao", config: { certificado_validade: emDias(200) }, producao: real(3) });
  await b.pg.getByTestId("aviso-validade-certificado").waitFor({ timeout: 60000 });
  ok(await b.pg.getByTestId("aviso-validade-certificado").getByRole("link").getAttribute("href") === "/configuracoes?aba=fiscal&secao=ativacao", "dono em produção: avisa pelo certificado real e leva à troca");
  await b.ctx.close();
  console.log(linhas.join("\n"));
}

/** D nos dois painéis. */
async function copia({ largura, tema, idioma }) {
  const nome = `copia-${largura}-${tema}-${idioma}`, { linhas, ok } = relatorio(nome);
  const es = idioma === "es";
  const j = await abrir({ tela: "os", largura, tema, idioma, config: { certificado_validade: emDias(200) } }), { pg, estado } = j;
  const painel = pg.getByTestId("nfse-os");
  const xml = es ? "Descargar XML" : "Baixar XML", pdf = es ? "Descargar PDF" : "Baixar PDF";
  await painel.getByTestId("copia-nota-pendente").waitFor({ timeout: 60000 });
  ok(await painel.getByText(es ? "Copia aún no guardada" : "Cópia ainda não guardada").isVisible(), "cópia pendente avisada");
  ok(es || await painel.getByText("O MecApp guarda uma cópia privada do XML e do PDF. Guarde também no seu contador: a guarda fiscal é sua obrigação.").isVisible(), "ajuda de uma linha");
  await painel.screenshot({ path: path.join(SAIDA, `${nome}-1-pendente.png`) });
  await painel.getByRole("button", { name: xml, exact: true }).click();
  await pg.waitForFunction(() => window.__abertas.length === 1);
  ok(estado.assinadas[0].caminho === `notas-fiscais/${DONO}/${NOTA}.xml` && estado.assinadas[0].corpo.expiresIn === 60, "sem cópia: baixa o arquivo antigo, 60 s", estado.assinadas[0]);

  estado.copiaFunciona = false;
  await painel.getByTestId("copia-nota-guardar").click();
  await pg.getByText(es ? /Todavía no fue posible guardar/ : /Ainda não foi possível guardar a cópia/).waitFor();
  ok(await painel.getByTestId("copia-nota-pendente").isVisible(), "falhou: continua pendente, nota intacta");
  estado.copiaFunciona = true;
  await painel.getByTestId("copia-nota-guardar").click();
  await painel.getByTestId("copia-nota-pendente").waitFor({ state: "detached" });
  ok(estado.funcoes.every((f) => f.nome === "fiscal-nfse-consultar" && f.corpo.nota_id === NOTA), "guardar só consulta, não emite", estado.funcoes);
  await painel.getByRole("button", { name: pdf, exact: true }).click();
  await pg.waitForFunction(() => window.__abertas.length === 2);
  const a = estado.assinadas.at(-1);
  ok(a.caminho === `notas-fiscais-arquivos/${DONO}/${NOTA}/pdf.pdf` && a.corpo.expiresIn === 60, "com cópia: baixa do bucket privado novo, 60 s", a);
  ok((await pg.evaluate(() => window.__abertas.at(-1))).includes("/object/sign/"), "URL assinada, nunca pública");
  await painel.screenshot({ path: path.join(SAIDA, `${nome}-2-guardada.png`) });

  await pg.getByTestId("aba-produtos").click();
  const prod = pg.getByTestId("nota-produtos-os");
  await prod.getByTestId("copia-nota-guardar").click();
  await prod.getByTestId("copia-nota-pendente").waitFor({ state: "detached" });
  ok(estado.funcoes.at(-1).nome === "fiscal-produtos-consultar" && estado.funcoes.at(-1).corpo.nota_id === NOTA_P, "nota de produtos: guarda pela consulta de produtos");
  await prod.getByTestId("nota-produtos-xml").click();
  await pg.waitForFunction(() => window.__abertas.length === 3);
  ok(estado.assinadas.at(-1).caminho === `notas-fiscais-arquivos/${DONO}/${NOTA_P}/xml.xml`, "nota de produtos: baixa o XML da cópia");
  await prod.screenshot({ path: path.join(SAIDA, `${nome}-3-produtos.png`) });
  await fecho(j, ok, linhas);
}

async function copiaEstados() {
  const { linhas, ok } = relatorio("cópia: outros estados");
  const s = await abrir({ tela: "os", largura: 360, copiasComErro: true, config: {} });
  await s.pg.getByTestId("nfse-os").getByRole("button", { name: "Baixar XML", exact: true }).waitFor({ timeout: 60000 }); await s.pg.waitForTimeout(2500);
  ok(await s.pg.getByTestId("copia-nota-pendente").count() === 0, "tabela fora do ar: baixa como antes, sem afirmar que falta cópia");
  await s.ctx.close();
  const c = await abrir({ tela: "os", largura: 360, config: {}, statusNota: "cancelada", copias: ["xml", "pdf", "xml_cancelamento"].map((tipo) => ({ tipo, nota_id: NOTA, caminho: `${DONO}/${NOTA}/${tipo}.${tipo === "pdf" ? "pdf" : "xml"}` })) });
  await c.pg.getByTestId("nfse-os").getByRole("button", { name: "Baixar XML do cancelamento" }).waitFor({ timeout: 60000 });
  ok(true, "cancelada: XML do cancelamento disponível");
  await c.ctx.close();
  const p = await abrir({ tela: "os", largura: 360, config: {}, statusNota: "processando" });
  await p.pg.getByTestId("nfse-os").waitFor({ timeout: 60000 }); await p.pg.waitForTimeout(500);
  ok(await p.pg.getByTestId("copia-nota").count() === 0, "processando: sem bloco de cópia");
  await p.ctx.close();
  console.log(linhas.join("\n"));
}

const quatro = [
  { largura: 360, tema: "claro", idioma: "pt" }, { largura: 360, tema: "escuro", idioma: "es" },
  { largura: 1280, tema: "escuro", idioma: "pt" }, { largura: 1280, tema: "claro", idioma: "es" },
];
const tarefas = [
  ...[[360, 568, "claro", "pt"], [360, 568, "escuro", "es"], [360, 640, "escuro", "pt"], [360, 640, "claro", "es"], [820, 1100, "claro", "pt"], [1280, 800, "escuro", "pt"], [1280, 800, "claro", "es"]]
    .map(([largura, altura, tema, idioma]) => () => termos({ largura, altura, tema, idioma })),
  ...quatro.map((c) => () => copia(c)), copiaEstados, quemVe, ...quatro.map((c) => () => validade(c)),
];
// Quatro de cada vez.
const fila = tarefas.map((t, i) => [i, t]);
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let item; (item = fila.shift());) {
    try { await item[1](); } catch (e) { falhas++; console.log(`FALHOU tarefa ${item[0]}`, e.message.slice(0, 700)); }
  }
}));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`);
process.exit(falhas ? 1 : 0);
