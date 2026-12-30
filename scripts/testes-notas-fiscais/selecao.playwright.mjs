// Seleção de notas e "Exportar XML", no app DE VERDADE (build de produção) com o Supabase simulado,
// em 1280px e 375px, pt-BR e es. Nenhuma nota real. Preparo em ../testes-config-abas/apoio.mjs.
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-notas-fiscais/selecao.playwright.mjs <pasta-saida> [base]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { assentar, navegador } from "../testes-config-abas/apoio.mjs";
import { compra, copias, escolher, EU, idsNaTela, igual, limpo, linha, MES, noDia, PAPEL, preparar, saida, semSobra, uuid, visivel } from "./apoio.mjs";

const SAIDA = path.resolve(process.argv[2] ?? "capturas-notas-selecao"), BASE = process.argv[3] ?? "http://127.0.0.1:8275";
mkdirSync(SAIDA, { recursive: true });
let feitos = 0, falhas = 0;
function relator(nome) {
  const linhas = [`\n${nome}`];
  return { linhas, ok: (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m}${v || x === undefined ? "" : ` ${JSON.stringify(x).slice(0, 500)}`}`); } };
}
const HOJE = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const caixa = (pg, aba, n) => linha(pg, aba, n).getByTestId("nota-caixa");
const contador = async (pg) => (await visivel(pg, "notas-contador").count()) ? limpo(await visivel(pg, "notas-contador").innerText()) : null;
const marcadas = (pg, aba) => visivel(pg, aba).evaluateAll((x) => x.filter((n) => n.querySelector('[data-testid="nota-caixa"]').dataset.state === "checked").map((n) => Number(n.dataset.nota.slice(-12))));
const fechar = async (pg, es) => { await visivel(pg, "notas-zip").getByRole("button", { name: es ? "Cerrar" : "Fechar" }).first().click(); await visivel(pg, "notas-zip").waitFor({ state: "hidden" }); };
/** Clica em gerar e espera `quantos` downloads. */
async function baixar(pg, quantos) {
  const lista = []; const ouvir = (d) => lista.push(d); pg.on("download", ouvir);
  await visivel(pg, "notas-zip-gerar").click();
  await pg.locator('[data-testid="notas-zip"][data-fase="fim"]').waitFor();
  for (let i = 0; i < 50 && lista.length < quantos; i++) await pg.waitForTimeout(100);
  await pg.waitForTimeout(300); pg.off("download", ouvir);
  return Promise.all(lista.map(async (d) => ({ nome: d.suggestedFilename(), dentro: Object.keys(unzipSync(new Uint8Array(readFileSync(await d.path())))).sort() })));
}
const barraInteira = (pg) => visivel(pg, "notas-barra-selecao").evaluate((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...b.children].every((c) => { const f = c.getBoundingClientRect(); return f.left >= r.left && f.right <= r.right && c.scrollWidth <= c.clientWidth + 1; }); });
/** Área de toque: o que está sob a borda do quadrado de 44px marca a mesma caixa. */
const area = (loc) => loc.evaluate((c) => { const r = c.closest("label").getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });

async function telaSaida(largura, idioma) {
  const es = idioma === "es", { ok, linhas } = relator(`Seleção na Saída ${largura}px ${idioma}`);
  const { ctx, pg, erros, e } = await preparar(PAPEL, { largura, idioma });
  const S = "nota-saida";
  pg.setDefaultTimeout(10000);
  try {
    await pg.goto(`${BASE}/notas-fiscais?lang=${idioma}`); await assentar(pg);
    ok(await visivel(pg, "nota-caixa").count() === 6 && await contador(pg) === null, "uma caixa por nota; sem seleção, sem barra");
    ok(igual(await area(caixa(pg, S, 1)), [44, 44]), "área de toque de 44px", await area(caixa(pg, S, 1)));
    for (const [n, texto] of [[4, es ? "Sin XML: factura no autorizada" : "Sem XML: nota não autorizada"], [5, es ? "Aún sin XML: factura en proceso" : "Ainda sem XML: nota em processamento"], [6, es ? "XML aún no guardado" : "XML ainda não guardado"]]) {
      ok(await caixa(pg, S, n).isDisabled(), `nota ${n} sem XML: caixa desligada`);
      if (largura < 1280) ok(limpo(await linha(pg, S, n).getByTestId("nota-motivo-caixa").innerText()) === texto, "motivo escrito no cartão", texto);
      else {
        await linha(pg, S, n).getByTestId("nota-caixa-area").hover();
        const dica = pg.getByRole("tooltip"); await dica.waitFor();
        ok(limpo(await dica.innerText()) === texto, "motivo na dica", await dica.innerText());
        if (n === 5) await pg.screenshot({ path: path.join(SAIDA, `dica-${idioma}.png`) });
        await pg.mouse.move(700, 20, { steps: 8 }); await dica.waitFor({ state: "hidden" });
      }
    }
    const consultasAntes = e.consultas.length;

    // N = 1: XML direto, por URL assinada de 60 s.
    await caixa(pg, S, 1).evaluate((c) => c.scrollIntoView({ block: "center", behavior: "instant" })); await pg.waitForTimeout(200);
    const quadro = await caixa(pg, S, 1).evaluate((c) => { const r = c.closest("label").getBoundingClientRect(); return [r.x + 4, r.y + 4]; });
    await pg.mouse.click(...quadro);
    ok(await contador(pg) === (es ? "1 seleccionada" : "1 selecionada") && igual(await marcadas(pg, S), [1]), "tocar no canto da área marca a nota", await contador(pg));
    ok(limpo(await visivel(pg, "notas-exportar-selecao").innerText()) === "Exportar XML (1)", "botão com a quantidade");
    const popup = pg.waitForEvent("popup"); await visivel(pg, "notas-exportar-selecao").click(); await (await popup).close();
    ok(await visivel(pg, "notas-zip").count() === 0 && igual(e.assinadas.map((x) => [x.caminho, x.expiresIn]), [[`notas-fiscais-arquivos/${EU}/${uuid(1)}/xml.xml`, 60]]), "uma nota: XML direto, sem ZIP, URL de 60 s", e.assinadas);

    // Duas notas; a cancelada leva o XML do cancelamento.
    await caixa(pg, S, 3).click();
    ok(await contador(pg) === (es ? "2 seleccionadas" : "2 selecionadas"), "duas notas");
    ok(await semSobra(pg) && await barraInteira(pg), "sem rolagem lateral, e os botões cabem na barra");
    await pg.screenshot({ path: path.join(SAIDA, `saida-duas-${largura}-${idioma}.png`) });
    await visivel(pg, "notas-exportar-selecao").click();
    ok(await visivel(pg, "notas-zip-separados").count() === 0 && await pg.locator("#notas-zip-pdf").count() === 0, "só reais: nada de aviso de dois ZIPs; só XML");
    const [zip, ...mais] = await baixar(pg, 1);
    ok(mais.length === 0 && zip.nome === `notas-saida-selecao-${HOJE}.zip` && igual(zip.dentro, ["nfe-000007-001-cancelamento.xml", "nfe-000007-001.xml", "nfse-000123.xml"]), "um ZIP só com as escolhidas", zip);
    await fechar(pg, es);
    ok(await contador(pg) !== null, "a seleção continua depois de exportar");

    // Filtro, busca e período não apagam a seleção.
    await visivel(pg, "notas-busca").fill("99999");
    ok(await visivel(pg, "notas-vazio").count() === 1 && await contador(pg) === (es ? "2 seleccionadas" : "2 selecionadas"), "lista vazia pela busca: a barra continua");
    await visivel(pg, "notas-busca").fill("");
    await visivel(pg, "notas-periodo-mes_passado").click(); await assentar(pg);
    await caixa(pg, S, 8).click();
    ok(await contador(pg) === (es ? "3 seleccionadas" : "3 selecionadas"), "soma a do mês passado");
    await visivel(pg, "notas-periodo-este_mes").click(); await assentar(pg);
    ok(igual(await marcadas(pg, S), [3, 1]), "de volta ao mês: as duas marcadas", await marcadas(pg, S));

    // Mistura de reais e de teste: aviso antes, dois ZIPs.
    await visivel(pg, "notas-ambiente").getByRole("button").nth(1).click(); await caixa(pg, S, 7).click();
    ok(limpo(await visivel(pg, "notas-barra-selecao").innerText()).includes(es ? "Reales: 3 · De prueba: 1" : "Reais: 3 · De teste: 1"), "a barra separa reais e de teste");
    await visivel(pg, "notas-exportar-selecao").click();
    const aviso = limpo(await visivel(pg, "notas-zip-separados").innerText());
    ok(aviso.includes(es ? "2 archivos ZIP" : "2 arquivos ZIP") && await visivel(pg, "notas-zip-pacote").count() === 2 && e.baixados.length === 3, "avisa os dois ZIPs antes de baixar", aviso);
    await pg.waitForTimeout(300); await pg.screenshot({ path: path.join(SAIDA, `mistura-${largura}-${idioma}.png`) });
    const dois = (await baixar(pg, 2)).sort((x, y) => x.nome.localeCompare(y.nome));
    ok(igual(dois, [{ nome: `notas-saida-selecao-${HOJE}.zip`, dentro: ["nfe-000007-001-cancelamento.xml", "nfe-000007-001.xml", "nfse-000077.xml", "nfse-000123.xml"] }, { nome: `notas-saida-teste-selecao-${HOJE}.zip`, dentro: ["nfse-000055.xml"] }]), "dois ZIPs, cada nota no seu; a do mês passado foi junto", dois);
    ok(await visivel(pg, "notas-zip-salvar-de-novo").count() === 2, "no fim, um botão para cada ZIP");
    const outra = pg.waitForEvent("download"); await visivel(pg, "notas-zip-salvar-de-novo").nth(1).click();
    ok((await outra).suggestedFilename() === `notas-saida-teste-selecao-${HOJE}.zip`, "o segundo sai de novo com um toque");
    ok(await semSobra(pg), "diálogo sem rolagem lateral");
    await pg.screenshot({ path: path.join(SAIDA, `mistura-fim-${largura}-${idioma}.png`) });
    await fechar(pg, es);

    // Falha: uma fica de fora com o motivo; todas falham = erro claro.
    await visivel(pg, "notas-limpar-selecao").click();
    ok(await contador(pg) === null, "Limpar seleção");
    await visivel(pg, "notas-ambiente").getByRole("button").nth(0).click();
    await caixa(pg, S, 1).click(); await caixa(pg, S, 2).click();
    e.falhar = (c) => c.includes(uuid(2));
    await visivel(pg, "notas-exportar-selecao").click();
    const [parcial] = await baixar(pg, 1), fora = limpo(await visivel(pg, "notas-zip-fora").innerText());
    ok(igual(parcial.dentro, ["nfse-000123.xml"]) && /nfce-000100-001/.test(fora) && fora.includes(es ? "no fue posible descargarlo" : "não foi possível baixar"), "uma falha: o ZIP sai e diz qual ficou de fora e por quê", fora);
    await fechar(pg, es);
    e.falhar = () => true;
    await visivel(pg, "notas-exportar-selecao").click();
    const nada = await baixar(pg, 0);
    ok(nada.length === 0 && limpo(await visivel(pg, "notas-zip").innerText()).includes(es ? "El ZIP no se generó" : "O ZIP não foi gerado"), "todas falham: nenhum download e erro claro");
    await fechar(pg, es); e.falhar = () => false;

    // As abas não se misturam, e cada uma guarda a sua.
    await pg.getByTestId("aba-entrada").click(); await assentar(pg);
    ok(await contador(pg) === null && igual(await marcadas(pg, "nota-entrada"), []), "Entrada começa sem seleção");
    await caixa(pg, "nota-entrada", 101).click();
    ok(await contador(pg) === (es ? "1 seleccionada" : "1 selecionada"), "Entrada com a própria seleção");
    await pg.getByTestId("aba-saida").click(); await assentar(pg);
    ok(await contador(pg) === (es ? "2 seleccionadas" : "2 selecionadas") && igual(await marcadas(pg, S), [2, 1]), "de volta à Saída: as duas dela", await marcadas(pg, S));

    const novas = e.consultas.slice(consultasAntes);
    ok(novas.every((c) => c.dono === `eq.${EU}`) && e.funcoes.every((f) => f.nome === "meta-capi-event"), "nenhuma Edge Function fiscal (só a de visita, que todo o app já chama); toda leitura filtra pela própria loja", e.funcoes);
    const botoes = (await pg.locator("main button:visible").allInnerTexts()).join("|");
    ok(!/emitir|cancelar|reemitir|reintentar|anular/i.test(botoes), "nenhum botão de emitir, cancelar ou reemitir", botoes);
    ok(erros.length === 0, "sem erro de página", erros);
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); await pg.screenshot({ path: path.join(SAIDA, `parou-saida-${largura}-${idioma}.png`) }).catch(() => {}); }
  await ctx.close(); console.log(linhas.join("\n"));
}

async function telaEntrada(largura, idioma) {
  const es = idioma === "es", { ok, linhas } = relator(`Seleção na Entrada ${largura}px ${idioma}`), E = "nota-entrada";
  const { ctx, pg, erros, e } = await preparar(PAPEL, { largura, idioma });
  pg.setDefaultTimeout(10000);
  try {
    await pg.goto(`${BASE}/notas-fiscais?aba=entrada&lang=${idioma}`); await assentar(pg);
    ok(await caixa(pg, E, 102).isDisabled(), "sem arquivo guardado: caixa desligada");
    if (largura < 1280) ok(limpo(await linha(pg, E, 102).getByTestId("nota-motivo-caixa").innerText()) === (es ? "Sin XML guardado en esta compra" : "Sem XML guardado nesta compra"), "motivo escrito no cartão");
    await visivel(pg, "notas-caixa-pagina").click();
    ok(igual(await marcadas(pg, E), [103, 101]) && await visivel(pg, "notas-faixa-filtro").count() === 0, "selecionar a página pula a sem XML; página única não oferece o filtro", await marcadas(pg, E));
    ok(await semSobra(pg) && await barraInteira(pg), "sem rolagem lateral, e os botões cabem na barra");
    await pg.screenshot({ path: path.join(SAIDA, `entrada-${largura}-${idioma}.png`) });
    await visivel(pg, "notas-exportar-selecao").click();
    const [zip, ...mais] = await baixar(pg, 1), chave = (n) => `${String(n).padStart(44, "3")}.xml`;
    ok(mais.length === 0 && zip.nome === `notas-entrada-selecao-${HOJE}.zip` && igual(zip.dentro, [chave(1), chave(3)].sort()), "ZIP da Entrada, com a cancelada que foi marcada", zip);
    await fechar(pg, es);
    await caixa(pg, E, 103).click();
    ok(await visivel(pg, "notas-caixa-pagina").getAttribute("data-state") === "indeterminate", "página parcial: caixa do cabeçalho com traço");
    const popup = pg.waitForEvent("popup"); await visivel(pg, "notas-exportar-selecao").click(); await (await popup).close();
    ok(e.assinadas.length === 1 && e.assinadas[0].caminho === `notas-compra-xml/${EU}/${chave(1)}` && e.assinadas[0].expiresIn === 60, "uma nota: XML direto, URL de 60 s", e.assinadas);
    // Importar e voltar não perde a seleção.
    await visivel(pg, "entrada-abrir-importacao").click(); await pg.getByTestId("leitor-xml-compra").waitFor(); await visivel(pg, "entrada-voltar").click(); await assentar(pg);
    ok(igual(await marcadas(pg, E), [101]), "abrir a importação e voltar mantém a seleção");
    ok(erros.length === 0, "sem erro de página", erros);
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); await pg.screenshot({ path: path.join(SAIDA, `parou-entrada-${largura}-${idioma}.png`) }).catch(() => {}); }
  await ctx.close(); console.log(linhas.join("\n"));
}

async function paginas(largura, idioma) {
  const es = idioma === "es", { ok, linhas } = relator(`Páginas, filtro inteiro e limite ${largura}px ${idioma}`), S = "nota-saida";
  const muitas = Array.from({ length: 503 }, (_, i) => saida(1000 + i, { numero: String(i + 1), tipo: i < 60 ? "nfce" : "nfse", created_at: noDia(3), copias: copias(1000 + i, "xml"), ...(i === 5 || i === 502 ? { status: "processando", copias: [] } : {}) }));
  const { ctx, pg, erros, e } = await preparar(PAPEL, { largura, idioma }, { saidas: muitas });
  pg.setDefaultTimeout(10000);
  try {
    await pg.goto(`${BASE}/notas-fiscais?lang=${idioma}`); await assentar(pg);
    await escolher(pg, "tipo", "NFC-e");
    await visivel(pg, "notas-caixa-pagina").click();
    const daPagina = (await marcadas(pg, S)).length;
    ok((daPagina === 25 || daPagina === 24) && (await contador(pg)).startsWith(`${daPagina} `), "cabeçalho marca só esta página", daPagina);
    const oferta = visivel(pg, "notas-selecionar-filtro");
    ok(limpo(await oferta.innerText()) === (es ? "Seleccionar las 59 facturas del filtro" : "Selecionar todas as 59 notas do filtro"), "oferece o filtro inteiro (60, sendo 1 sem XML)", await oferta.innerText());
    ok(limpo(await visivel(pg, "notas-faixa-filtro").innerText()).includes(es ? "1 sin XML queda fuera" : "1 sem XML fica de fora"), "e diz que uma fica de fora");
    await pg.evaluate(() => window.scrollTo(0, 250)); await pg.waitForTimeout(200);
    await pg.screenshot({ path: path.join(SAIDA, `oferta-${largura}-${idioma}.png`) });
    await visivel(pg, "notas-paginacao").getByRole("button").nth(1).click();
    ok((await marcadas(pg, S)).length === 0 && (await contador(pg)).startsWith(`${daPagina} `), "próxima página: contador continua, caixas dela vazias");
    await caixa(pg, S, (await idsNaTela(pg, S))[3]).click();
    await visivel(pg, "notas-paginacao").getByRole("button").nth(0).click();
    ok((await marcadas(pg, S)).length === daPagina && (await contador(pg)).startsWith(`${daPagina + 1} `), "voltar: as marcadas continuam", await contador(pg));
    await visivel(pg, "notas-selecionar-filtro").click();
    ok((await contador(pg)).startsWith("59 ") && await visivel(pg, "notas-faixa-filtro").getAttribute("data-situacao") === "completo", "filtro inteiro: 59", await contador(pg));
    // A última nota e a paginação não ficam embaixo da barra.
    await pg.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await pg.waitForTimeout(200);
    const [fimLista, topoBarra] = [await visivel(pg, "notas-paginacao").boundingBox(), await visivel(pg, "notas-barra-selecao").boundingBox()];
    ok(fimLista.y + fimLista.height <= topoBarra.y, "a barra não cobre a paginação", [fimLista, topoBarra]);
    await pg.screenshot({ path: path.join(SAIDA, `fim-${largura}-${idioma}.png`) });

    await escolher(pg, "tipo", es ? "Todos" : "Todos");
    await visivel(pg, "notas-caixa-pagina").click();
    if (await visivel(pg, "notas-selecionar-filtro").count() === 0) await visivel(pg, "notas-caixa-pagina").click();
    await visivel(pg, "notas-selecionar-filtro").click();
    ok((await contador(pg)).startsWith("501 "), "501 selecionadas", await contador(pg));
    await visivel(pg, "notas-exportar-selecao").click();
    ok(await visivel(pg, "notas-zip-gerar").isDisabled() && limpo(await visivel(pg, "notas-zip-limite").innerText()).includes(es ? "Selecciona menos facturas" : "Selecione menos notas") && e.baixados.length === 0, "acima de 500: avisa e não baixa nada");
    await visivel(pg, "notas-zip-cancelar").click(); await visivel(pg, "notas-zip").waitFor({ state: "hidden" });
    await caixa(pg, S, (await marcadas(pg, S))[0]).click();
    await visivel(pg, "notas-exportar-selecao").click();
    const [zip] = await baixar(pg, 1);
    ok(zip.dentro.length === 500, "500 arquivos: gera", zip.dentro.length);
    ok(erros.length === 0, "sem erro de página", erros);
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); await pg.screenshot({ path: path.join(SAIDA, `parou-paginas-${largura}-${idioma}.png`) }).catch(() => {}); }
  await ctx.close(); console.log(linhas.join("\n"));
}

/** Trocar de filial zera; voltar não traz de volta. O seletor do menu só existe no computador. */
async function filial() {
  const { ok, linhas } = relator("Troca de filial 1280px"), E = "nota-entrada";
  const { ctx, pg } = await preparar("admin na filial", { largura: 1280 }, { compras: [compra(1), compra(2), compra(4, { empresa_id: "00000000-0000-4000-8000-0000000000e2" }), compra(5, { empresa_id: "00000000-0000-4000-8000-0000000000e2" })] });
  pg.setDefaultTimeout(10000);
  try {
    await pg.goto(`${BASE}/notas-fiscais?aba=entrada`); await assentar(pg);
    await visivel(pg, "notas-caixa-pagina").click();
    ok(await contador(pg) === "2 selecionadas", "duas da filial", await contador(pg));
    const trocar = async (de, para) => { await pg.getByRole("button", { name: de }).first().click(); await pg.getByRole("menuitem", { name: para }).first().click(); await assentar(pg); };
    await trocar(/Filial Sul/, /Minha Empresa|Loja Teste/);
    ok(igual(await idsNaTela(pg, E), [102, 101]) && await contador(pg) === null, "matriz: lista dela e nenhuma seleção", [await idsNaTela(pg, E), await contador(pg)]);
    await caixa(pg, E, 101).click();
    await trocar(/Minha Empresa|Loja Teste/, /Filial Sul/);
    ok(igual(await idsNaTela(pg, E), [105, 104]) && await contador(pg) === null, "de volta à filial: a seleção antiga não volta", await contador(pg));
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); await pg.screenshot({ path: path.join(SAIDA, "parou-filial.png") }).catch(() => {}); }
  await ctx.close(); console.log(linhas.join("\n"));
}

/** Gerando: botão com o estado, cancelar não baixa nada. */
async function gerando(largura) {
  const { ok, linhas } = relator(`Gerando e cancelar ${largura}px`), S = "nota-saida";
  const { ctx, pg, e } = await preparar(PAPEL, { largura });
  pg.setDefaultTimeout(10000);
  try {
    let soltar; const presa = new Promise((r) => { soltar = r; });
    await ctx.route(/storage\/v1\/object\/(?!sign)/, async (r) => { if (r.request().method() === "GET") await presa; await r.fallback(); });
    await pg.goto(`${BASE}/notas-fiscais`); await assentar(pg);
    await caixa(pg, S, 1).click(); await caixa(pg, S, 2).click();
    await visivel(pg, "notas-exportar-selecao").click(); await visivel(pg, "notas-zip-gerar").click();
    ok(limpo(await visivel(pg, "notas-zip-gerar").innerText()) === "Gerando..." && await visivel(pg, "notas-zip-gerar").isDisabled() && /0 de 2/.test(await visivel(pg, "notas-zip-progresso").innerText()), "botão \"Gerando...\" desligado e o progresso");
    let baixou = false; pg.on("download", () => { baixou = true; });
    await visivel(pg, "notas-zip-cancelar").click(); soltar(); await pg.waitForTimeout(800);
    ok(!baixou && await contador(pg) === "2 selecionadas", "cancelar: nenhum arquivo e a seleção continua");
    // Uma nota com o link falhando: aviso, sem janela.
    await caixa(pg, S, 2).click();
    await ctx.route(/storage\/v1\/object\/sign\//, (r) => (r.request().method() === "POST" ? r.fulfill({ status: 500, json: { message: "fora do ar" }, headers: { "access-control-allow-origin": "*" } }) : r.fallback()));
    await visivel(pg, "notas-exportar-selecao").click(); await pg.getByText("Não foi possível baixar o arquivo. Tente de novo.").waitFor();
    ok(e.assinadas.length === 0 && ctx.pages().length === 1, "uma nota e o link falha: erro claro");
  } catch (x) { ok(false, `parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); await pg.screenshot({ path: path.join(SAIDA, `parou-gerando-${largura}.png`) }).catch(() => {}); }
  await ctx.close(); console.log(linhas.join("\n"));
}

// Três de cada vez: não sobrecarrega a máquina.
const fila = [...[1280, 375].flatMap((l) => [...["pt-BR", "es"].flatMap((i) => [() => telaSaida(l, i), () => telaEntrada(l, i), () => paginas(l, i)]), () => gerando(l)]), filial];
await Promise.all([0, 1, 2].map(async () => { while (fila.length) await fila.shift()(); }));
await navegador.close();
console.log(`\n${MES}: ${feitos - falhas}/${feitos} ok`); process.exit(falhas ? 1 : 0);
