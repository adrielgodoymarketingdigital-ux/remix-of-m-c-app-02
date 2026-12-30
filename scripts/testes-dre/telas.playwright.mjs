// Relatórios, Financeiro e Dashboard no app DE VERDADE (build de produção), Supabase simulado e
// dados fictícios: 1280px e 375px, pt-BR e es. O PDF baixado tem de bater com as telas.
//   npx vite build && npx vite preview --port 8431 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-dre/telas.playwright.mjs <pasta-saida> [base]
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { abrir, assentar, navegador } from "../testes-config-abas/apoio.mjs";
import { condicao, partir } from "./apoio.mjs";
import { lojaExemplo } from "./exemplo.mjs";

const SAIDA = process.argv[2] ?? "capturas-dre", BASE = process.argv[3] ?? "http://127.0.0.1:8431";
mkdirSync(SAIDA, { recursive: true });
const EU = "00000000-0000-4000-8000-0000000000aa", OUTRO = "00000000-0000-4000-8000-0000000000cc";
let falhas = 0;
const ok = (c, nome) => { if (!c) falhas++; console.log(`${c ? "OK  " : "FALHA"} ${nome}`); };

const [ano, mes] = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date()).split("-");
/** O exemplo é de novembro/2026: vai para o mês corrente, que é o que as telas abrem. */
const loja = (dono) => JSON.parse(JSON.stringify(lojaExemplo(dono)).replaceAll("2026-11-", `${ano}-${mes}-`));
const minha = loja(EU), alheia = loja(OUTRO);
const tabelas = Object.fromEntries(Object.keys(minha).map((t) => [t, [...minha[t], ...alheia[t].map((l) => ({ ...l, id: `x-${l.id}` }))]]));

async function preparar(papel, opcoes) {
  const a = await abrir(papel, opcoes), estado = { falhar: false };
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
  await a.ctx.route(/\/rest\/v1\/(vendas|ordens_servico|servicos|servicos_avulsos|vendas_avulsas|contas)\?/, (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const u = new URL(r.request().url()), nome = u.pathname.split("/").pop(), p = u.searchParams;
    if (estado.falhar) return r.fulfill({ status: 500, json: { message: "fora do ar" }, headers });
    const filtros = [...p].filter(([c]) => !["select", "order", "limit", "offset"].includes(c)).map(([c, v]) => {
      if (c === "or") { const f = partir(v.slice(1, -1)).map(condicao); return (l) => f.some((x) => x(l)); }
      if (v.startsWith("in.(")) { const lista = v.slice(4, -1).split(",").map((x) => x.replaceAll('"', "")); return (l) => lista.includes(String(l[c])); }
      if (v.startsWith("not.") && !v.startsWith("not.is.")) return () => true;
      return condicao(`${c}.${v}`);
    });
    const de = Number(p.get("offset") ?? 0);
    const linhas = tabelas[nome].filter((l) => filtros.every((f) => f(l))).slice(de, de + Number(p.get("limit") ?? 1000));
    return r.fulfill({ json: linhas, headers: { ...headers, "content-range": `0-${Math.max(0, linhas.length - 1)}/${linhas.length}` } });
  });
  return { ...a, estado };
}
const reais = (t) => Number(t.replace(/[^\d,-]/g, "").replace(",", "."));
const textoDoPDF = (arquivo) => [...readFileSync(arquivo).toString("latin1").matchAll(/\((.*?)(?<!\\)\) Tj/gs)].map((m) => m[1].replace(/\\([()\\])/g, "$1").replaceAll("\u00a0", " "));

for (const [largura, idioma] of [[1280, "pt-BR"], [375, "pt-BR"], [1280, "es"], [375, "es"]]) {
  const nome = `${largura}-${idioma}`;
  // Admin: só ele tem o idioma da conta aplicado (visibilidadeI18n).
  const { pg, ctx, erros, estado } = await preparar("admin", { largura, idioma });
  await pg.goto(`${BASE}/relatorios?lang=${idioma}`); await assentar(pg);
  await pg.getByRole("combobox").filter({ hasText: "Selecione" }).first().click();
  await pg.getByRole("option").nth(Number(mes) - 1).click();
  await assentar(pg);
  await pg.screenshot({ path: join(SAIDA, `relatorios-${nome}.png`), fullPage: true });
  ok(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1), `${nome}: sem rolagem lateral`);
  const botao = pg.locator("*:visible").getByText("Relatório Financeiro (DRE)", { exact: true }).first();
  const baixando = pg.waitForEvent("download", { timeout: 15000 });
  await botao.click();
  const arquivo = join(SAIDA, `dre-${nome}.pdf`);
  await (await baixando).saveAs(arquivo);
  const t = textoDoPDF(arquivo), v = (r) => reais(t[t.indexOf(r) + 1]);
  const [receita, custo, taxas, bruto, oper, liquido, porProduto] = idioma === "es"
    ? ["(+) Ingresos totales", "(-) Costo de productos/servicios", "(-) Comisiones de tarjeta", "(=) Ganancia bruta", "(-) Costos operativos", "(=) Ganancia neta", "Ganancia por producto"]
    : ["(+) Receita Total", "(-) Custo de Produtos/Serviços", "(-) Taxas de Cartão", "(=) Lucro Bruto", "(-) Custos Operacionais", "(=) Lucro Líquido", "Lucro por produto"];
  ok(v(receita) === 9569.6 && t.includes(porProduto), `${nome}: PDF baixado, receita ${v(receita)} (sem os dados do outro dono)`);
  ok(Math.abs(v(receita) - v(custo) - v(taxas) - v(bruto)) < 0.02 && Math.abs(v(bruto) - v(oper) - v(liquido)) < 0.02, `${nome}: a conta fecha linha a linha`);

  if (idioma === "pt-BR") {
    for (const rota of ["financeiro", "dashboard"]) {
      await pg.goto(`${BASE}/${rota}`); await assentar(pg);
      // Ao abrir direto pela URL, a análise do Financeiro pode sair zerada até trocar o filtro (já era assim).
      if (rota === "financeiro") { await pg.getByRole("button", { name: "7 dias" }).last().click(); await pg.getByRole("button", { name: "Este mês" }).last().click(); await assentar(pg); }
      const tela = (await pg.locator("body").innerText()).replaceAll("\u00a0", " ");
      await pg.screenshot({ path: join(SAIDA, `${rota}-${nome}.png`), fullPage: true });
      const br = (x) => x.toLocaleString("pt-BR", { minimumFractionDigits: 2 });
      ok(tela.includes(br(v(liquido))), `${nome}: lucro líquido ${br(v(liquido))} igual em /${rota}`);
    }
    await pg.goto(`${BASE}/relatorios`); await assentar(pg);
  }
  estado.falhar = true;
  let baixou = false; pg.on("download", () => { baixou = true; });
  await botao.click();
  await pg.getByText(idioma === "es" ? /No fue posible generar el estado/ : /Não foi possível gerar o DRE/).first().waitFor({ timeout: 15000 });
  ok(!baixou, `${nome}: com o banco fora do ar, avisa e não baixa PDF zerado`);
  ok(erros.length === 0, `${nome}: sem erro na página ${erros.join(" | ")}`);
  await ctx.close();
}
{
  const { pg, ctx } = await preparar("funcionário só PDV", {});
  await pg.goto(`${BASE}/relatorios`); await assentar(pg);
  ok(!(await pg.locator("body").innerText()).includes("Relatório Financeiro (DRE)"), "funcionário sem o módulo Relatórios não vê o DRE");
  await ctx.close();
}
await navegador.close();
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO OK");
process.exit(falhas ? 1 : 0);
