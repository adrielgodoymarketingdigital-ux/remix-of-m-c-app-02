// Notas fiscais no app DE VERDADE (build de produção) com o Supabase simulado: Saída, Entrada, ZIP,
// importação e links, em 1280px e 375px, pt-BR e es. Preparo (build e porta) em ../testes-config-abas/apoio.mjs.
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-notas-fiscais/telas.playwright.mjs <pasta-saida> [base]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { abrir, assentar, navegador } from "../testes-config-abas/apoio.mjs";
import { CNPJ_EMITENTE_FICTICIO, gerarXmlNfe } from "../testes-xml-compra/fixtures.ts";

const SAIDA = path.resolve(process.argv[2] ?? "capturas-notas-fiscais"), BASE = process.argv[3] ?? "http://127.0.0.1:8275";
mkdirSync(SAIDA, { recursive: true });
const EU = "00000000-0000-4000-8000-0000000000aa", OUTRA = "00000000-0000-4000-8000-0000000000cc", FILIAL = "00000000-0000-4000-8000-0000000000e2";
const PAPEL = "admin com a nota de produtos conectada"; // admin: pode trocar o idioma e a RLS o deixaria ler todas as lojas
let feitos = 0, falhas = 0;

const [ano, mes] = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()).split("-").map(Number);
const MES = `${ano}-${String(mes).padStart(2, "0")}`;
const noDia = (d, hora = "12:00") => `${MES}-${String(d).padStart(2, "0")}T${hora}:00-03:00`;
/** 23h30 do último dia do mês passado em Brasília: em UTC já é este mês. */
const mesPassado = new Date(new Date(`${MES}-01T00:00:00-03:00`).getTime() - 30 * 60_000).toISOString();
const uuid = (n) => `11111111-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OS1 = uuid(901), VENDA = uuid(902);

const saida = (n, extra) => ({ id: uuid(n), user_id: EU, empresa_id: null, tipo: "nfse", numero: null, serie: null, status: "autorizada", ambiente: "producao", origem: "os", origem_id: OS1, valor_total: 10, created_at: noDia(n), xml_url: null, pdf_url: null, motivo_erro: null, incerto: false, tentativa: 1, copias: [], ...extra });
const copias = (n, ...tipos) => tipos.map((tipo) => ({ tipo, caminho: `${EU}/${uuid(n)}/${tipo}.${tipo === "pdf" ? "pdf" : "xml"}` }));
const SAIDAS = () => [
  saida(1, { numero: "123", valor_total: 150.5, copias: copias(1, "xml", "pdf"), cliente_final: "NOME DO CLIENTE" }),
  saida(2, { tipo: "nfce", numero: "100", serie: "1", valor_total: 40, origem: "venda", origem_id: VENDA, xml_url: `${EU}/${uuid(2)}.xml`, pdf_url: `${EU}/${uuid(2)}.pdf` }),
  saida(3, { tipo: "nfe", numero: "7", serie: "1", status: "cancelada", valor_total: 99, copias: copias(3, "xml", "pdf", "xml_cancelamento") }),
  saida(4, { status: "rejeitada", valor_total: 70 }),
  saida(5, { tipo: "nfce", status: "processando", valor_total: 60 }),
  saida(6, { tipo: "nfce", numero: "101", serie: "1", valor_total: 9.5, origem: "venda", origem_id: VENDA }),
  saida(7, { numero: "55", ambiente: "homologacao", valor_total: 5000, copias: copias(7, "xml", "pdf") }),
  saida(8, { numero: "77", created_at: mesPassado, valor_total: 33, copias: copias(8, "xml", "pdf") }),
  saida(9, { numero: "666", user_id: OUTRA, valor_total: 6666, copias: copias(9, "xml") }),
];
const compra = (n, extra) => ({ id: uuid(100 + n), user_id: EU, empresa_id: null, emitente_nome: "Peças São João Ltda", emitente_cnpj: "11222333000181", numero: String(n), serie: "1", chave_acesso: String(n).padStart(44, "3"), data_emissao: noDia(n), valor_total_centavos: 12345, status: "concluida", xml_path: `${EU}/${String(n).padStart(44, "3")}.xml`, itens: [{ count: n }], created_at: noDia(n), ...extra });
const COMPRAS = () => [
  compra(1), compra(2, { emitente_nome: "Distribuidora Norte", emitente_cnpj: "12345678909", xml_path: null, valor_total_centavos: 1000 }), compra(3, { status: "cancelada", valor_total_centavos: 7700 }),
  compra(4, { empresa_id: FILIAL, emitente_nome: "Só da Filial" }), compra(5, { user_id: OUTRA, emitente_nome: "Outra Loja" }), compra(6, { data_emissao: mesPassado, emitente_nome: "Do mês passado" }),
];

/** Abre o app com as duas tabelas, o storage e a importação simulados como o Supabase responde. */
async function preparar(papel, opcoes, mudar = {}) {
  const a = await abrir(papel, opcoes);
  const e = { saidas: SAIDAS(), compras: COMPRAS(), consultas: [], assinadas: [], baixados: [], enviados: [], funcoes: [], rpcs: [], registros: [], falhar: () => false, atraso: 0, erroSaida: false, ...mudar };
  a.tabelas.ordens_servico = [{ id: OS1, numero_os: "000123", user_id: EU, deleted_at: null, created_at: noDia(1) }];
  a.tabelas.produtos[0].codigo_barras = "7891234567895";
  a.pg.on("console", (m) => e.registros.push(m.text()));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  const passa = (linha, params) => [...params].every(([c, v]) => {
    if (["select", "order", "limit", "offset"].includes(c)) return true;
    const [op, ...resto] = v.split("."), valor = resto.join(".");
    if (op === "eq") return String(linha[c]) === valor;
    if (op === "is") return linha[c] == null;
    if (op === "gte") return new Date(linha[c]) >= new Date(valor);
    if (op === "lte") return new Date(linha[c]) <= new Date(valor);
    return true;
  });
  await a.ctx.route(/supabase\.co\/(rest\/v1\/(notas_fiscais|notas_fiscais_arquivos|compras_xml_importadas)\b|rest\/v1\/rpc\/importar_nfe_compra|storage\/v1|functions\/v1)/, async (r) => {
    const req = r.request(), u = new URL(req.url()), json = (corpo, status = 200) => r.fulfill({ status, json: corpo, headers });
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers });
    const fim = u.pathname.split("/").pop();
    if (u.pathname.startsWith("/functions/v1/")) {
      const corpo = req.postDataJSON(); e.funcoes.push({ nome: fim, corpo });
      const n = e.saidas.find((x) => x.id === corpo?.nota_id);
      if (!n || !fim.endsWith("-consultar")) return json({});
      n.copias = copias(Number(n.id.slice(-12)), "xml", "pdf");
      return json({ nota: { ...n, copias: undefined }, copia: { pendentes: [], sem_xml_cancelamento: false } });
    }
    if (u.pathname.startsWith("/storage/v1/object/sign/")) {
      const caminho = decodeURIComponent(u.pathname.replace("/storage/v1/object/sign/", ""));
      if (req.method() !== "POST") return r.fulfill({ status: 200, contentType: "text/plain", body: "arquivo", headers });
      e.assinadas.push({ caminho, ...req.postDataJSON() });
      return json({ signedURL: `/object/sign/${caminho}?token=x` });
    }
    if (u.pathname.startsWith("/storage/v1/object/")) {
      const caminho = decodeURIComponent(u.pathname.replace("/storage/v1/object/", "").replace("authenticated/", ""));
      if (req.method() !== "GET") { e.enviados.push(caminho); return json({ Key: caminho, Id: "x" }); }
      e.baixados.push(caminho);
      return e.falhar(caminho) ? json({ message: "fora do ar" }, 500) : r.fulfill({ status: 200, contentType: "application/octet-stream", body: `conteudo de ${caminho}`, headers });
    }
    if (fim === "importar_nfe_compra") {
      const { payload } = req.postDataJSON(); e.rpcs.push(payload);
      if (e.rpcErro) return json(e.rpcErro, 409);
      e.compras.push(compra(50, { emitente_nome: "FORNECEDOR FICTICIO DE ACESSORIOS LTDA", chave_acesso: e.chave, numero: "1234", data_emissao: noDia(9), created_at: noDia(9), valor_total_centavos: 5000, xml_path: `${EU}/${e.chave}.xml`, itens: [{ count: 1 }] }));
      return json({ importacao_id: uuid(150), itens: 1, vinculados: 1, novos: 0, unidades: 10, custo_total_centavos: 5000, xml_anexado: true });
    }
    const deSaida = fim === "notas_fiscais";
    if (deSaida || fim === "compras_xml_importadas") e.consultas.push({ fim, busca: u.searchParams.toString(), dono: u.searchParams.get("user_id") });
    if (deSaida && /copias/.test(u.searchParams.get("select") ?? "")) {
      if (e.atraso) await new Promise((ok) => setTimeout(ok, e.atraso));
      if (e.erroSaida) return json({ message: "fora do ar" }, 500);
    }
    let linhas = (deSaida ? e.saidas : fim === "compras_xml_importadas" ? e.compras : []).filter((l) => passa(l, u.searchParams));
    linhas.sort((x, y) => new Date(y.data_emissao ?? y.created_at) - new Date(x.data_emissao ?? x.created_at));
    const ini = Number(u.searchParams.get("offset") ?? 0), max = Number(u.searchParams.get("limit") ?? 1000);
    linhas = linhas.slice(ini, ini + max);
    if ((req.headers().accept ?? "").includes("vnd.pgrst.object")) return linhas.length === 1 ? json(linhas[0]) : json({ code: "PGRST116", details: `${linhas.length} rows`, message: "0 rows" }, 406);
    return r.fulfill({ json: linhas, headers: { ...headers, "content-range": `0-${Math.max(0, linhas.length - 1)}/${linhas.length}` } });
  });
  return { ...a, e };
}

function relator(nome) {
  const linhas = [`\n${nome}`];
  return { linhas, ok: (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m}${v || x === undefined ? "" : ` ${JSON.stringify(x).slice(0, 500)}`}`); } };
}
const curta = (pg) => { const u = new URL(pg.url()); return u.pathname + u.search + u.hash; };
const visivel = (pg, id) => pg.locator(`[data-testid="${id}"]:visible`);
const idsNaTela = (pg, id) => visivel(pg, id).evaluateAll((x) => x.map((n) => Number(n.dataset.nota.slice(-12))));
const linha = (pg, id, n) => pg.locator(`[data-testid="${id}"][data-nota="${uuid(n)}"]:visible`);
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const limpo = (t) => t.replace(/\s+/g, " ").trim();
async function escolher(pg, campo, opcao) { await pg.locator(`#notas-filtro-${campo}`).click(); await pg.getByRole("option", { name: opcao, exact: true }).click(); }
async function semSobra(pg) { return pg.evaluate(() => { const m = document.querySelector("main"); return document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1 && m.scrollWidth - m.clientWidth <= 1 && [...m.querySelectorAll("table")].every((x) => x.parentElement.scrollWidth - x.parentElement.clientWidth <= 1); }); }
async function assinar(pg, botao) { const popup = pg.waitForEvent("popup"); await botao.click(); await (await popup).close(); }
async function baixarZip(pg) { const espera = pg.waitForEvent("download"); await visivel(pg, "notas-zip-gerar").click(); const d = await espera; return { nome: d.suggestedFilename(), arquivos: unzipSync(new Uint8Array(readFileSync(await d.path()))) }; }

async function telaSaida(largura, idioma) {
  const es = idioma === "es", { ok, linhas } = relator(`Saída ${largura}px ${idioma}`);
  const { ctx, pg, erros, e } = await preparar(PAPEL, { largura, idioma });
  try {
    await pg.goto(`${BASE}/notas-fiscais?lang=${idioma}`); await assentar(pg);
    ok(await pg.locator("main h1").innerText() === (es ? "Facturas" : "Notas fiscais"), "título", await pg.locator("main h1").innerText());
    ok(igual((await pg.getByRole("tab").allInnerTexts()).map(limpo), es ? ["Salida", "Entrada"] : ["Saída", "Entrada"]) && await pg.getByTestId("aba-saida").getAttribute("data-state") === "active", "duas abas, Saída aberta por padrão");
    ok(igual(await idsNaTela(pg, "nota-saida"), [6, 5, 4, 3, 2, 1]), "este mês, só as reais desta loja, mais novas primeiro (mês passado às 23h30 e outra loja ficam fora)", await idsNaTela(pg, "nota-saida"));
    const consultas = e.consultas.filter((c) => c.fim === "notas_fiscais" && /copias/.test(c.busca));
    ok(consultas.length > 0 && consultas.every((c) => c.dono === `eq.${EU}` && /empresa_id=is\.null/.test(c.busca)), "a consulta sempre filtra pela própria loja (matriz)", consultas);
    const totais = limpo(await visivel(pg, "notas-totais").innerText());
    ok(totais.includes(es ? "6 facturas · 3 autorizadas" : "6 notas · 3 autorizadas") && /200[.,]00/.test(totais), "total: 6 notas; soma só das autorizadas (150,50 + 40 + 9,50)", totais);
    ok((await pg.locator("main table:visible").count() > 0) === (largura >= 1280), largura >= 1280 ? "computador: tabela" : "celular: cartões");
    const t1 = limpo(await linha(pg, "nota-saida", 1).innerText());
    ok(/NFS-e 123/.test(t1) && /OS 000123/.test(t1) && /150[.,]50/.test(t1), "nota 123: tipo, número, OS e valor", t1);
    const situacao = async (n) => [await linha(pg, "nota-saida", n).locator('[data-testid="nota-copia"]').getAttribute("data-guardada").catch(() => null), await linha(pg, "nota-saida", n).getByTestId("nota-guardar").count(), await linha(pg, "nota-saida", n).getByTestId("nota-baixar-xml").count(), await linha(pg, "nota-saida", n).getByTestId("nota-baixar-pdf").count(), await linha(pg, "nota-saida", n).getByTestId("nota-baixar-xml_cancelamento").count()];
    ok(igual([await situacao(1), await situacao(2), await situacao(3)], [["sim", 0, 1, 1, 0], ["nao", 1, 1, 1, 0], ["sim", 0, 1, 1, 1]]), "cópia guardada, não guardada e cancelada com o XML do cancelamento", [await situacao(1), await situacao(2), await situacao(3)]);
    for (const n of [4, 5]) ok(await linha(pg, "nota-saida", n).getByTestId("nota-sem-download").count() === 1 && await linha(pg, "nota-saida", n).locator("button").count() === 0, `${n === 4 ? "rejeitada" : "em processamento"}: sem download`);
    const botoes = (await pg.locator("main button:visible").allInnerTexts()).join("|");
    ok(!/emitir|cancelar|reemitir|reintentar|anular/i.test(botoes), "nenhum botão de emitir, cancelar ou reemitir", botoes);
    ok(await semSobra(pg), "sem rolagem lateral");
    await pg.screenshot({ path: path.join(SAIDA, `saida-${largura}-${idioma}.png`), fullPage: true });

    await assinar(pg, linha(pg, "nota-saida", 1).getByTestId("nota-baixar-xml"));
    await assinar(pg, linha(pg, "nota-saida", 2).getByTestId("nota-baixar-pdf"));
    ok(igual(e.assinadas.map((x) => [x.caminho, x.expiresIn]), [[`notas-fiscais-arquivos/${EU}/${uuid(1)}/xml.xml`, 60], [`notas-fiscais/${EU}/${uuid(2)}.pdf`, 60]]), "XML e PDF por URL assinada de 60 s", e.assinadas);

    await visivel(pg, "notas-busca").fill("000123"); ok(igual(await idsNaTela(pg, "nota-saida"), [1]), "busca 000123 acha a 123");
    await visivel(pg, "notas-busca").fill("99999"); ok(limpo(await visivel(pg, "notas-vazio").innerText()) === (es ? "Ninguna factura con esos filtros" : "Nenhuma nota com esses filtros"), "busca sem resultado: aviso próprio");
    await visivel(pg, "notas-busca").fill("");
    await escolher(pg, "tipo", "NFC-e"); ok(igual(await idsNaTela(pg, "nota-saida"), [6, 5, 2]), "filtro de tipo");
    await escolher(pg, "status", "Autorizada"); ok(igual(await idsNaTela(pg, "nota-saida"), [6, 2]) && /49[.,]50/.test(await visivel(pg, "notas-totais").innerText()), "filtro de status soma ao de tipo; total acompanha");
    await escolher(pg, "tipo", "Todos"); await escolher(pg, "status", "Todos");
    await visivel(pg, "notas-periodo-mes_passado").click(); await assentar(pg);
    ok(igual(await idsNaTela(pg, "nota-saida"), [8]), "mês passado: a das 23h30 do último dia", await idsNaTela(pg, "nota-saida"));
    await visivel(pg, "notas-periodo-personalizado").click();
    ok(await visivel(pg, "notas-periodo-invalido").count() === 1, "personalizado sem datas: pede as datas");
    await pg.locator("#notas-inicio").fill(`${MES}-02`); await pg.locator("#notas-fim").fill(`${MES}-03`); await assentar(pg);
    ok(igual(await idsNaTela(pg, "nota-saida"), [3, 2]) && await semSobra(pg), "personalizado do dia 2 ao 3", await idsNaTela(pg, "nota-saida"));
    await pg.locator("#notas-inicio").fill("2020-01-01"); await pg.locator("#notas-fim").fill("2020-01-31"); await assentar(pg);
    ok((await visivel(pg, "notas-vazio").innerText()).includes(es ? "Ninguna factura en este período" : "Nenhuma nota neste período") && await visivel(pg, "notas-abrir-zip").isDisabled(), "período vazio: mensagem clara e ZIP desligado");
    await pg.screenshot({ path: path.join(SAIDA, `saida-vazio-${largura}-${idioma}.png`) });
    await visivel(pg, "notas-periodo-este_mes").click(); await assentar(pg);

    // ZIP: a 100 falha ao baixar e a 101 não tem cópia; as outras entram.
    e.falhar = (c) => c.includes(uuid(2));
    await visivel(pg, "notas-abrir-zip").click();
    const antes = limpo(await visivel(pg, "notas-zip").innerText());
    ok(/nfce-000101-001/.test(antes) && antes.includes(es ? "4 archivos en el ZIP" : "4 arquivos no ZIP"), "ZIP: antes de gerar já avisa a que não tem cópia", antes);
    const zip = await baixarZip(pg);
    ok(zip.nome === `notas-saida-${MES}.zip`, "nome do ZIP", zip.nome);
    ok(igual(Object.keys(zip.arquivos).sort(), ["nfe-000007-001-cancelamento.xml", "nfe-000007-001.xml", "nfse-000123.xml"]), "dentro do ZIP: as que baixaram, com número e série", Object.keys(zip.arquivos));
    ok(strFromU8(zip.arquivos["nfse-000123.xml"]).endsWith(`${uuid(1)}/xml.xml`), "conteúdo do arquivo certo");
    const depois = limpo(await visivel(pg, "notas-zip").innerText());
    ok(/nfce-000100-001/.test(depois) && /nfce-000101-001/.test(depois) && depois.includes(es ? "no fue posible descargarlo" : "não foi possível baixar"), "fim: lista as que ficaram fora e por quê", depois);
    ok(await semSobra(pg), "diálogo sem rolagem lateral");
    await pg.waitForTimeout(500);
    await pg.screenshot({ path: path.join(SAIDA, `zip-falha-${largura}-${idioma}.png`) });
    await visivel(pg, "notas-zip").getByRole("button", { name: es ? "Cerrar" : "Fechar" }).first().click(); await visivel(pg, "notas-zip").waitFor({ state: "hidden" });
    e.falhar = () => false;
    await visivel(pg, "notas-abrir-zip").click(); await pg.locator("#notas-zip-pdf").click();
    const comPdf = Object.keys((await baixarZip(pg)).arquivos);
    ok(comPdf.filter((x) => x.endsWith(".pdf")).length === 3 && comPdf.includes("nfce-000100-001.xml"), "com PDFs: 3 PDFs e, sem a falha, a 100 entra", comPdf);
    await visivel(pg, "notas-zip").getByRole("button", { name: es ? "Cerrar" : "Fechar" }).first().click(); await visivel(pg, "notas-zip").waitFor({ state: "hidden" });

    // Guardar cópia: a mesma função do painel da venda; nada é emitido.
    await linha(pg, "nota-saida", 2).getByTestId("nota-guardar").click(); await pg.waitForTimeout(300); await assentar(pg);
    ok(igual(e.funcoes.filter((f) => /nota|nfse|produto/.test(f.nome)).map((f) => f.corpo.nota_id), [uuid(2)]) && e.funcoes.every((f) => !/emitir|cancelar/.test(f.nome)), "Guardar cópia agora: uma consulta, nenhuma emissão", e.funcoes);
    ok(await linha(pg, "nota-saida", 2).locator('[data-guardada="sim"]').count() === 1, "a lista passa a mostrar a cópia guardada");

    // Notas de teste nunca se misturam.
    await visivel(pg, "notas-ambiente").getByRole("button").nth(1).click();
    ok(igual(await idsNaTela(pg, "nota-saida"), [7]) && await visivel(pg, "notas-aviso-teste").count() === 1, "notas de teste: separadas e com aviso");
    ok(!e.registros.some((x) => /NOME DO CLIENTE|autorizada/.test(x)), "nada das notas no console");
    ok(erros.length === 0, "sem erro de página", erros);
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); await pg.screenshot({ path: path.join(SAIDA, `parou-saida-${largura}-${idioma}.png`) }).catch(() => {}); }
  await ctx.close(); console.log(linhas.join("\n"));
}

async function telaEntrada(largura, idioma) {
  const es = idioma === "es", { ok, linhas } = relator(`Entrada ${largura}px ${idioma}`);
  const xml = gerarXmlNfe({ destCnpj: CNPJ_EMITENTE_FICTICIO === "11222333000181" ? "11222333000181" : undefined }), chave = /Id="NFe(\d{44})"/.exec(xml)[1];
  const { ctx, pg, erros, e } = await preparar(PAPEL, { largura, idioma }, { chave });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  try {
    await pg.goto(`${BASE}/configuracoes/fiscal/xml-compra?lang=${idioma}`); await assentar(pg);
    ok(curta(pg) === `/notas-fiscais?lang=${idioma}&aba=entrada`, "link antigo abre a Entrada e mantém ?lang", curta(pg));
    ok(igual(await idsNaTela(pg, "nota-entrada"), [103, 102, 101]), "este mês, só a matriz desta loja", await idsNaTela(pg, "nota-entrada"));
    ok(e.consultas.filter((c) => c.fim === "compras_xml_importadas").every((c) => c.dono === `eq.${EU}`), "a consulta filtra pela própria loja");
    const t1 = limpo(await linha(pg, "nota-entrada", 101).innerText()), t2 = limpo(await linha(pg, "nota-entrada", 102).innerText());
    ok(/Peças São João/.test(t1) && /11\.222\.333\/0001-81/.test(t1) && /123[.,]45/.test(t1) && t1.includes(es ? "1 artículo" : "1 item") && t1.includes(String(1).padStart(44, "3")), "fornecedor, CNPJ, valor, itens e chave", t1);
    ok(/123\.456\.789-09/.test(t2) && t2.includes(es ? "XML no adjuntado" : "XML não anexado") && await linha(pg, "nota-entrada", 102).getByTestId("nota-baixar-xml").count() === 0, "sem XML: aviso e nada de download", t2);
    const totais = limpo(await visivel(pg, "notas-totais").innerText());
    ok(totais.includes(es ? "2 facturas concluidas" : "2 notas concluídas") && /133[.,]45/.test(totais), "total só das concluídas", totais);
    ok(await semSobra(pg), "sem rolagem lateral");
    await pg.screenshot({ path: path.join(SAIDA, `entrada-${largura}-${idioma}.png`), fullPage: true });
    await assinar(pg, linha(pg, "nota-entrada", 101).getByTestId("nota-baixar-xml"));
    ok(e.assinadas.at(-1).caminho === `notas-compra-xml/${EU}/${String(1).padStart(44, "3")}.xml` && e.assinadas.at(-1).expiresIn === 60, "XML por URL assinada de 60 s", e.assinadas);
    await linha(pg, "nota-entrada", 101).getByTestId("nota-copiar-chave").click(); await pg.waitForTimeout(200);
    ok(await pg.evaluate(() => navigator.clipboard.readText()) === String(1).padStart(44, "3"), "copiar chave");
    for (const [busca, esperado] of [["pecas sao joao", [103, 101]], ["norte", [102]], ["000002", [102]], [String(3).padStart(44, "3"), [103]]]) {
      await visivel(pg, "notas-busca").fill(busca); ok(igual(await idsNaTela(pg, "nota-entrada"), esperado), `busca "${busca.slice(-14)}"`, await idsNaTela(pg, "nota-entrada"));
    }
    await visivel(pg, "notas-busca").fill("");
    await escolher(pg, "status", "Cancelada"); ok(igual(await idsNaTela(pg, "nota-entrada"), [103]) && await visivel(pg, "notas-abrir-zip").isDisabled(), "filtro de status; canceladas não vão no ZIP");
    await escolher(pg, "status", "Todos");
    await visivel(pg, "notas-abrir-zip").click();
    ok(await pg.locator("#notas-zip-pdf").count() === 0, "Entrada: sem opção de PDF");
    const zip = await baixarZip(pg), texto = limpo(await visivel(pg, "notas-zip").innerText());
    ok(zip.nome === `notas-entrada-${MES}.zip` && igual(Object.keys(zip.arquivos), [`${String(1).padStart(44, "3")}.xml`]) && texto.includes(es ? "XML no adjuntado" : "XML não anexado"), "ZIP: só a concluída com XML, nome = chave; a outra listada", [zip.nome, Object.keys(zip.arquivos), texto]);
    await visivel(pg, "notas-zip").getByRole("button", { name: es ? "Cerrar" : "Fechar" }).first().click(); await visivel(pg, "notas-zip").waitFor({ state: "hidden" });

    // Importar de verdade, voltar e ver a nota nova; depois a mesma nota outra vez.
    const ler = async () => { await pg.getByTestId("xml-input").setInputFiles({ name: "nota.xml", mimeType: "text/xml", buffer: Buffer.from(xml) }); await pg.getByTestId("xml-cabecalho").waitFor(); await assentar(pg); };
    await visivel(pg, "entrada-abrir-importacao").click(); await pg.getByTestId("leitor-xml-compra").waitFor();
    ok(new URL(pg.url()).searchParams.get("importar") === "1" && new URL(pg.url()).searchParams.get("lang") === idioma, "importação abre aqui dentro, com URL própria", curta(pg));
    await ler();
    ok(await semSobra(pg), "leitor sem rolagem lateral");
    await pg.screenshot({ path: path.join(SAIDA, `importar-${largura}-${idioma}.png`), fullPage: true });
    const motivos = await pg.getByTestId("xml-motivos-bloqueio").innerText().catch(() => "");
    ok(motivos === "", "nota pronta para confirmar", motivos);
    await pg.getByTestId("xml-confirmar-importacao").click(); await pg.getByTestId("xml-dialogo-confirmar").click(); await pg.getByTestId("xml-sucesso").waitFor();
    ok(e.rpcs.length === 1 && igual(e.enviados, [`notas-compra-xml/${EU}/${chave}.xml`]), "gravou uma vez, com o XML no bucket da loja", e.enviados);
    await visivel(pg, "entrada-voltar").click(); await assentar(pg);
    ok(!pg.url().includes("importar=") && igual(await idsNaTela(pg, "nota-entrada"), [150, 103, 102, 101]), "voltar: a nota nova já está na lista", await idsNaTela(pg, "nota-entrada"));
    await visivel(pg, "entrada-abrir-importacao").click(); await pg.getByTestId("leitor-xml-compra").waitFor(); await ler();
    ok(/Esta nota já foi importada em \d{2}\/\d{2}\/\d{4}/.test(await pg.locator("main").innerText()) && await pg.getByTestId("xml-confirmar-importacao").isDisabled().catch(() => true) && e.rpcs.length === 1, "mesmo XML de novo: \"já foi importada\" e nada gravado");
    await pg.screenshot({ path: path.join(SAIDA, `repetida-${largura}-${idioma}.png`), fullPage: true });
    ok(erros.length === 0, "sem erro de página", erros);
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); await pg.screenshot({ path: path.join(SAIDA, `parou-entrada-${largura}-${idioma}.png`) }).catch(() => {}); }
  await ctx.close(); console.log(linhas.join("\n"));
}

async function outros(largura) {
  const { ok, linhas } = relator(`Estados, limite, filial e links ${largura}px`);
  try {
    const a = await preparar(PAPEL, { largura }, { atraso: 1500 });
    await a.pg.goto(`${BASE}/notas-fiscais`); await visivel(a.pg, "notas-carregando").waitFor({ timeout: 20000 }); ok(true, "carregando visível");
    a.e.atraso = 0; await visivel(a.pg, "nota-saida").first().waitFor();
    // Links de origem.
    await linha(a.pg, "nota-saida", 1).getByTestId("nota-origem").click(); await a.pg.waitForTimeout(300);
    ok(new URL(a.pg.url()).pathname === "/os", "origem OS abre a OS", curta(a.pg));
    await a.pg.goto(`${BASE}/notas-fiscais`); await assentar(a.pg);
    await linha(a.pg, "nota-saida", 2).getByTestId("nota-origem").click(); await a.pg.getByRole("dialog").waitFor(); await assentar(a.pg);
    ok(curta(a.pg) === "/vendas", "origem Venda: abre Vendas com a nota daquela venda e limpa o endereço", curta(a.pg));
    await a.pg.screenshot({ path: path.join(SAIDA, `origem-venda-${largura}.png`) });
    ok(a.erros.length === 0, "sem erro de página", a.erros); await a.ctx.close();

    const muitas = Array.from({ length: 501 }, (_, i) => saida(1000 + i, { numero: String(i + 1), created_at: noDia(3), copias: copias(1000 + i, "xml", "pdf") }));
    const b = await preparar(PAPEL, { largura }, { saidas: muitas });
    await b.pg.goto(`${BASE}/notas-fiscais`); await assentar(b.pg);
    ok((await idsNaTela(b.pg, "nota-saida")).length === 25 && /1 de 21/.test(await visivel(b.pg, "notas-paginacao").innerText()), "501 notas: 25 por página, 21 páginas");
    await visivel(b.pg, "notas-paginacao").getByRole("button").nth(1).click(); ok(/2 de 21/.test(await visivel(b.pg, "notas-paginacao").innerText()), "próxima página");
    await visivel(b.pg, "notas-abrir-zip").click();
    ok(await visivel(b.pg, "notas-zip-limite").count() === 1 && await visivel(b.pg, "notas-zip-gerar").isDisabled() && b.e.baixados.length === 0, "501 arquivos: avisa o limite e não baixa nada");
    await b.ctx.close();

    const c = await preparar(PAPEL, { largura }, { erroSaida: true });
    await c.pg.goto(`${BASE}/notas-fiscais`); await visivel(c.pg, "notas-erro").waitFor({ timeout: 25000 });
    c.e.erroSaida = false; await visivel(c.pg, "notas-erro").getByRole("button").click(); await visivel(c.pg, "nota-saida").first().waitFor(); ok(true, "erro com \"Tentar de novo\", que funciona");
    await c.ctx.close();

    const d = await preparar("dono na filial, com fiscal", { largura });
    await d.pg.goto(`${BASE}/notas-fiscais?aba=saida`); await assentar(d.pg);
    ok(await visivel(d.pg, "notas-saida-filial").count() === 1 && await visivel(d.pg, "nota-saida").count() === 0, "filial: Saída só avisa que a filial não emite");
    await d.pg.getByTestId("aba-entrada").click(); await assentar(d.pg);
    ok(igual(await idsNaTela(d.pg, "nota-entrada"), [104]) && curta(d.pg) === "/notas-fiscais?aba=entrada", "filial: Entrada mostra só as compras dela", await idsNaTela(d.pg, "nota-entrada"));
    ok(d.e.consultas.filter((x) => x.fim === "notas_fiscais").length === 0, "filial: nem consulta as notas da matriz");
    await d.ctx.close();
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); }
  console.log(linhas.join("\n"));
}

// Três de cada vez: não sobrecarrega a máquina.
const fila = [...[1280, 375].flatMap((l) => ["pt-BR", "es"].flatMap((i) => [() => telaSaida(l, i), () => telaEntrada(l, i)])), () => outros(1280), () => outros(375)];
await Promise.all([0, 1, 2].map(async () => { while (fila.length) await fila.shift()(); }));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`); process.exit(falhas ? 1 : 0);
