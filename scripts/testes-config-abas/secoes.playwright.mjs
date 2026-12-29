// Seções trazidas do PDV, de Vendas e de Produtos: abrem o diálogo/tela de sempre e gravam no mesmo
// lugar, com o mesmo corpo da tela de origem. Preparo em apoio.mjs.
//   PLAYWRIGHT_PATH=<...> node scripts/testes-config-abas/secoes.playwright.mjs <pasta-saida> [base]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { abrir, assentar, navegador } from "./apoio.mjs";
const SAIDA = path.resolve(process.argv[2] ?? "capturas-config-secoes"), BASE = process.argv[3] ?? "http://127.0.0.1:8275";
mkdirSync(SAIDA, { recursive: true });
let feitos = 0, falhas = 0;
const ok = (v, m, x) => { feitos++; if (!v) falhas++; console.log(`  ${v ? "✓" : "✗"} ${m}${v || x === undefined ? "" : ` ${JSON.stringify(x).slice(0, 500)}`}`); };
const limpo = (g) => g.map(({ metodo, nome, corpo, busca }) => ({ metodo, nome, busca, corpo: JSON.stringify(corpo).replace(/"(updated_at|created_at)":"[^"]*"/g, '"$1":""') }));
const ADMIN = "admin com a nota de produtos conectada";

async function daSecao(papel, secao, agir, largura) {
  const a = await abrir(papel, { largura }), { pg } = a;
  await pg.goto(`${BASE}/configuracoes?aba=vendas&secao=${secao}`); await assentar(pg); a.gravacoes.length = 0;
  await agir(pg); await pg.waitForTimeout(600);
  const g = limpo(a.gravacoes); await a.ctx.close(); return { g, erros: a.erros };
}
async function doMenu(papel, rota, item, agir) {
  const a = await abrir(papel), { pg } = a;
  await pg.goto(`${BASE}${rota}`); await assentar(pg); a.gravacoes.length = 0;
  await pg.locator("main").getByRole("button", { name: "Configurações" }).first().click();
  await pg.getByRole("menuitem", { name: item }).click();
  await agir(pg); await pg.waitForTimeout(600);
  const g = limpo(a.gravacoes); await a.ctx.close(); return { g, erros: a.erros };
}
const layout = (titulo, cap) => async (pg) => {
  const d = pg.getByRole("dialog"); await d.getByText(titulo).first().waitFor();
  if (cap) await pg.screenshot({ path: path.join(SAIDA, `${cap}.png`) });
  await d.getByRole("combobox").first().click(); await pg.getByRole("option", { name: /80/ }).first().click();
  await d.getByRole("button", { name: "Salvar" }).click(); await d.waitFor({ state: "hidden" });
};
const fechar = (cap) => async (pg) => {
  await pg.getByTestId("pdv-ao-fechar").waitFor();
  if (cap) await pg.screenshot({ path: path.join(SAIDA, `${cap}.png`) });
  await pg.getByTestId("pdv-ao-fechar-emitir").click();
};
const CASOS = [
  ["layout do PDV", "layout", "config-layout-pdv", "/pdv", "Layout de Impressão", (c) => layout(/Layout - PDV/, c), "layout_pdv_config"],
  ["layout de Vendas", "layout", "config-layout-vendas", "/vendas", "Layout de Impressão", (c) => layout(/Layout/, c), "layout_vendas_config"],
  ["ao fechar a venda", "ao-fechar", "config-ao-fechar", "/pdv", "Ao fechar a venda", fechar, "pdv_ao_fechar"],
];
await Promise.all([...CASOS.flatMap(([nome, secao, id, rota, item, agir, campo]) => [375, 1280].map(async (largura) => {
  try {
    const [a, b] = await Promise.all([
      daSecao(ADMIN, secao, async (pg) => { await pg.getByTestId(id).click(); await agir(`${id}-${largura}`)(pg); }, largura),
      doMenu(ADMIN, rota, item, agir()),
    ]);
    ok(a.g.length > 0 && JSON.stringify(a.g).includes(campo) && JSON.stringify(a.g) === JSON.stringify(b.g), `${nome} (${largura}px): grava exatamente o mesmo que pela tela de origem (${campo})`, { a, b });
    ok(a.erros.length === 0, `${nome} (${largura}px): sem erro de página`, a.erros);
  } catch (e) { ok(false, `${nome} (${largura}px): ${e.message.split("\n")[0]}`); }
})),
(async () => {
  try {
    const { g } = await daSecao("dono", "estoque", async (pg) => { await pg.getByRole("spinbutton").or(pg.locator('main input[inputmode="numeric"]')).first().fill("7"); await pg.getByRole("button", { name: /Salvar/ }).last().click(); });
    ok(g.length === 1 && g[0].nome === "configuracao_estoque" && /"limite_baixo":7/.test(g[0].corpo), "estoque baixo: grava 7 em configuracao_estoque", g);
  } catch (e) { ok(false, `estoque baixo: ${e.message.split("\n")[0]}`); }
})(),
(async () => {
  const a = await abrir("dono"); await a.pg.goto(`${BASE}/configuracoes?aba=vendas&secao=taxas`); await assentar(a.pg);
  ok(await a.pg.getByText("Visa").first().isVisible(), "taxas de cartão: mostra a bandeira cadastrada"); await a.ctx.close();
})(),
(async () => {
  for (const [papel, n] of [["dono na filial, com fiscal", 1], ["dono", 0], ["gerente de filial", 0]]) {
    const a = await abrir(papel); await a.pg.goto(`${BASE}/configuracoes?aba=vendas&secao=layout`); await assentar(a.pg);
    ok((await a.pg.getByTestId("config-layout-matriz").count()) === n, `${papel}: aviso de que o layout é da matriz ${n ? "aparece" : "não aparece"}`); await a.ctx.close();
  }
})()]);
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`);
process.exit(falhas ? 1 : 0);
