// Rotas antigas do Fiscal (parâmetros, âncora, estado, quem não tem acesso), menu sem os itens que
// mudaram de lugar e saída do PDV com a venda aberta. Preparo em apoio.mjs.
//   PLAYWRIGHT_PATH=<...> node scripts/testes-config-abas/caminhos.playwright.mjs [base]
import { abrir, assentar, navegador } from "./apoio.mjs";
const BASE = process.argv[2] ?? "http://127.0.0.1:8275";
let feitos = 0, falhas = 0;
const ok = (v, m, x) => { feitos++; if (!v) falhas++; console.log(`  ${v ? "✓" : "✗"} ${m}${v || x === undefined ? "" : ` ${JSON.stringify(x).slice(0, 300)}`}`); };
const curta = (pg) => { const u = new URL(pg.url()); return u.pathname + u.search + u.hash; };
const ROTAS = [["", "empresa", "Empresa e certificado"], ["/ativacao", "ativacao", "Ativar o fiscal"], ["/xml-compra", null, "Entrada"]];

async function redirecionar(papel, largura) {
  const { ctx, pg, erros } = await abrir(papel, { largura });
  const veNotas = papel === "admin"; // Notas fiscais: só o admin do MecApp; os demais vão para o Dashboard
  for (const [rota, secao, nome] of ROTAS) {
    await pg.goto(`${BASE}/configuracoes/fiscal${rota}?lang=pt-BR&origem=email#alvo`); await assentar(pg);
    if (!secao && !veNotas) { ok(curta(pg) === "/dashboard", `${papel} ${largura}px: /configuracoes/fiscal${rota} → Dashboard`, curta(pg)); continue; }
    const destino = secao ? `/configuracoes?lang=pt-BR&origem=email&aba=fiscal&secao=${secao}#alvo` : "/notas-fiscais?lang=pt-BR&origem=email&aba=entrada#alvo";
    ok(curta(pg) === destino, `${papel} ${largura}px: /configuracoes/fiscal${rota} → ${secao ?? "Notas fiscais › Entrada"}, com parâmetros e âncora`, curta(pg));
    ok(await pg.getByRole("tab", { name: nome, exact: true }).getAttribute("data-state") === "active", `${papel} ${largura}px: ${nome} aberta`);
  }
  // Link de quando a importação era uma seção de Configurações: parâmetros, âncora, estado e Voltar.
  await pg.goto(`${BASE}/suporte`); await assentar(pg);
  await pg.evaluate(() => { history.pushState({ usr: { veioDe: "xml" }, key: "k0", idx: 1 }, "", "/configuracoes?aba=fiscal&secao=xml-compra&origem=email#alvo"); dispatchEvent(new PopStateEvent("popstate", { state: history.state })); });
  await assentar(pg);
  if (!veNotas) ok(curta(pg) === "/dashboard", `${papel} ${largura}px: ?aba=fiscal&secao=xml-compra → Dashboard`, curta(pg));
  else ok(curta(pg) === "/notas-fiscais?aba=entrada&origem=email#alvo" && await pg.evaluate(() => history.state?.usr?.veioDe) === "xml", `${papel} ${largura}px: ?aba=fiscal&secao=xml-compra → Notas fiscais › Entrada, com parâmetros e estado`, curta(pg));
  await pg.goBack(); await assentar(pg);
  ok(curta(pg) === "/suporte", `${papel} ${largura}px: Voltar não fica preso no link antigo da importação`, curta(pg));
  // Estado de navegação e botão Voltar: a rota antiga não fica no histórico.
  await pg.goto(`${BASE}/suporte`); await assentar(pg);
  await pg.evaluate(() => { history.pushState({ usr: { veioDe: "teste" }, key: "k1", idx: 1 }, "", "/configuracoes/fiscal"); dispatchEvent(new PopStateEvent("popstate", { state: history.state })); });
  await assentar(pg);
  ok(await pg.evaluate(() => history.state?.usr?.veioDe) === "teste" && curta(pg) === "/configuracoes?aba=fiscal&secao=empresa", `${papel} ${largura}px: estado de navegação preservado`, curta(pg));
  await pg.goBack(); await assentar(pg);
  ok(curta(pg) === "/suporte", `${papel} ${largura}px: Voltar sai do Fiscal sem ficar preso no redirecionamento`, curta(pg));
  if (largura < 600) await pg.getByRole("button", { name: /Menu|Mais/ }).last().click();
  await pg.waitForTimeout(600);
  const menu = await pg.evaluate(() => [...document.querySelectorAll('[data-tutorial="sidebar-configuracoes"]')].length);
  ok(menu > 0 && await pg.getByText("Importar XML de compra").count() === 0, `${papel} ${largura}px: menu com Configurações (alvo do tutorial) e sem Fiscal/Importar XML`, menu);
  ok(erros.length === 0, `${papel} ${largura}px: sem erro de página`, erros); await ctx.close();
}
async function semAcesso(papel) {
  const { ctx, pg } = await abrir(papel);
  for (const [rota] of ROTAS) { await pg.goto(`${BASE}/configuracoes/fiscal${rota}`); await assentar(pg); ok(curta(pg) === "/dashboard", `${papel}: /configuracoes/fiscal${rota} → Dashboard, como antes`, curta(pg)); }
  await ctx.close();
}
async function pdv(largura) {
  const { ctx, pg, erros } = await abrir("dono", { largura });
  const engrenagem = async () => { await pg.locator("main").getByRole("button", { name: "Configurações" }).first().click(); await pg.getByRole("menuitem", { name: "Configurações Gerais" }).click(); };
  await pg.goto(`${BASE}/pdv`); await assentar(pg); await engrenagem(); await assentar(pg);
  ok(curta(pg) === "/configuracoes?aba=vendas", `PDV vazio ${largura}px: vai direto para Vendas e PDV`, curta(pg));
  await pg.goto(`${BASE}/pdv`); await assentar(pg);
  await pg.locator('[data-walkthrough="pdv-adicionar-item"]').click();
  const d = pg.getByRole("dialog"); await d.waitFor();
  await d.getByRole("button", { name: /^Adicionar/ }).last().click();
  if (await d.isVisible()) await pg.keyboard.press("Escape");
  await d.waitFor({ state: "hidden" }); await assentar(pg);
  ok(await pg.locator("main").getByText("Película 3D").first().isVisible(), `PDV ${largura}px: item no carrinho`);
  const conf = pg.getByTestId("pdv-confirmar-saida");
  await engrenagem(); await conf.waitFor();
  await conf.getByRole("button", { name: "Continuar a venda" }).click(); await conf.waitFor({ state: "hidden" });
  ok(curta(pg) === "/pdv" && await pg.locator("main").getByText("Película 3D").first().isVisible(), `PDV ${largura}px: "Continuar a venda" fica no PDV com o item`, curta(pg));
  await engrenagem(); await conf.getByRole("button", { name: "Sair e perder a venda" }).click(); await assentar(pg);
  ok(curta(pg) === "/configuracoes?aba=vendas", `PDV ${largura}px: "Sair" abre Vendas e PDV`, curta(pg));
  ok(erros.length === 0, `PDV ${largura}px: sem erro de página`, erros); await ctx.close();
}
// De dois em dois: não sobrecarrega a máquina.
const fila = [() => redirecionar("dono com fiscal", 1280), () => redirecionar("admin", 375), () => semAcesso("dono"), () => semAcesso("funcionário só PDV"), () => semAcesso("dono plano Free"), () => pdv(1280), () => pdv(375)];
await Promise.all([0, 1].map(async () => { while (fila.length) { const f = fila.shift(); await f().catch((e) => ok(false, `parou: ${e.message.split("\n").slice(0, 3).join(" ")}`)); } }));
await navegador.close();
console.log(`${feitos - falhas}/${feitos} ok`); process.exit(falhas ? 1 : 0);
