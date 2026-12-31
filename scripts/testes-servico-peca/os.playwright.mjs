// Serviço com peça do estoque na OS Simplificada e na completa: gravação, estoque, edição, peça repetida,
// custo digitado, peça duplicada e quem não vê custos. 1280px/pt-BR e 375px/es.
//   npx vite build && npx vite preview --port 8275 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-servico-peca/os.playwright.mjs <pasta-saida> [base]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import ptBR from "../../src/locales/pt-BR/servicos.ts";
import es from "../../src/locales/es/servicos.ts";
import { abrirLoja, assentar, fim, navegador, ok, peca, servico, uuid } from "./apoio.mjs";
const SAIDA = process.argv[2] ?? "capturas-servico-peca", BASE = process.argv[3] ?? "http://127.0.0.1:8275";
mkdirSync(SAIDA, { recursive: true });

const TELA = "Tela iPhone 11 Premium";
const dados = (x = {}) => ({
  produtos: [], pecas: [peca(1, TELA), peca(2, "Conector de carga", { custo: 10, preco: 30 })],
  servicos: [servico(11, "Troca com peça", { preco: 90, peca_estoque_id: uuid(1) }), servico(12, "Limpeza", { custo: 5, preco: 50 })], ...x,
});

async function novaOS(app, tipo) {
  const { pg } = app;
  pg.setDefaultTimeout(5000);
  await pg.goto(`${BASE}/os`); await assentar(pg);
  await pg.getByRole("button", { name: /Nova OS/ }).first().click();
  await pg.getByRole("menuitem", { name: tipo }).click();
  await pg.getByRole("dialog").first().waitFor();
  const seguir = async () => { if (tipo === "Completa") { await pg.getByRole("button", { name: "Próximo" }).click(); await pg.waitForTimeout(250); } };
  await seguir();
  const nome = tipo === "Completa" ? pg.getByRole("dialog").locator("input").first() : pg.locator("#clienteNome");
  await nome.fill("Cliente Teste"); await seguir();
  await pg.getByRole("dialog").getByRole("combobox").filter({ hasText: /Selecione o tipo|Tipo/ }).first().click();
  await pg.getByRole("option", { name: "Nobreak" }).click(); await pg.waitForTimeout(300);
  for (const c of ["Marca", "Modelo"]) {
    if (await pg.locator(`input#dispositivo${c}`).count()) await pg.fill(`#dispositivo${c}`, "Genérico");
    else { await pg.locator(`#dispositivo${c}`).click(); await pg.getByRole("option", { name: /^\+? ?Outr[ao]/ }).click(); await pg.fill(`input#dispositivo${c}`, "Genérico"); }
  }
  await seguir(); await pg.fill("#defeitoRelatado", "Não liga"); await seguir(); await seguir();
}
const novoServico = async (pg, nome) => {
  await pg.getByRole("dialog").first().getByRole("button", { name: "Novo", exact: true }).click();
  await pg.fill("#nome-servico", nome);
};
const escolherPeca = async (pg, termo) => {
  await pg.locator("#origem-estoque").click();
  await pg.fill("#busca-peca-servico", termo);
  await pg.getByTestId("lista-pecas-estoque").getByRole("button").first().click();
};
const criar = async (pg) => { await pg.getByRole("button", { name: "Criar e Adicionar" }).click(); await pg.locator("#nome-servico").waitFor({ state: "detached" }); };
async function salvar(app, tipo) {
  const { pg } = app;
  if (tipo === "Completa" && await pg.getByRole("button", { name: "Próximo" }).count()) await pg.getByRole("button", { name: "Próximo" }).click();
  await pg.getByRole("button", { name: /^(Criar Ordem|Criar OS|Salvar|Salvar OS|Atualizar|Salvar Alterações|Finalizar.*)$/ }).last().click();
  await pg.waitForTimeout(2200);
  return app.tabelas.ordens_servico.at(-1);
}
const semSobra = (pg) => pg.evaluate(() => {
  const d = [...document.querySelectorAll('[role="dialog"]')].at(-1);
  return document.documentElement.scrollWidth <= innerWidth + 1 && (!d || d.scrollWidth <= d.clientWidth + 1);
});
const aPagar = (t) => t.contas.filter((c) => c.tipo === "pagar");
const vivas = (t) => t.vendas.filter((v) => !v.deleted_at);

async function fluxo(tipo, largura, idioma) {
  const nome = `${tipo} ${largura} ${idioma}`, t = (idioma === "es" ? es : ptBR).pecaVinculada;
  const app = await abrirLoja(idioma === "es" ? "admin" : "dono", { largura, altura: 800, idioma }, dados()) /* só o admin tem o idioma da conta aplicado */, { pg, tabelas } = app;
  const foto = (x) => pg.screenshot({ path: join(SAIDA, `${tipo}-${largura}-${idioma}-${x}.png`) });
  try {
    await novaOS(app, tipo);
    await novoServico(pg, "Troca de tela");
    ok(await pg.getByText(t.origemEstoque, { exact: true }).count() === 1, `${nome}: textos no idioma`);
    await escolherPeca(pg, "tela 11");
    await pg.fill("#preco-peca-servico", "200"); await pg.fill("#mao-de-obra-servico", "120");
    const total = await pg.getByTestId("total-servico-peca").innerText();
    ok(/\s320,00/.test(total) && /\s220,00/.test(total), `${nome}: total 320 e lucro 220`, total);
    ok(await semSobra(pg), `${nome}: diálogo sem sobra lateral`); await foto("novo-servico");
    await criar(pg);
    const linha = pg.getByTestId("peca-do-servico");
    ok((await linha.innerText()).includes(TELA), `${nome}: serviço mostra a peça`);
    ok(await semSobra(pg), `${nome}: OS sem sobra lateral`); await linha.scrollIntoViewIfNeeded(); await foto("os");
    const cadastro = tabelas.servicos.at(-1);
    ok(cadastro.custo === 0 && cadastro.preco === 120 && cadastro.peca_estoque_id === uuid(1), `${nome}: cadastro do serviço com o vínculo`, cadastro);
    const os = await salvar(app, tipo);
    const s = os?.avarias?.servicos_realizados?.[0], p = os?.avarias?.produtos_utilizados?.[0];
    ok(s?.preco === 120 && !s.custo && !s.peca_id && !s.peca_repassada && !s.peca_valor && s.linha_id, `${nome}: serviço gravado só com a mão de obra`, s);
    ok(p?.preco_total === 200 && p.custo_unitario === 100 && p.vinculos_servico?.[0]?.linha_id === s?.linha_id, `${nome}: peça gravada uma vez, com custo e vínculo`, os?.avarias?.produtos_utilizados);
    ok(Number(os?.total) === 320, `${nome}: total da OS 320`, os?.total);
    ok(tabelas.pecas[0].quantidade === 4 && vivas(tabelas).filter((v) => v.peca_id === uuid(1)).length === 1, `${nome}: estoque 5 → 4, uma saída`, [tabelas.pecas[0].quantidade, tabelas.vendas]);
    ok(aPagar(tabelas).length === 0, `${nome}: peça do estoque não gera conta a pagar`, tabelas.contas);
    ok(app.erros.length === 0, `${nome}: sem erro de página`, app.erros);
  } catch (e) { await foto("falhou"); ok(false, `${nome}: ${e.message.split("\n").slice(0, 4).join(" ")}`); }
  await app.ctx.close();
}

async function casos() {
  const app = await abrirLoja("dono", {}, dados()), { pg, tabelas } = app;
  try {
    await novaOS(app, "Simplificada");
    // Peça já lançada na lista; depois um serviço novo com a mesma peça.
    await pg.getByRole("combobox").filter({ hasText: "produto ou" }).click();
    await pg.getByRole("option", { name: new RegExp(TELA) }).click(); await pg.waitForTimeout(300);
    await novoServico(pg, "Serviço com a mesma peça"); await escolherPeca(pg, "tela");
    ok(await pg.getByTestId("peca-repetida").isVisible(), "repetida: avisa que a peça já está na OS");
    await pg.fill("#mao-de-obra-servico", "70");
    ok(/70,00/.test(await pg.getByTestId("total-servico-peca").innerText()), "repetida: não soma a peça de novo");
    await pg.screenshot({ path: join(SAIDA, "repetida.png") });
    await criar(pg);
    // Serviço do cadastro que já traz a mesma peça: pergunta e soma mais uma.
    await pg.getByRole("combobox").filter({ hasText: "serviço" }).first().click();
    await pg.getByRole("option", { name: /Troca com peça/ }).click();
    await pg.getByText(ptBR.pecaVinculada.mais_unidades).click();
    await pg.getByRole("button", { name: ptBR.pecaVinculada.adicionar }).click(); await pg.waitForTimeout(300);
    // Custo digitado: só o custo; não vira peça embutida (não trava a NFS-e).
    await novoServico(pg, "Custo digitado");
    const campos = pg.getByRole("dialog").last().locator("input[inputmode=decimal]");
    await campos.nth(0).fill("40"); await campos.nth(1).fill("90"); await criar(pg);
    // Lápis na linha com peça: só o preço, o custo não aparece.
    await pg.getByTitle("Editar valor").first().click().catch(() => pg.getByLabel("Editar valor").first().click());
    ok(await pg.getByText("Custo R$", { exact: true }).count() === 0, "lápis: linha com peça não oferece custo");
    await pg.keyboard.press("Enter"); await pg.waitForTimeout(200);
    const os = await salvar(app, "Simplificada"), ss = os?.avarias?.servicos_realizados ?? [], pp = os?.avarias?.produtos_utilizados ?? [];
    ok(pp.length === 1 && pp[0].quantidade === 2, "repetida: uma linha só, 2 unidades", pp);
    ok(ss.length === 3 && ss[2].preco === 90 && ss[2].custo === 40 && !("peca_valor" in ss[2]), "custo digitado: preço 90, custo 40, sem marca de peça", ss);
    ok(!ss[0]?.peca_valor && !ss[0]?.custo, "lápis: não criou custo no serviço", ss[0]);
    ok(Number(os?.total) === 70 + 90 + 90 + 360, "repetida: total soma cada coisa uma vez", os?.total);
    ok(tabelas.pecas[0].quantidade === 3, "repetida: estoque 5 → 3", tabelas.pecas[0].quantidade);
  } catch (e) { await pg.screenshot({ path: join(SAIDA, "casos-falhou.png") }); ok(false, `casos: ${e.message.split("\n").slice(0, 4).join(" ")}`); }
  await app.ctx.close();
}

async function reabrir() {
  const linha = uuid(77), cliente = { id: uuid(50), user_id: "00000000-0000-4000-8000-0000000000aa", nome: "Cliente Teste", telefone: "", deleted_at: null };
  const os = { id: uuid(60), numero_os: "100", user_id: cliente.user_id, empresa_id: null, cliente_id: cliente.id, cliente, status: "pendente", dispositivo_tipo: "Nobreak", dispositivo_marca: "Genérico", dispositivo_modelo: "M1", defeito_relatado: "Não liga", total: 320, is_teste: false, deleted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    avarias: { servicos_realizados: [{ id: uuid(11), nome: "Troca com peça", preco: 120, custo: 0, custo_confirmado: true, linha_id: linha, quantidade: 1, preco_unitario: 120, custo_unitario: 0 }], produtos_utilizados: [{ id: uuid(1), nome: TELA, tipo: "peca", quantidade: 1, preco_unitario: 200, custo_unitario: 100, preco_total: 200, vinculos_servico: [{ linha_id: linha, quantidade: 1 }] }], dados_pagamento: { subtotal: 320, desconto: 0, total: 320 } } };
  const venda = { id: uuid(70), user_id: cliente.user_id, tipo: "produto", peca_id: uuid(1), produto_id: null, quantidade: 1, total: 200, custo_unitario: 100, observacoes: "Peça/Produto utilizado na OS 100", cancelada: false, deleted_at: null, data: os.created_at };
  for (const remover of [false, true]) {
    const nome = remover ? "editar e tirar serviço + peça" : "editar sem mudar nada";
    const app = await abrirLoja("dono", {}, { ...dados(), clientes: [cliente], ordens_servico: [structuredClone(os)], vendas: [{ ...venda }] }), { pg, tabelas } = app;
    tabelas.pecas[0].quantidade = 4; pg.setDefaultTimeout(5000);
    try {
      await pg.goto(`${BASE}/os`); await assentar(pg);
      await pg.locator("tr").filter({ hasText: "#100" }).getByRole("button").nth(2).click(); // status, olho, lápis, ...
      await pg.getByText("Editar OS 100").waitFor();
      for (let i = 0; i < 6 && !(await pg.getByTestId("peca-do-servico").count()); i++) { await pg.getByRole("button", { name: "Próximo" }).click(); await pg.waitForTimeout(300); }
      ok(await pg.getByTestId("peca-do-servico").isVisible(), `${nome}: reabre com o vínculo`);
      if (remover) {
        await pg.getByTitle("Remover serviço").first().click().catch(() => pg.getByLabel("Remover serviço").first().click());
        await pg.screenshot({ path: join(SAIDA, "remover.png") });
        await pg.getByRole("button", { name: ptBR.pecaVinculada.removerTudo }).click();
      }
      const salva = await salvar(app, "Completa"), av = salva.avarias;
      if (remover) ok(av.produtos_utilizados.length === 0 && av.servicos_realizados.length === 0 && tabelas.pecas[0].quantidade === 5, `${nome}: peça volta ao estoque`, [av.produtos_utilizados, tabelas.pecas[0].quantidade]);
      else {
        ok(tabelas.pecas[0].quantidade === 4 && vivas(tabelas).length === 1, `${nome}: estoque intacto`, tabelas.pecas[0].quantidade);
        ok(JSON.stringify(av.produtos_utilizados[0].vinculos_servico) === JSON.stringify(os.avarias.produtos_utilizados[0].vinculos_servico) && av.servicos_realizados[0].linha_id === linha && Number(salva.total) === 320, `${nome}: vínculo e total mantidos`, av);
        ok(app.gravacoes.some((g) => g.nome === "ordens_servico" && g.metodo === "PATCH"), `${nome}: a OS foi mesmo regravada`);
        await pg.goto(`${BASE}/os`); await assentar(pg);
        await pg.locator("tr").filter({ hasText: "#100" }).getByRole("button").last().click();
        await pg.getByRole("menuitem", { name: "Imprimir" }).click();
        await pg.getByTestId("escolha-juntar-peca").waitFor();
        ok(await pg.getByTestId("aviso-peca-separada").count() === 0, "recibo: oferece \"só o total\", sem o aviso fiscal de peça separada");
        const via = pg.locator(".print-container, [class*=print-content], .print-only").filter({ hasText: "Troca com peça" }).first();
        const texto = async () => ((await via.count()) ? await via.textContent() : await pg.locator("body").evaluate((b) => b.textContent)).replace(/\s+/g, " ");
        const separado = await texto();
        await pg.locator('input[name="juntar-peca-recibo"][value=total]').check(); await pg.waitForTimeout(600);
        const junto = await texto(); await pg.screenshot({ path: join(SAIDA, "impressao-junto.png") });
        ok(separado.includes(TELA) && !junto.includes(TELA) && /320,00/.test(separado) && /320,00/.test(junto), "impressão: \"só o total\" tira a linha da peça e mantém o total", { separado: separado.slice(0, 200), junto: junto.slice(0, 200) });
      }
    } catch (e) { await pg.screenshot({ path: join(SAIDA, `reabrir-${remover}-falhou.png`) }); ok(false, `${nome}: ${e.message.split("\n").slice(0, 4).join(" ")}`); }
    await app.ctx.close();
  }
}

/** Na mesma OS: custo digitado "A Pagar" gera a conta do fornecedor; a peça do estoque, nenhuma. */
async function contaFornecedor(tipo) {
  const nome = `conta do fornecedor, ${tipo}`, fornecedor = { id: uuid(80), nome: "Parceira", ativo: true, user_id: "00000000-0000-4000-8000-0000000000aa", empresa_id: null, deleted_at: null };
  const app = await abrirLoja("dono", {}, { ...dados(), fornecedores: [fornecedor] }), { pg, tabelas } = app;
  try {
    await novaOS(app, tipo);
    await novoServico(pg, "Reparo de placa");
    const d = pg.getByRole("dialog").last(), campos = d.locator("input[inputmode=decimal]");
    await campos.nth(0).fill("150"); await campos.nth(1).fill("300");
    await d.getByRole("combobox").click(); await pg.getByRole("option", { name: "Parceira" }).click();
    await pg.locator("#a_pagar").click(); await pg.fill("#data-pagamento", "2027-02-15"); await criar(pg);
    await novoServico(pg, "Troca de tela"); await escolherPeca(pg, "tela 11"); await pg.fill("#mao-de-obra-servico", "120"); await criar(pg);
    ok(aPagar(tabelas).length === 0, `${nome}: nada é gravado antes de salvar a OS`, tabelas.contas);
    const os = await salvar(app, tipo), [placa, tela] = os?.avarias?.servicos_realizados ?? [], contas = aPagar(tabelas);
    ok(contas.length === 1 && Number(contas[0].valor) === 150 && contas[0].data === "2027-02-15" && contas[0].fornecedor_id === fornecedor.id && contas[0].os_numero === os?.numero_os, `${nome}: uma conta só, a do custo digitado`, contas);
    ok(placa?.custo === 150 && placa.peca_conta_id === contas[0]?.id && !("peca_valor" in placa), `${nome}: custo digitado sem marca de peça e ligado à conta`, placa);
    ok(tela?.preco === 120 && tela.linha_id && !tela.peca_conta_id && !tela.peca_status_pagamento, `${nome}: serviço da peça do estoque sem conta`, tela);
    ok(os?.avarias?.produtos_utilizados?.length === 1 && tabelas.pecas[0].quantidade === 4 && Number(os.total) === 600, `${nome}: peça é item normal, estoque 5 → 4, total 600`, [os?.total, tabelas.pecas[0].quantidade]);
  } catch (e) { await pg.screenshot({ path: join(SAIDA, `conta-${tipo}-falhou.png`) }); ok(false, `${nome}: ${e.message.split("\n").slice(0, 4).join(" ")}`); }
  await app.ctx.close();
}

/** Cadastrar peça nova de dentro do serviço: igual a uma que já existe. */
async function duplicada() {
  const app = await abrirLoja("dono", { largura: 375 }, dados()), { pg, tabelas } = app;
  try {
    await novaOS(app, "Simplificada"); await novoServico(pg, "Troca de tela");
    await pg.locator("#origem-estoque").click(); await pg.getByTestId("cadastrar-peca-nova").click();
    const d = pg.getByRole("dialog").last();
    await d.locator("input[name=nome], #nome").first().fill("tela  IPHONE 11, prêmium"); await pg.waitForTimeout(700);
    ok(await d.getByText(TELA).count() > 0, "duplicada: avisa ao digitar o nome");
    ok(await semSobra(pg), "duplicada: sem sobra em 375px"); await pg.screenshot({ path: join(SAIDA, "duplicada-375.png") });
    await d.getByRole("button", { name: /Usar/ }).first().click();
    await pg.waitForTimeout(400);
    ok(await pg.locator("#nome-servico").inputValue() === "Troca de tela", "duplicada: o que foi digitado no serviço continua lá");
    ok((await pg.getByTestId("peca-escolhida").innerText()).includes(TELA) && tabelas.pecas.length === 2, "duplicada: usa a que já existe, sem criar outra");
  } catch (e) { await pg.screenshot({ path: join(SAIDA, "duplicada-falhou.png") }); ok(false, `duplicada: ${e.message.split("\n").slice(0, 4).join(" ")}`); }
  await app.ctx.close();
}

const partes = { simplificada: () => fluxo("Simplificada", 1280, "pt-BR"), completa: () => fluxo("Completa", 1280, "pt-BR"), celular: () => fluxo("Simplificada", 375, "es"), completa375: () => fluxo("Completa", 375, "es"), casos, reabrir, duplicada, contaSimplificada: () => contaFornecedor("Simplificada"), contaCompleta: () => contaFornecedor("Completa") };
const pedidas = process.env.PARTES?.split(",") ?? Object.keys(partes);
for (let i = 0; i < pedidas.length; i += 3) await Promise.all(pedidas.slice(i, i + 3).map((p) => partes[p]()));
await navegador.close(); fim();
