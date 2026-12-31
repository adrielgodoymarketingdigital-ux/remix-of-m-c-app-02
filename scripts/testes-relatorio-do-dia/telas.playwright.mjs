// Relatório do dia no app DE VERDADE (build), com o Supabase simulado de testes-config-abas/apoio.mjs. Dados fictícios.
//   npx vite build && npx vite preview --port 8275 --strictPort --host 127.0.0.1
//   PLAYWRIGHT_PATH=... node scripts/testes-relatorio-do-dia/telas.playwright.mjs http://127.0.0.1:8275 [pasta das fotos]
import { mkdirSync, writeFileSync } from "node:fs";
import { abrir, assentar, navegador, PAPEIS } from "../testes-config-abas/apoio.mjs";
const BASE = process.argv[2], FOTOS = process.argv[3];
if (FOTOS) mkdirSync(FOTOS, { recursive: true });
PAPEIS["só o relatório do dia"] = { funcionario: { relatorio_do_dia: true } };
PAPEIS["relatório do dia + PDV"] = { funcionario: { relatorio_do_dia: true, pdv: true } };
PAPEIS["Relatórios, sem o do dia"] = { funcionario: { relatorios: true, pdv: true } };
PAPEIS["dono na filial"] = { filial: true };

const HOJE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const ONTEM = new Date(Date.parse(`${HOJE}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
const as = (h, dia = HOJE) => new Date(`${dia}T${h}:00-03:00`).toISOString();
const EU = "00000000-0000-4000-8000-0000000000aa", DONO = "00000000-0000-4000-8000-0000000000bb", FILIAL = "00000000-0000-4000-8000-0000000000e2";
const SECRETO = 987.65; // custo e lucro das linhas: não pode aparecer em lugar nenhum

function loja(dono, operador) {
  const v = (id, h, p) => ({ id, user_id: dono, empresa_id: null, data: as(h, p.dia), grupo_venda: null, forma_pagamento: "dinheiro", total: 0, quantidade: 1, observacoes: null, cancelada: false, deleted_at: null, funcionario_id: "f1", valor_desconto_manual: 0, valor_desconto_cupom: 0, custo_unitario: SECRETO, ...p });
  const os = (n, p) => ({ id: `os${n}`, numero_os: String(n), user_id: dono, empresa_id: null, status: "entregue", deleted_at: null, total: 100, forma_pagamento: "pix", avarias: {}, created_at: as("08:00", ONTEM), data_caixa: HOJE, data_saida: as("15:00"), funcionario_id: "f1", clientes: { nome: "Cliente Teste" }, ...p });
  return {
    vendas: [
      v("v1", "09:30", { total: 100, valor_desconto_manual: 10, produtos: { nome: "Capa de silicone 🔥" } }),
      v("v2", "10:15", { total: 200, forma_pagamento: "credito", segunda_forma_pagamento: "pix", valor_segunda_forma: 50, dispositivos: { marca: "Marca", modelo: "Modelo X" }, funcionario_id: null }),
      v("v3", "11:00", { total: 30, cancelada: true, produtos: { nome: "Cancelado" } }),
      v("v4", "23:30", { total: 60, forma_pagamento: "debito", dia: ONTEM, produtos: { nome: "Venda de ontem" } }),
      v("v5", "12:00", { total: 70, forma_pagamento: "pix", empresa_id: FILIAL, produtos: { nome: "Venda da filial" } }),
    ],
    vendas_avulsas: [{ id: "a1", user_id: dono, created_at: as("13:00"), descricao: "Cabo avulso", valor: 25, forma_pagamento: "dinheiro", funcionario_id: "f1", deleted_at: null }],
    ordens_servico: [os(501, {}), os(502, { total: 80, forma_pagamento: "a_prazo", avarias: { dados_pagamento: { forma: "a_prazo" } } })],
    contas: [{ id: "ct", user_id: dono, os_numero: "502", tipo: "receber", status: "pendente" }],
    caixas: [{ id: "cx", user_id: operador, proprietario_id: dono, empresa_id: null, status: "aberto", data_abertura: as("09:00"), data_fechamento: null, saldo_inicial: 50, saldo_final: null }],
    caixa_movimentacoes: [{ id: "m1", caixa_id: "cx", user_id: operador, tipo: "sangria", valor: 20, motivo: "Troco", created_at: as("14:00"), caixas: { id: "cx", proprietario_id: dono, status: "aberto", data_fechamento: null } }],
    extrato_lancamentos_manuais: [{ id: "l1", user_id: dono, empresa_id: null, tipo: "saida", valor: 15, motivo: "Motoboy", data: HOJE, criado_por: operador, natureza: null, created_at: as("16:00") }],
  };
}

/** Filtro de verdade (gte, lte, or) para as tabelas do relatório, que o apoio não tem. */
const passa = (l, col, c) => {
  const [op, ...r] = c.split("."), x = r.join("."), ts = (s) => Date.parse(s), v = col.split(".").reduce((o, k) => o?.[k], l);
  if (op === "eq") return String(v) === x;
  if (op === "is") return x === "null" ? v == null : String(v) === x;
  if (op === "gte") return v != null && ts(v) >= ts(x);
  if (op === "lte") return v != null && ts(v) <= ts(x);
  if (op === "in") return x.slice(1, -1).replace(/"/g, "").split(",").includes(String(v));
  return true;
};
async function entrar(papel, o = {}) {
  const s = await abrir(papel, o), dono = PAPEIS[papel].funcionario ? DONO : EU, dados = loja(dono, EU), pedidos = [];
  // Quem vendeu e quem é o responsável: a funcionária da loja (f1).
  if (!PAPEIS[papel].funcionario) s.tabelas.loja_funcionarios.push({ id: "f1", loja_user_id: EU, funcionario_user_id: "00000000-0000-4000-8000-0000000000cc", ativo: true, nome: "Atendente Um", email: "atendente@exemplo.test", created_at: "2026-06-10T12:00:00Z", empresa_id: null, permissoes: { modulos: { dashboard: true, pdv: true }, recursos: {} } });
  await s.pg.clock.setFixedTime(new Date(`${HOJE}T18:00:00-03:00`));
  await s.ctx.addInitScript(() => localStorage.setItem("mec_tutorial_completed", "true"));
  for (const [nome, linhas] of Object.entries(dados)) {
    await s.ctx.route(new RegExp(`/rest/v1/${nome}(\\?|$)`), (r) => {
      const u = new URL(r.request().url()); if (r.request().method() !== "GET") return r.fallback();
      pedidos.push([nome, u.searchParams.get("select") ?? ""]);
      if (s.falhar === nome) return r.fulfill({ status: 500, json: { message: "x" }, headers: { "access-control-allow-origin": "*" } });
      const ok = linhas.filter((l) => [...u.searchParams].every(([col, c]) => ["select", "order", "limit", "offset"].includes(col) ? true : col === "or" ? c.slice(1, -1).split(",").some((p) => { const i = p.indexOf("."); return passa(l, p.slice(0, i), p.slice(i + 1)); }) : passa(l, col, c)));
      const um = (r.request().headers().accept ?? "").includes("vnd.pgrst.object");
      const headers = { "access-control-allow-origin": "*", "access-control-expose-headers": "*", "content-range": `0-${Math.max(0, ok.length - 1)}/${ok.length}` };
      return um && ok.length !== 1 ? r.fulfill({ status: 406, json: { code: "PGRST116" }, headers }) : r.fulfill({ json: um ? ok[0] : ok, headers });
    });
  }
  const ir = async (rota) => { await s.pg.goto(BASE + rota + (o.idioma === "es" ? `${rota.includes("?") ? "&" : "?"}lang=es` : "")); await assentar(s.pg); return new URL(s.pg.url()).pathname; };
  return Object.assign(s, { ir, pedidos, dados });
}

let feitos = 0, falhas = 0;
const ok = (c, m, extra = "") => { feitos++; if (!c) falhas++; console.log(`${c ? "✓" : "✗"} ${m}${c ? "" : `  ${extra}`}`); };
// Em es o decimal é ponto: "485.00" vira "485,00" para a mesma conferência.
const norm = (t) => t.replace(/[\u00a0\u202f]/g, " ").replace(/(\d)\.(\d\d)(?!\d)/g, "$1,$2");
const limpo = (t) => !/custo|lucro|margem|costo|ganancia|\bDRE\b|987/i.test(t);
const texto = async (s) => norm(await s.pg.getByTestId("relatorio-do-dia").innerText());
const total = async (s, id = "total") => norm(await s.pg.getByTestId(`total-${id}`).locator("dd").first().innerText());

/** O Dashboard não tem o atalho, nem um vão no lugar dele (os blocos vizinhos ficam a 24px, o mb-6 da página). */
async function semAtalhoNoDashboard(s, m) {
  ok(await s.pg.getByTestId("atalho-relatorio-do-dia").count() === 0 && await s.pg.locator('main a[href*="/relatorio-do-dia"]').count() === 0, `${m}: sem atalho no Dashboard`);
  const { blocos, vaos } = await s.pg.locator("main").last().evaluate((main) => {
    // Desce até o elemento que tem os blocos da página.
    const visiveis = (e) => [...e.children].filter((x) => x.getBoundingClientRect().height > 0 && !["absolute", "fixed"].includes(getComputedStyle(x).position));
    let caixa = main; while (visiveis(caixa).length === 1) caixa = visiveis(caixa)[0];
    const r = visiveis(caixa).map((e) => e.getBoundingClientRect());
    return { blocos: r.length, vaos: r.slice(1).map((x, i) => Math.round(x.top - r[i].bottom)) };
  });
  ok(blocos > 2 && Math.max(...vaos) <= 32, `${m}: Dashboard sem espaço vazio entre os blocos`, `${blocos} blocos, vãos ${vaos.join()}`);
}

async function visual(largura, idioma, tema) {
  const m = `${largura}px ${idioma}`, s = await entrar(idioma === "es" ? "admin" : "dono", { largura, altura: largura < 600 ? 812 : 900, idioma, tema });
  await s.ir("/dashboard");
  await semAtalhoNoDashboard(s, m);
  if (FOTOS) await s.pg.screenshot({ path: `${FOTOS}/dashboard-${largura}-${idioma}.png` });
  await s.ir("/relatorios");
  const atalho = s.pg.getByTestId("atalho-relatorio-do-dia");
  await atalho.waitFor().catch(() => {});
  ok(await atalho.count() === 1 && await atalho.isVisible(), `${m}: atalho no topo de Relatórios`);
  if (FOTOS) await s.pg.screenshot({ path: `${FOTOS}/relatorios-${largura}-${idioma}.png` });
  await atalho.click(); await s.pg.getByTestId("relatorio-do-dia").waitFor(); await assentar(s.pg);
  ok(new URL(s.pg.url()).pathname === "/relatorio-do-dia", `${m}: um clique abre o relatório`);
  const t = await texto(s);
  // PDV 90 + 200 + 70 (matriz não vê a filial só quando há filial cadastrada) + avulsa 25 + OS 100.
  ok(/485,00/.test(await total(s)), `${m}: total do dia`, await total(s));
  ok(!t.includes("Venda de ontem") && !t.includes("Cancelado") && t.includes("Atendente Um"), `${m}: só o dia de hoje, sem canceladas`);
  const codigos = await s.pg.locator("[data-codigo]").evaluateAll((x) => x.map((e) => e.dataset.codigo));
  ok(["caixaAberto", "osSemPagamento", "semVendedor", "vendaCancelada"].every((c) => codigos.includes(c)), `${m}: Conferir`, codigos.join());
  const gaveta = norm(await s.pg.getByTestId("secao-caixa").innerText());
  // 50 + (90 + 25) - 20
  ok(/145,00/.test(gaveta), `${m}: gaveta 50 + 115 - 20 = 145`, gaveta);
  ok(limpo(t) && limpo(await s.pg.locator("main").last().innerText()), `${m}: sem custo nem lucro na tela`);
  ok(!/relatorioDoDia|\{\{|\w+\.\w+\.\w+/.test(t) && (idioma === "es" ? /Informe|Ventas/.test(await s.pg.locator("h1").last().innerText() + t) && !/Relatório|Vendas |Dinheiro|Ordens/.test(t) : true), `${m}: textos traduzidos`);
  const sobra = await s.pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(sobra <= 0, `${m}: sem rolagem para o lado`, `${sobra}px`);
  const fora = await s.pg.locator("main").last().evaluate((m) => [...m.querySelectorAll("button, section, dl, input")].filter((e) => e.getBoundingClientRect().right > innerWidth - 15).length);
  ok(fora === 0, `${m}: nada passa da margem direita`, String(fora));
  if (FOTOS) {
    const alto = await s.pg.getByTestId("relatorio-do-dia").evaluate((e) => e.getBoundingClientRect().height);
    await s.pg.setViewportSize({ width: largura, height: Math.ceil(alto) + 420 }); await s.pg.waitForTimeout(300);
    await s.pg.screenshot({ path: `${FOTOS}/tela-${largura}-${idioma}-${tema}.png` });
    await s.pg.setViewportSize({ width: largura, height: 812 });
  }
  await s.pg.getByRole("button", { name: idioma === "es" ? "Ayer" : "Ontem", exact: true }).click(); await assentar(s.pg);
  ok(new URL(s.pg.url()).searchParams.get("dia") === ONTEM, `${m}: o dia fica no endereço`);
  ok(/60,00/.test(await total(s)) && (await texto(s)).includes("Venda de ontem"), `${m}: Ontem pega a venda das 23h30 de Brasília`, await total(s));
  await s.pg.locator('input[type="date"]').fill(HOJE); await assentar(s.pg);
  ok(/485,00/.test(await total(s)), `${m}: seletor volta para hoje`);
  await s.ir("/relatorio-do-dia?dia=2999-01-01");
  ok(/485,00/.test(await total(s)), `${m}: dia futuro no endereço vira hoje`);
  if (idioma === "es") {
    await s.pg.getByRole("button", { name: "Ayer", exact: true }).click(); await assentar(s.pg);
    ok(s.pg.url().includes("lang=es") && s.pg.url().includes(`dia=${ONTEM}`), `${m}: trocar o dia não apaga os outros parâmetros`, s.pg.url());
  }
  await s.ir("/pdv"); ok(await s.pg.getByTestId("pdv-relatorio-do-dia").isVisible(), `${m}: atalho no PDV`);
  if (FOTOS) await s.pg.screenshot({ path: `${FOTOS}/pdv-${largura}-${idioma}.png` });
  ok(s.erros.length === 0, `${m}: sem erro de página`, s.erros.join());
  await s.ctx.close();
}

async function papel(nome, { abre, relatorios, pdv }) {
  const s = await entrar(nome);
  ok(await s.ir("/dashboard") === "/dashboard" && await s.pg.getByTestId("atalho-relatorio-do-dia").count() === 0, `${nome}: sem atalho no Dashboard`);
  if (pdv) { await s.ir("/pdv"); ok(await s.pg.getByTestId("pdv-relatorio-do-dia").count() === (abre ? 1 : 0), `${nome}: atalho no PDV ${abre ? "aparece" : "não aparece"}`); }
  s.pedidos.length = 0;
  await s.ir("/relatorio-do-dia");
  const viu = await s.pg.getByTestId("relatorio-do-dia").count() === 1;
  ok(viu === abre, `${nome}: rota do relatório ${abre ? "abre" : "não abre"}`, s.pg.url());
  if (viu) {
    const t = await texto(s), venda = s.pedidos.filter(([tab, sel]) => tab === "vendas" && sel.includes("grupo_venda"));
    ok(limpo(t), `${nome}: sem custo, lucro nem margem`);
    ok(venda.length > 0 && venda.every(([, sel]) => !/custo|lucro|\*/.test(sel)), `${nome}: a consulta não pede custo`);
    if (PAPEIS[nome].funcionario) ok(/Gerado por Funcionário/.test(t) && t.includes("Loja do Dono"), `${nome}: quem gerou e a loja do dono`, t.slice(0, 160));
  }
  const fim = await s.ir("/relatorios");
  ok((fim === "/relatorios" && !/Acesso Restrito|Recurso Premium|Seu plano venceu/.test(await s.pg.locator("body").innerText())) === relatorios, `${nome}: Relatórios (DRE) ${relatorios ? "abre" : "não abre"}`, fim);
  if (relatorios) ok(await s.pg.getByTestId("atalho-relatorio-do-dia").count() === (abre ? 1 : 0), `${nome}: atalho em Relatórios ${abre ? "aparece" : "não aparece"}`);
  ok(s.erros.length === 0, `${nome}: sem erro de página`, s.erros.join());
  await s.ctx.close();
}

async function papelImpresso(idioma) {
  const s = await entrar(idioma === "es" ? "admin" : "dono", { idioma });
  // Dia cheio: várias folhas, com nome comprido e sem espaço.
  if (idioma === "es") for (let i = 0; i < 70; i++) s.dados.vendas.push({ ...s.dados.vendas[0], id: `x${i}`, total: 0.5, valor_desconto_manual: 0.5, produtos: { nome: i % 9 ? `Produto ${i}` : `Película-privativa-${"x".repeat(60)}` } });
  await s.ir("/relatorio-do-dia");
  const [baixado] = await Promise.all([s.pg.waitForEvent("download"), s.pg.getByRole("button", { name: idioma === "es" ? "Descargar PDF" : "Baixar PDF" }).click()]);
  ok(baixado.suggestedFilename() === `relatorio-do-dia-${HOJE}.pdf`, `PDF ${idioma}: nome do arquivo`, baixado.suggestedFilename());
  if (FOTOS) await baixado.saveAs(`${FOTOS}/pdf-${idioma}.pdf`);
  const [folha] = await Promise.all([s.ctx.waitForEvent("page"), s.pg.getByRole("button", { name: "Imprimir" }).click()]);
  await folha.locator("header").waitFor();
  const t = norm(await folha.locator("body").innerText());
  ok(/Loja Teste/.test(t) && /485,00/.test(t) && /145,00/.test(t) && limpo(t), `Impressão ${idioma}: loja, total, gaveta e nada de custo`);
  if (FOTOS) { await folha.emulateMedia({ media: "print" }); writeFileSync(`${FOTOS}/impressao-${idioma}.pdf`, await folha.pdf({ preferCSSPageSize: true })); }
  await s.ctx.close();
}

async function filialEErro() {
  const s = await entrar("dono na filial"); await s.ir("/relatorio-do-dia");
  const t = await texto(s);
  ok(t.includes("Venda da filial") && !t.includes("Modelo X") && t.includes("Filial Sul") && /soma todas as lojas/.test(t), "filial: só as vendas dela, com o aviso do caixa único", t.slice(0, 200));
  await s.ctx.close();
  const e = await entrar("dono"); e.falhar = "vendas"; await e.ir("/relatorio-do-dia"); await e.pg.getByRole("alert").filter({ hasText: "montar o relatório" }).waitFor({ timeout: 15000 }).catch(() => {});
  ok(await e.pg.getByTestId("relatorio-do-dia").count() === 0 && await e.pg.getByRole("button", { name: "Imprimir" }).isDisabled(), "consulta com erro: nenhum número pela metade, sem imprimir");
  await e.ctx.close();
}

/** O dono liga a permissão na Equipe: começa desligada, não mexe nas outras e é gravada. */
async function equipe() {
  const s = await entrar("dono"); await s.ir("/equipe");
  await s.pg.getByText("Atendente Um").first().waitFor();
  await s.pg.getByRole("button", { name: /Editar/ }).first().click();
  const caixa = s.pg.getByLabel("Relatório do dia", { exact: true });
  await caixa.waitFor();
  ok(await caixa.getAttribute("aria-checked") === "false", "Equipe: desligada em funcionário já cadastrado");
  await caixa.click();
  if (FOTOS) await s.pg.screenshot({ path: `${FOTOS}/equipe.png` });
  s.gravacoes.length = 0;
  await s.pg.getByRole("button", { name: /Salvar|Atualizar/ }).last().click(); await assentar(s.pg);
  const corpo = s.gravacoes.map((g) => g.corpo?.permissoes ?? g.corpo?.[0]?.permissoes).find(Boolean);
  ok(corpo?.modulos.relatorio_do_dia === true && corpo.modulos.relatorios === false, "Equipe: grava a permissão, sem ligar Relatórios", JSON.stringify(s.gravacoes).slice(0, 300));
  await s.ctx.close();
}

const fila = [
  () => visual(1280, "pt-BR", "light"), () => visual(375, "pt-BR", "dark"), () => visual(1280, "es", "dark"), () => visual(375, "es", "light"),
  () => papel("dono", { abre: true, relatorios: true, pdv: true }), () => papel("admin", { abre: true, relatorios: true, pdv: true }),
  () => papel("gerente de filial", { abre: true, relatorios: true, pdv: true }), () => papel("dono plano Free", { abre: false, relatorios: false }),
  () => papel("funcionário só PDV", { abre: false, relatorios: false, pdv: true }), () => papel("só o relatório do dia", { abre: true, relatorios: false }),
  () => papel("relatório do dia + PDV", { abre: true, relatorios: false, pdv: true }), () => papel("Relatórios, sem o do dia", { abre: false, relatorios: false, pdv: true }),
  () => papelImpresso("pt-BR"), () => papelImpresso("es"), filialEErro, equipe,
];
// SO=equipe roda só as funções cujo nome ou texto contém isso.
if (process.env.SO) fila.splice(0, fila.length, ...fila.filter((f) => `${f.name} ${f}`.includes(process.env.SO)));
await Promise.all(Array.from({ length: 4 }, async () => { while (fila.length) { const f = fila.shift(); await f().catch((e) => ok(false, String(f), e.message.split("\n").slice(0, 3).join(" "))); } }));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok`); process.exit(falhas ? 1 : 0);
