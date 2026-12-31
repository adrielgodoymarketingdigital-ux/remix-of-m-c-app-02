// Tela Serviços (vínculo novo, vínculo antigo, tirar a peça), aviso de duplicada em Produtos, quem não vê
// custos, serviço da matriz usado na filial e "só o total" na impressão. Preparo em os.playwright.mjs.
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-servico-peca/cadastros.playwright.mjs <pasta-saida> [base]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import ptBR from "../../src/locales/pt-BR/servicos.ts";
import es from "../../src/locales/es/servicos.ts";
import { abrirLoja, assentar, DONO, fim, MATRIZ, navegador, ok, peca, servico, uuid } from "./apoio.mjs";
const SAIDA = process.argv[2] ?? "capturas-servico-peca", BASE = process.argv[3] ?? "http://127.0.0.1:8275";
mkdirSync(SAIDA, { recursive: true });
const TELA = "Tela iPhone 11 Premium", t = ptBR.pecaVinculada;
const semSobra = (pg) => pg.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"]')].at(-1); return document.documentElement.scrollWidth <= innerWidth + 1 && (!d || d.scrollWidth <= d.clientWidth + 1); });
async function com(nome, papel, opcoes, dados, f) {
  const app = await abrirLoja(papel, opcoes, { produtos: [], ...dados });
  app.pg.setDefaultTimeout(5000);
  const foto = (x) => app.pg.screenshot({ path: join(SAIDA, `${x}.png`) });
  try { await f(app, foto); ok(app.erros.length === 0, `${nome}: sem erro de página`, app.erros); }
  catch (e) { await foto(`${nome.replace(/\W+/g, "-")}-falhou`); ok(false, `${nome}: ${e.message.split("\n").slice(0, 4).join(" ")}`); }
  await app.ctx.close();
}
const catalogo = () => ({
  pecas: [peca(1, TELA), peca(3, "Peça apagada", { deleted_at: "2026-07-01T00:00:00Z" }), peca(4, "Bateria")],
  servicos: [servico(11, "Limpeza", { custo: 5, preco: 50 }), servico(12, "Serviço antigo", { custo: 100, preco: 190, peca_id: uuid(1) }), servico(13, "Com vínculo", { preco: 70, peca_estoque_id: uuid(4) })],
});
const editar = async (pg, nome) => {
  const linha = pg.locator("tr, .rounded-lg, [class*=card]").filter({ hasText: nome }).last();
  await linha.getByRole("button").first().click(); await pg.getByRole("dialog").waitFor();
};

const partes = {
  servicos: () => com("Serviços 1280", "dono", {}, catalogo(), async ({ pg, tabelas, gravacoes }, foto) => {
    await pg.goto(`${BASE}/servicos`); await assentar(pg);
    const tela = await pg.locator("main").innerText();
    ok(tela.includes("Bateria") && tela.includes(TELA), "Serviços: lista mostra a peça do vínculo novo e do antigo"); await foto("servicos-lista");
    await pg.getByRole("button", { name: "Novo Serviço" }).first().click();
    const d = pg.getByRole("dialog");
    await d.getByRole("button", { name: t.cadastroEscolher }).click();
    ok(!(await pg.getByTestId("lista-pecas-estoque").innerText()).includes("apagada"), "Serviços: peça excluída não aparece");
    await pg.getByTestId("lista-pecas-estoque").getByRole("button", { name: /Tela/ }).click();
    ok(await d.getByText("Preço de Custo *").count() === 0 && await d.getByText(t.cadastroMaoDeObra).count() === 1, "Serviços: com peça, só a mão de obra"); await foto("servicos-novo");
    await d.locator("input[name=nome]").fill("Troca nova"); await d.locator("input[name=preco]").fill("130");
    await d.getByRole("button", { name: "Cadastrar" }).click(); await pg.waitForTimeout(700);
    const novo = tabelas.servicos.find((s) => s.nome === "Troca nova");
    ok(novo?.peca_estoque_id === uuid(1) && novo.produto_estoque_id === null && !novo.peca_id && Number(novo.preco) === 130 && Number(novo.custo) === 0, "Serviços: novo gravado com o vínculo", novo);
    // Sem mexer na peça, as colunas novas não vão na gravação.
    await editar(pg, "Limpeza"); await d.getByRole("button", { name: "Atualizar" }).click(); await pg.waitForTimeout(700);
    ok(!("peca_estoque_id" in gravacoes.at(-1).corpo), "Serviços: editar sem mexer na peça não envia as colunas novas", gravacoes.at(-1));
    // Vínculo antigo: segue como está até a pessoa trocar.
    await editar(pg, "Serviço antigo");
    ok(await d.getByText(t.antigaDica).isVisible(), "Serviços: avisa o vínculo antigo"); await foto("servicos-antigo");
    await d.getByRole("button", { name: "Atualizar" }).click(); await pg.waitForTimeout(700);
    ok(tabelas.servicos[1].peca_id === uuid(1) && Number(tabelas.servicos[1].custo) === 100, "Serviços: salvar o antigo não muda nada", tabelas.servicos.find((s) => s.nome === "Serviço antigo"));
    await editar(pg, "Serviço antigo"); await d.getByRole("button", { name: t.antigaTrocar }).click();
    await d.getByRole("button", { name: "Atualizar" }).click(); await pg.waitForTimeout(700);
    const trocado = tabelas.servicos.find((s) => s.nome === "Serviço antigo");
    ok(trocado.peca_id === null && trocado.peca_estoque_id === uuid(1) && Number(trocado.custo) === 0 && Number(trocado.preco) === 190, "Serviços: passar o antigo para o estoque", trocado);
    await editar(pg, "Com vínculo"); await d.getByRole("button", { name: t.cadastroRemover }).click();
    await d.getByRole("button", { name: "Atualizar" }).click(); await pg.waitForTimeout(700);
    ok(tabelas.servicos.find((s) => s.nome === "Com vínculo").peca_estoque_id === null, "Serviços: tirar a peça");
  }),
  celular: () => com("Serviços 375 es", "admin", { largura: 375, idioma: "es" }, catalogo(), async ({ pg }, foto) => {
    await pg.goto(`${BASE}/servicos`); await assentar(pg);
    await pg.getByRole("button", { name: /Novo Serviço|Nuevo/ }).first().click();
    await pg.getByRole("button", { name: es.pecaVinculada.cadastroEscolher }).click();
    await pg.getByTestId("lista-pecas-estoque").getByRole("button").first().waitFor();
    ok(await semSobra(pg), "Serviços 375 es: sem sobra lateral"); await foto("servicos-375-es");
  }),
  produtos: () => com("Produtos", "dono", {}, catalogo(), async ({ pg, tabelas }, foto) => {
    await pg.goto(`${BASE}/produtos`); await assentar(pg);
    await pg.getByRole("button", { name: "Novo Item" }).click();
    const d = pg.getByRole("dialog").first();
    await d.getByText("Peça", { exact: true }).first().click();
    await d.locator("input[name=nome], #nome").first().fill("tela iphone 11 original"); await pg.waitForTimeout(500);
    ok(await pg.getByTestId("aviso-duplicada").count() === 0, "Produtos: Original não é duplicada de Premium");
    await d.locator("input[name=nome], #nome").first().fill("TELA iPhone-11 premium"); await pg.waitForTimeout(500);
    ok(await pg.getByTestId("aviso-duplicada").count() === 1, "Produtos: avisa a mesma peça"); await foto("produtos-aviso");
    for (const campo of ["quantidade", "custo", "preco"]) { const c = d.locator(`input[name=${campo}], #${campo}`).first(); if (await c.count()) await c.fill("10"); }
    await d.getByRole("button", { name: /^(Cadastrar|Salvar|Criar)/ }).last().click(); await pg.waitForTimeout(600);
    ok(await pg.getByRole("alertdialog").isVisible() && tabelas.pecas.length === 3, "Produtos: salvar pergunta antes de criar"); await foto("produtos-pergunta");
    await pg.getByRole("alertdialog").getByRole("button", { name: /outra/i }).click(); await pg.waitForTimeout(800);
    ok(tabelas.pecas.length === 4, "Produtos: confirmando que é outra, cria", tabelas.pecas.length);
  }),
  // Funcionário com OS mas sem ver custos/lucros: escolhe a peça sem ver custo nem lucro.
  funcionario: () => com("Funcionário sem custos", "funcionário configurações + OS", {}, catalogo(), async ({ pg, tabelas }, foto) => {
    for (const l of [...tabelas.pecas, ...tabelas.servicos]) l.user_id = DONO;
    tabelas.loja_funcionarios[0].permissoes.recursos = { criar_servico_os: true, ver_custos: false, ver_lucros: false };
    await abrirNovoServico(pg);
    await pg.fill("#mao-de-obra-servico", "120");
    const d = await pg.getByRole("dialog").last().innerText();
    ok(d.includes("300,00") && !d.includes(t.lucro) && !/100,00/.test(d), "Funcionário: total sem custo nem lucro", d); await foto("funcionario");
  }),
  // Digitar no mesmo instante em que a peça é escolhida não pode emendar no preço do cadastro (180 + 200 = 180200).
  digitarRapido: () => com("Preço digitado na hora", "dono", {}, catalogo(), async ({ pg }) => {
    await abrirNovoServico(pg);
    const lidos = [];
    for (let i = 0; i < 24; i++) {
      await pg.getByTestId("peca-escolhida").getByRole("button").click();
      await pg.getByTestId("lista-pecas-estoque").getByRole("button", { name: /Tela/ }).waitFor();
      lidos.push(await pg.evaluate(async (jeito) => {
        [...document.querySelectorAll('[data-testid="lista-pecas-estoque"] button')].find((b) => /Tela/.test(b.textContent)).click();
        const campo = () => document.querySelector("#preco-peca-servico");
        while (!campo() || campo().disabled) await Promise.resolve(); // assim que o campo é liberado
        campo().focus(); campo().select();
        for (let n = 0; n < jeito; n++) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
        document.execCommand("insertText", false, "200");
        await new Promise((r) => setTimeout(r, 60));
        return campo().value;
      }, i % 4));
    }
    ok(lidos.every((v) => v === "200"), "Novo serviço: preço digitado logo após escolher a peça", lidos);
  }),
  // Serviço da matriz com peça que não é da filial: só a mão de obra, com aviso.
  filial: () => com("Filial", "dono na filial, com fiscal", {}, catalogo(), async ({ pg, tabelas }, foto) => {
    tabelas.pecas = tabelas.pecas.map((p) => ({ ...p, empresa_id: MATRIZ }));
    await abrirSimplificada(pg);
    await pg.getByRole("combobox").filter({ hasText: "serviço" }).first().click();
    await pg.getByRole("option", { name: /Com vínculo/ }).click(); await pg.waitForTimeout(600);
    ok(await pg.getByText(/não está no estoque desta loja/).first().isVisible() && await pg.getByTestId("peca-do-servico").count() === 0, "Filial: avisa e lança só a mão de obra"); await foto("filial");
  }),
};
async function abrirSimplificada(pg) {
  await pg.goto(`${BASE}/os`); await assentar(pg);
  await pg.getByRole("button", { name: /Nova OS/ }).first().click();
  await pg.getByRole("menuitem", { name: "Simplificada" }).click(); await pg.waitForTimeout(800);
}
async function abrirNovoServico(pg) {
  await abrirSimplificada(pg);
  await pg.getByRole("dialog").first().getByRole("button", { name: "Novo", exact: true }).click();
  await pg.fill("#nome-servico", "Troca"); await pg.locator("#origem-estoque").click();
  await pg.getByTestId("lista-pecas-estoque").getByRole("button", { name: /Tela/ }).click();
}
const pedidas = process.env.PARTES?.split(",") ?? Object.keys(partes);
await Promise.all(pedidas.map((p) => partes[p]()));
await navegador.close(); fim();
