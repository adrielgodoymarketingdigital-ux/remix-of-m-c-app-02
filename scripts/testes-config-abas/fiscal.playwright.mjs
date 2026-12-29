// Aba Fiscal: o que foi digitado sobrevive à troca de seção; a filial só vê o aviso; quem não
// tem acesso vai para o Dashboard; o seletor matriz/filial continua valendo. Preparo em apoio.mjs.
import { abasNaTela, abrir, assentar, navegador } from "./apoio.mjs";
const BASE = process.argv[2] ?? "http://127.0.0.1:8275";
let feitos = 0, falhas = 0;
const ok = (v, m, x) => { feitos++; if (!v) falhas++; console.log(`  ${v ? "✓" : "✗"} ${m} ${v || x === undefined ? "" : JSON.stringify(x).slice(0, 300)}`); };
const secao = (pg, nome) => pg.getByRole("tab", { name: nome, exact: true }).click();
const FISCAL = ["Ativar o fiscal", "Empresa e certificado", "CSC", "Perfis fiscais", "Importar XML de compra"];

async function digitado() {
  const { ctx, pg, erros, gravacoes } = await abrir("dono com fiscal");
  await pg.goto(`${BASE}/configuracoes?aba=fiscal`); await assentar(pg);
  ok(JSON.stringify(await abasNaTela(pg, 1)) === JSON.stringify(FISCAL), "dono liberado: as 5 seções do Fiscal", await abasNaTela(pg, 1));
  ok(await pg.getByText("Status do Perfil").count() === 0 && await pg.locator("h1:visible").count() === 1, "sem os cartões do perfil e sem segundo título");
  await pg.locator("#fiscal-serie-nfse").fill("77");
  await secao(pg, "CSC"); await assentar(pg);
  ok(!(await pg.locator("#fiscal-serie-nfse").isVisible()) && await pg.getByText("CSC da NFC-e").first().isVisible(), "CSC: mostra só o CSC");
  await secao(pg, "Perfis fiscais"); await assentar(pg); await secao(pg, "Empresa e certificado"); await assentar(pg);
  ok(await pg.locator("#fiscal-serie-nfse").inputValue() === "77", "o que foi digitado continua ao voltar para Empresa");
  const ids = await pg.evaluate(() => { const t = [...document.querySelectorAll("[id]")].map((e) => e.id); return t.filter((x, i) => t.indexOf(x) !== i); });
  ok(ids.length === 0, "nenhum id repetido na página", ids);
  ok(gravacoes.filter((g) => /fiscal/.test(g.nome) && g.nome !== "fiscal-cidade-verificar").length === 0 && erros.length === 0, "nada gravado, sem erro de página", erros);
  await ctx.close();
}
async function filial() {
  const { ctx, pg } = await abrir("dono na filial, com fiscal", { largura: 375 });
  await pg.goto(`${BASE}/configuracoes?aba=fiscal`); await assentar(pg);
  ok(await pg.getByTestId("aviso-filial-fiscal").isVisible() && await pg.locator("#fiscal-regime").isDisabled(), "filial: aviso e campos travados");
  await secao(pg, "Ativar o fiscal"); await assentar(pg);
  ok(await pg.getByTestId("ativacao-filial").isVisible(), "filial: ativação só mostra o aviso");
  await pg.locator("main").getByRole("combobox").first().click(); await pg.getByRole("option", { name: /matriz/ }).click(); await assentar(pg);
  ok(await pg.getByTestId("ativacao-filial").count() === 0 && /aba=fiscal&secao=ativacao/.test(pg.url()), "seletor: ao voltar à matriz o aviso some e a seção continua", pg.url());
  await ctx.close();
}
async function semAcesso(papel) {
  const { ctx, pg } = await abrir(papel);
  await pg.goto(`${BASE}/configuracoes?aba=fiscal&secao=csc`); await assentar(pg);
  ok(new URL(pg.url()).pathname === "/dashboard", `${papel}: pedir a aba Fiscal leva ao Dashboard`, pg.url());
  await pg.goto(`${BASE}/configuracoes`); await assentar(pg);
  ok(!(await abasNaTela(pg, 0)).includes("Fiscal"), `${papel}: não vê a aba Fiscal`);
  await ctx.close();
}
const r = await Promise.allSettled([digitado(), filial(), ...["dono", "gerente de filial", "funcionário com todos os módulos"].map(semAcesso)]);
for (const x of r) if (x.status === "rejected") ok(false, `parou: ${x.reason.message.split("\n")[0]}`);
await navegador.close();
console.log(`${feitos - falhas}/${feitos} ok`); process.exit(falhas ? 1 : 0);
