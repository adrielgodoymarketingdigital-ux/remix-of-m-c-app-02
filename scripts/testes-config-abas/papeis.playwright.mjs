// Quem vê o quê, papel por papel: coleta no app da main e no da branch e compara. Preparo em apoio.mjs.
//   node .../papeis.playwright.mjs coletar <base> <arquivo.json>      (uma vez em cada build; JUNTOS=2 em máquina lenta)
//   node .../papeis.playwright.mjs comparar <main.json> <branch.json>
import { readFileSync, writeFileSync } from "node:fs";
const [, , acao, um, dois] = process.argv;

if (acao === "comparar") {
  const [a, b] = [um, dois].map((f) => JSON.parse(readFileSync(f, "utf8")));
  let feitos = 0, falhas = 0;
  const igual = (x, y, m) => { feitos++; if (JSON.stringify(x) !== JSON.stringify(y)) { falhas++; console.log(`  ✗ ${m}\n      esperado (main): ${JSON.stringify(x)}\n      branch:          ${JSON.stringify(y)}`); } };
  igual(Object.keys(a), Object.keys(b), "os mesmos papéis coletados nos dois builds");
  for (const papel of Object.keys(a)) {
    const [m, n] = [a[papel], b[papel]], s = n.config ?? {};
    // O que a main deixa a pessoa ver em cada tela vira a lista exata de seções esperada.
    const se = (v, ...x) => (v ? x : []);
    const esperado = m.config && {
      Loja: ["Perfil", "Logo", "Aparência", "Cores", "Numeração"],
      ...(m.fiscal ? { Fiscal: [...se(m.ativacao, "Ativar o fiscal"), ...se(m.fiscal, "Empresa e certificado", "CSC", "Perfis fiscais")] } : {}),
      "Vendas e PDV": ["Recibo", ...se(m.pdv?.includes("Layout de Impressão") || m.vendas?.includes("Layout de Impressão"), "Layout de impressão"), ...se(m.pdv?.includes("Taxas de Cartão") || m.os, "Taxas de cartão"), ...se(m.pdv?.includes("Ao fechar a venda"), "Ao fechar a venda"), ...se(m.estoque, "Estoque baixo")],
      Conta: ["Notificações", "Permissões", "Exportação"],
    };
    igual(esperado, n.config, `${papel}: seções = o que já via na main`);
    igual(m.personalizar, n.personalizar, `${papel}: "Personalizar recibo de venda" em Configurações`);
    for (const k of ["fiscal", "ativacao", "pdv", "vendas", "os", "estoque"]) igual(m[k], n[k], `${papel}: ${k} igual à main`);
    // Notas fiscais (e o link antigo da importação de XML): só o admin do MecApp. Os demais: sem item no menu e sem rota.
    const admin = papel.startsWith("admin"), notas = se(admin, "Saída", "Entrada");
    igual(admin, n.xml, `${papel}: link antigo da importação de XML`);
    igual(notas, n.notas, `${papel}: abas de Notas fiscais`);
    igual(notas.length > 0, n.menuNotas, `${papel}: item Notas fiscais no menu`);
    igual(true, m.menu.includes(papel === "funcionário só PDV" ? "PDV" : m.config ? "Configurações" : "Dashboard"), `${papel}: menu lido na main`);
    igual(m.menu.filter((x) => x !== "Notas fiscais"), n.menu.filter((x) => x !== "Notas fiscais"), `${papel}: os outros itens do menu iguais à main`);
    console.log(`${papel}: ${n.config ? Object.entries(s).map(([k, v]) => `${k} (${v.join(", ")})`).join(" · ") : "sem acesso a Configurações"} | Notas fiscais: ${n.notas.join(", ") || "não vê"}`);
  }
  console.log(`\n${feitos - falhas}/${feitos} ok, ${Object.keys(a).length} papéis`);
  process.exit(falhas ? 1 : 0);
}

const { abasNaTela, abrir, assentar, navegador, PAPEIS } = await import("./apoio.mjs");
const BASE = um, saida = {};
async function coletar(papel) {
  const { ctx, pg, erros } = await abrir(papel);
  const ir = async (rota) => {
    await pg.goto(`${BASE}${rota}`); await assentar(pg);
    const bloqueio = await pg.getByText(/Recurso Premium|Seu plano venceu|Acesso Restrito|não está disponível no seu plano/).count();
    return bloqueio === 0 && new URL(pg.url()).pathname.startsWith(rota.endsWith("/xml-compra") ? destinoXml : rota.startsWith("/configuracoes") ? "/configuracoes" : rota);
  };
  // A importação de XML saiu de Configurações: na branch a rota antiga termina em /notas-fiscais.
  let destinoXml = "/configuracoes";
  const itens = async (botao) => {
    await botao.click(); await pg.getByRole("menuitem").first().waitFor();
    await assentar(pg); await pg.waitForTimeout(500); // itens que dependem de consulta entram depois de abrir
    return (await pg.getByRole("menuitem").allInnerTexts()).map((x) => x.trim());
  };
  const r = {};
  if (await ir("/configuracoes")) {
    const antigas = await abasNaTela(pg, 0);
    if (antigas.includes("Perfil")) {
      r.config = { antigas };
      await pg.getByRole("tab", { name: "Preview" }).click();
    } else {
      r.config = {};
      for (const [i, aba] of antigas.entries()) { await pg.getByRole("tablist").nth(0).getByRole("tab").nth(i).click(); await assentar(pg); r.config[aba] = await abasNaTela(pg, 1); }
      await pg.getByRole("tab", { name: "Vendas e PDV" }).click();
    }
    await assentar(pg);
    r.personalizar = await pg.getByRole("button", { name: "Personalizar recibo de venda" }).count();
  }
  r.fiscal = await ir("/configuracoes/fiscal");
  r.ativacao = await ir("/configuracoes/fiscal/ativacao");
// Todas as seções do menu abertas, para ler a lista inteira.
  await pg.evaluate(() => localStorage.setItem("sidebar_grupos_expandidos", JSON.stringify({ atendimento: true, estoque: true, pessoas: true, marketing: true, administrativo: true, "conta-suporte": true })));
  await ir("/suporte");
  r.menu = (await pg.locator('[data-sidebar="menu-button"]').allInnerTexts()).map((x) => x.trim());
  // Na main a rota não existe: a página "não encontrada" mantém o endereço, mas não tem as abas.
  const temNotas = await ir("/notas-fiscais") && (await pg.getByTestId(/^aba-(saida|entrada)$/).count()) > 0;
  if (temNotas) destinoXml = "/notas-fiscais";
  r.notas = temNotas ? await abasNaTela(pg, 0) : [];
  r.menuNotas = r.menu.includes("Notas fiscais");
  r.xml = await ir("/configuracoes/fiscal/xml-compra");
  if (await ir("/pdv")) r.pdv = await itens(pg.locator("main").getByRole("button", { name: "Configurações" }).first());
  if (await ir("/vendas")) r.vendas = await itens(pg.locator("main").getByRole("button", { name: "Configurações" }).first());
  r.os = await ir("/os");
  if (await ir("/produtos")) {
    await pg.locator("main").getByRole("button", { name: "Configurações" }).first().click();
    await pg.getByRole("tab", { name: "Colunas" }).waitFor(); await pg.waitForTimeout(400);
    r.estoque = (await pg.getByRole("tab", { name: "Estoque" }).count()) > 0;
  }
  if (erros.length) r.erros = erros;
  saida[papel] = r;
  await ctx.close();
}
// SO="dono,admin" coleta só esses papéis e junta ao arquivo que já existe.
const pedidos = process.env.SO?.split(",").map((x) => x.trim()) ?? null;
if (pedidos) Object.assign(saida, JSON.parse(readFileSync(dois, "utf8")));
const fila = Object.keys(PAPEIS).filter((p) => !pedidos || pedidos.includes(p.replaceAll(",", ""))); let falhou = 0;
await Promise.all(Array.from({ length: Number(process.env.JUNTOS ?? 3) }, async () => {
  while (fila.length) { const p = fila.shift(); await coletar(p).catch((e) => { falhou++; console.log(`FALHA ${p}: ${e.message.split("\n").slice(0, 3).join(" ")}`); }); }
}));
await navegador.close();
writeFileSync(dois, JSON.stringify(Object.fromEntries(Object.keys(PAPEIS).map((p) => [p, saida[p]])), null, 1));
console.log(`${Object.keys(saida).length} papéis → ${dois}`); process.exit(falhou ? 1 : 0);
