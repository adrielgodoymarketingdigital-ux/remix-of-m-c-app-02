// Quem vê Notas fiscais: só o admin do MecApp. Menu, rota direta e links antigos da importação de
// XML, em 1280px e 375px, com a verificação de admin lenta. Preparo em ../testes-config-abas/apoio.mjs.
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-notas-fiscais/acesso.playwright.mjs [base]
import { abrir, assentar, navegador } from "../testes-config-abas/apoio.mjs";
const BASE = process.argv[2] ?? "http://127.0.0.1:8275";
let feitos = 0, falhas = 0;
const ok = (v, m, x) => { feitos++; if (!v) falhas++; console.log(`  ${v ? "✓" : "✗"} ${m}${v || x === undefined ? "" : ` ${JSON.stringify(x).slice(0, 300)}`}`); };
const curta = (pg) => { const u = new URL(pg.url()); return u.pathname + u.search; };
const LINKS = ["/notas-fiscais", "/notas-fiscais?aba=entrada&importar=1", "/configuracoes/fiscal/xml-compra", "/configuracoes?aba=fiscal&secao=xml-compra"];
const TODAS = JSON.stringify({ atendimento: true, estoque: true, pessoas: true, marketing: true, administrativo: true, "conta-suporte": true });

async function preparar(papel, largura) {
  const a = await abrir(papel, { largura });
  await a.ctx.addInitScript((v) => localStorage.setItem("sidebar_grupos_expandidos", v), TODAS);
  // Segura a resposta de "é admin?" até soltar().
  const e = { segurar: false, presas: [], enderecos: [] };
  await a.ctx.route(/\/rest\/v1\/user_roles/, async (r) => { if (e.segurar) await new Promise((x) => e.presas.push(x)); await r.fallback(); });
  a.pg.on("framenavigated", (f) => { if (f === a.pg.mainFrame()) e.enderecos.push(curta(a.pg)); });
  return { ...a, e, soltar: () => { e.segurar = false; e.presas.splice(0).forEach((x) => x()); } };
}
const abrirMenu = async (pg, largura) => { if (largura < 600) await pg.getByRole("button", { name: /Menu|Mais/ }).last().click(); await pg.waitForTimeout(600); };
const itens = (pg, nome) => pg.locator("button:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${nome}\\s*$`) }).count();
const abas = (pg) => pg.getByTestId(/^aba-(saida|entrada)$/).count();

async function acesso(papel, largura, { ve, comum = "Configurações" }) {
  const q = `${papel} ${largura}px`, { ctx, pg, erros, e, soltar } = await preparar(papel, largura);
  try {
    // Menu enquanto a resposta não chega (o outro item prova que o menu já está na tela) e depois.
    e.segurar = true;
    await pg.goto(`${BASE}/suporte`); await pg.locator("h1:visible, main:visible").first().waitFor(); await pg.waitForTimeout(1500); await abrirMenu(pg, largura);
    ok(e.presas.length > 0 && await itens(pg, comum) > 0 && await itens(pg, "Notas fiscais") === 0, `${q}: carregando, menu na tela sem Notas fiscais`, [e.presas.length, await itens(pg, comum), await itens(pg, "Notas fiscais")]);
    soltar(); await assentar(pg);
    ok(await itens(pg, comum) > 0 && (await itens(pg, "Notas fiscais") > 0) === ve, `${q}: ${ve ? "vê" : "NÃO vê"} o item no menu`, await itens(pg, "Notas fiscais"));

    // Rota direta enquanto verifica: nem a tela, nem redirecionamento antes da hora.
    e.segurar = true;
    await pg.goto(`${BASE}/notas-fiscais`); await pg.waitForTimeout(1500);
    ok(e.presas.length > 0 && curta(pg) === "/notas-fiscais" && await abas(pg) === 0, `${q}: rota carregando, nada aparece e ninguém é redirecionado ainda`, [e.presas.length, curta(pg), await abas(pg)]);
    soltar(); await assentar(pg);
    for (const link of LINKS) {
      e.enderecos = [];
      await pg.goto(`${BASE}${link}`); await assentar(pg);
      if (ve) ok(new URL(pg.url()).pathname === "/notas-fiscais" && await abas(pg) === 2, `${q}: ${link} abre Notas fiscais`, curta(pg));
      else ok(curta(pg) === "/dashboard" && await abas(pg) === 0 && (link.startsWith("/notas") || !e.enderecos.some((x) => x.startsWith("/notas-fiscais"))), `${q}: ${link} → Dashboard${link.startsWith("/notas") ? "" : ", sem passar por Notas fiscais"}`, e.enderecos);
    }
    if (papel === "dono com fiscal") {
      await pg.goto(`${BASE}/configuracoes?aba=fiscal`); await assentar(pg);
      ok(curta(pg) === "/configuracoes?aba=fiscal" && await pg.getByRole("tab", { name: "Empresa e certificado" }).count() === 1, `${q}: Configurações › Fiscal continua abrindo`, curta(pg));
      await pg.goto(`${BASE}/vendas?nota=11111111-0000-4000-8000-000000000902`); await assentar(pg);
      ok(new URL(pg.url()).pathname === "/vendas", `${q}: /vendas?nota= continua em Vendas`, curta(pg));
    }
    ok(erros.length === 0, `${q}: sem erro de página`, erros);
  } catch (x) { ok(false, `${q} parou: ${x.message.split("\n").slice(0, 3).join(" ")}`); }
  soltar(); await ctx.close();
}

const CASOS = [["admin", { ve: true }], ["dono com fiscal", { ve: false }], ["dono", { ve: false }], ["funcionário só configurações", { ve: false }], ["funcionário configurações, loja com fiscal", { ve: false }], ["funcionário só PDV", { ve: false, comum: "PDV" }]];
// Três de cada vez: não sobrecarrega a máquina.
const fila = [1280, 375].flatMap((l) => CASOS.map(([p, o]) => () => acesso(p, l, o)));
await Promise.all([0, 1, 2].map(async () => { while (fila.length) await fila.shift()(); }));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`); process.exit(falhas ? 1 : 0);
