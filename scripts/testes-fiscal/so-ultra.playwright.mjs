// Fiscal só no Ultra nas telas REAIS, pt-BR e es, 1280 e 375 px. Supabase simulado; rede externa bloqueada.
//   npx vite build && npx vite preview --port 8275 --strictPort --host 127.0.0.1
//   npx vite --port 8263 --strictPort --host 127.0.0.1     (o espanhol roda aqui)
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node scripts/testes-fiscal/so-ultra.playwright.mjs <pasta-saida>
import { mkdirSync } from "node:fs";
import path from "node:path";
import { abasNaTela, abrir, assentar, navegador } from "../testes-config-abas/apoio.mjs";

const BASE = process.env.BASE ?? "http://127.0.0.1:8275";
const DEV = process.env.DEV ?? "http://127.0.0.1:8263";
const SAIDA = path.resolve(process.argv[2] ?? "capturas-so-ultra");
mkdirSync(SAIDA, { recursive: true });
let feitos = 0, falhas = 0;
const TEXTOS = {
  "pt-BR": { aviso: "A nota fiscal está disponível no plano Ultra. Se você tem filiais, por enquanto a nota sai só pela matriz.", filial: "Por enquanto, a nota fiscal sai só pela matriz.", voltar: "Para voltar a emitir, assine o plano Ultra.", botao: "Ver planos" },
  es: { aviso: "La nota fiscal está disponible en el plan Ultra. Si tienes sucursales, por ahora la nota se emite solo desde la matriz.", filial: "Por ahora, la nota fiscal se emite solo desde la matriz.", voltar: "Para volver a emitir, contrata el plan Ultra.", botao: "Ver planes" },
};
const PAINEL = {
  acesso: "liberado", por_plano: true, bloqueado: false, plano: "ultra", plano_motivo: "ok", conectada: true, ambiente: "homologacao",
  certificado_status: "valido", certificado_validade: "2030-12-31", termos_versao: null, termos_hash: null, csc: false, testes: [],
  producao_situacao: "nao_liberada", empresa_real: null, tem_nota_real: false, pedido_status: null, pedido_tipos: null, pedido_em: null,
  pedido_decidido_em: null, pedido_motivo: null, pedido_servico: null, pedido_produtos: null,
};
const SEM = { ...PAINEL, acesso: "nao_liberado", conectada: false };
const PROF = { ...SEM, plano: "profissional" };

async function cenario(largura, idioma) {
  const T = TEXTOS[idioma], es = idioma === "es", linhas = [`\n${largura}px ${idioma}`];
  const ok = (v, m, x) => { feitos++; if (!v) falhas++; linhas.push(`  ${v ? "✓" : "✗"} ${m} ${v || x === undefined ? "" : JSON.stringify(x).slice(0, 400)}`); };
  const tela = async (papel, painel, plano) => {
    const a = await abrir(papel, { largura, altura: largura < 600 ? 740 : 900, idioma });
    if (plano) a.tabelas.assinaturas.forEach((x) => (x.plano_tipo = plano));
    await a.ctx.route(/\/rpc\/fiscal_meu_painel/, (r) => r.request().method() === "OPTIONS" ? r.fallback() : r.fulfill({ json: [painel], headers: { "access-control-allow-origin": "*" } }));
    a.pg.setDefaultTimeout(20000);
    return { ...a, id: (x) => a.pg.getByTestId(x), ir: async (rota) => {
      await a.pg.goto((es ? DEV : BASE) + rota); await assentar(a.pg);
      // Hoje o app só mostra espanhol ao admin, que não vê estes avisos: aqui o dono recebe o idioma pela função real do app.
      if (es) { await a.pg.evaluate(() => import("/src/lib/i18n/instancia.ts").then((m) => m.aplicarIdioma("es"))); await assentar(a.pg); }
    } };
  };
  const fim = async (a, m, foto) => {
    const sobra = await a.pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(sobra <= 1 && a.erros.length === 0 && !/fiscalSimples\.|ativacaoFiscal\.|\{\{/.test(await a.pg.locator("body").innerText()), `${m}: sem rolagem lateral, chave crua ou erro`, [sobra, a.erros]);
    if (foto) await a.pg.screenshot({ path: path.join(SAIDA, `${largura}-${idioma}-${foto}.png`) });
  };
  const convite = async (a) => await a.id("fiscal-ver-planos").count() + await a.id("fiscal-aviso-plano").count();
  const FISCAL = "/configuracoes?aba=fiscal";

  // Sem o Ultra, loja única: o aviso novo e o cartão Ultra do mesmo período.
  for (const [plano, destino] of [["profissional_mensal", "profissional_ultra_mensal"], ["profissional_anual", "profissional_ultra_anual"], ["free", "profissional_ultra_mensal"], ["intermediario_anual", "profissional_ultra_anual"]].slice(0, es ? 1 : 4)) { // em espanhol muda só o texto
    const a = await tela("dono", plano.startsWith("prof") ? PROF : { ...SEM, plano: null, plano_motivo: "plano_menor" }, plano);
    await a.ir("/dashboard"); ok(await a.id("cartao-ative-notas").count() === 0, `${plano}: Dashboard sem o cartão de ativar`);
    await a.ir(FISCAL);
    const av = a.id("fiscal-aviso-plano"), txt = await av.innerText();
    ok(txt.includes(T.aviso) && txt.includes(T.botao) && !/Profissional|Profesional|limite|Spedy/i.test(txt), `${plano}: aviso do Ultra`, txt);
    ok(await a.id("fiscal-ver-planos").getAttribute("href") === `/plano?highlight=${destino}`, `${plano}: botão leva ao ${destino}`);
    await fim(a, plano, plano === "profissional_mensal" ? "1-aviso" : null);
    if (plano.startsWith("prof")) {
      await a.id("fiscal-ver-planos").click(); await a.pg.locator(`#plan-${destino}`).waitFor();
      ok(await a.pg.locator(`#plan-${destino}`).isVisible(), `${plano}: o cartão Ultra está na tela de planos`);
    }
    await a.ctx.close();
  }
  // Chave desligada: nada do fiscal, nem para quem está na filial.
  for (const papel of ["dono", "gerente de filial"]) {
    const a = await tela(papel, { ...PROF, por_plano: false, acesso: papel === "dono" ? "nao_liberado" : "gerente" });
    await a.ir("/configuracoes"); const t = await a.pg.locator("body").innerText();
    ok(!(await abasNaTela(a.pg, 0)).includes("Fiscal") && await convite(a) === 0 && !t.includes(T.filial), `chave desligada, ${papel}: nada do fiscal`);
    await a.ctx.close();
  }
  // Conta Ultra com a filial selecionada: só o texto da matriz; de volta à matriz, o assistente.
  {
    const a = await tela("dono na filial, com fiscal", PAINEL, "profissional_ultra_mensal");
    for (const [secao, id] of [["empresa", "aviso-filial-fiscal"], ["ativacao", "ativacao-filial"]]) {
      await a.ir(`${FISCAL}&secao=${secao}`);
      ok((await a.id(id).innerText()).includes(T.filial) && await convite(a) === 0 && await a.id("cartao-ative-notas").count() === 0, `Ultra na filial, ${secao}: só pela matriz, sem convite`, await a.id(id).innerText());
      await fim(a, `Ultra na filial, ${secao}`, `2-filial-${secao}`);
    }
    await a.pg.locator("main").getByRole("combobox").first().click(); await a.pg.getByRole("option", { name: /matriz/i }).click(); await assentar(a.pg);
    ok(await a.id("ativacao-filial").count() === 0 && await a.id("progresso-ativacao").isVisible(), "Ultra na matriz: o assistente abre");
    await a.ctx.close();
  }
  // Gerente da filial de um dono Ultra: nada do fiscal, como hoje.
  {
    const a = await tela("gerente de filial", { ...PAINEL, acesso: "gerente" }, "profissional_ultra_mensal");
    await a.ir(FISCAL); ok(new URL(a.pg.url()).pathname === "/dashboard" && await convite(a) === 0, "gerente da filial: vai para o Dashboard, sem convite", a.pg.url());
    await a.ir("/configuracoes"); ok(!(await abasNaTela(a.pg, 0)).includes("Fiscal") && await convite(a) === 0, "gerente da filial: sem a aba Fiscal");
    await a.ctx.close();
  }
  // Com nota real e sem acesso: só consulta.
  for (const [nome, p, foto] of [["Profissional", { ...PROF, tem_nota_real: true, empresa_real: "ativa" }, "3-consulta"], ["Ultra cancelado e vencido", { ...SEM, plano: null, plano_motivo: "vencido", tem_nota_real: true, empresa_real: "ativa" }, null]]) {
    const a = await tela("dono", p); await a.ir(FISCAL);
    const t = await a.id("fiscal-so-consulta").innerText();
    ok(t.includes(T.voltar) && await a.id("consulta-trocar-certificado").isVisible(), `${nome} com nota real: só consulta`, t);
    await fim(a, `${nome} só consulta`, foto); await a.ctx.close();
  }
  console.log(linhas.join("\n"));
}
for (const l of [1280, 375]) await Promise.all(["pt-BR", "es"].map((i) => cenario(l, i)));
await navegador.close();
console.log(`\n${feitos - falhas}/${feitos} ok, capturas em ${SAIDA}`); process.exit(falhas ? 1 : 0);
