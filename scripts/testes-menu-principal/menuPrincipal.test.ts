// deno test --no-check --allow-read scripts/testes-menu-principal/
// Menu principal (src/lib/menu/menuPrincipal.ts): uma lista e uma regra para a
// barra lateral (desktop) e o menu do celular/PWA. Caso real (out/2026): o
// Extrato não aparecia no celular/PWA — o menu do celular tinha lista própria.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { ADMIN_MENU, CORES_ETIQUETA_NOVO, GRUPOS_MENU, MENU_PRINCIPAL, diaLocalISO, etiquetaNovoVisivel, filtrarMenuVisivel, itensDaSecao, urlsVisiveis, type ContextoMenu } from "../../src/lib/menu/menuPrincipal.ts";
import { LIMITES_POR_PLANO, type PlanoTipo } from "../../src/types/assinatura.ts";
import { contraste } from "../../src/lib/recibo/corCabecalhoRecibo.ts";
import { VARIAVEIS_MENU_PADRAO, variaveisDoMenu, variavelParaHex } from "../../src/lib/menu/corMenu.ts";

// Módulos de plano, como em src/types/assinatura.ts (LIMITES_*.modulos), só os que mudam.
const PLANO = {
  free: { financeiro: false, precificador: false },
  basico: { financeiro: false, precificador: false },
  intermediario: { financeiro: true, precificador: false },
  profissional: { financeiro: true, precificador: false },
  ultra: { financeiro: true, precificador: true },
} as const;

function dono(plano: keyof typeof PLANO, extra: Partial<ContextoMenu> = {}): ContextoMenu {
  const m = PLANO[plano] as Record<string, boolean>;
  return {
    carregandoPermissoes: false, isFuncionario: false, carregandoAssinatura: false, temAssinatura: true,
    isUltra: plano === "ultra", isAdmin: false,
    temAcessoPlano: (modulo) => m[modulo] ?? true,
    temAcessoFuncionario: () => true,
    ...extra,
  };
}
function funcionario(modulos: string[]): ContextoMenu {
  return {
    carregandoPermissoes: false, isFuncionario: true, carregandoAssinatura: false, temAssinatura: true,
    isUltra: false, isAdmin: false,
    temAcessoPlano: () => true,
    temAcessoFuncionario: (modulo) => modulos.includes(modulo),
  };
}
const ver = (ctx: ContextoMenu) => urlsVisiveis(filtrarMenuVisivel(MENU_PRINCIPAL, ctx));

Deno.test("Extrato fica dentro de Financeiro, junto com Contas a Pagar/Receber e Relatórios", () => {
  const fin = MENU_PRINCIPAL.find((i) => i.url === "/financeiro")!;
  assertEquals(fin.items!.map((s) => [s.url, s.modulo]), [["/financeiro", "financeiro"], ["/extrato", "financeiro"], ["/relatorios", "relatorios"]]);
});

Deno.test("dono com plano que libera o financeiro vê o Extrato (Intermediário, Profissional, Ultra)", () => {
  for (const p of ["intermediario", "profissional", "ultra"] as const) assertEquals(ver(dono(p)).includes("/extrato"), true, p);
});

Deno.test("dono sem o financeiro no plano não vê o Extrato (Free, Básico) — trava de plano mantida", () => {
  for (const p of ["free", "basico"] as const) {
    const v = ver(dono(p));
    assertEquals([v.includes("/extrato"), v.includes("/financeiro")], [false, false], p);
  }
});

Deno.test("Precificador só no Ultra; Multi Empresas só no Ultra ou admin", () => {
  assertEquals(ver(dono("ultra")).includes("/precificador"), true);
  assertEquals(ver(dono("profissional")).includes("/precificador"), false);
  assertEquals(ver(dono("ultra")).includes("/multi-empresas"), true);
  assertEquals(ver(dono("profissional")).includes("/multi-empresas"), false);
  assertEquals(ver(dono("profissional", { isAdmin: true })).includes("/multi-empresas"), true);
});

Deno.test("funcionário com o módulo financeiro vê Extrato; sem ele, não", () => {
  assertEquals(ver(funcionario(["dashboard", "financeiro"])).includes("/extrato"), true);
  assertEquals(ver(funcionario(["dashboard", "pdv"])).includes("/extrato"), false);
});

Deno.test("funcionário: submenu filtrado item a item; Financeiro some se todos os subitens estão bloqueados", () => {
  // Só Relatórios liberado: Financeiro aparece com um subitem.
  const soRelatorios = filtrarMenuVisivel(MENU_PRINCIPAL, funcionario(["relatorios"]));
  assertEquals(soRelatorios.find((i) => i.url === "/financeiro"), undefined); // item pai exige o módulo financeiro
  const comFinanceiro = filtrarMenuVisivel(MENU_PRINCIPAL, funcionario(["financeiro"]));
  assertEquals(comFinanceiro.find((i) => i.url === "/financeiro")!.items!.map((s) => s.url), ["/financeiro", "/extrato"]);
  // Clientes sem Fidelidade.
  const clientes = filtrarMenuVisivel(MENU_PRINCIPAL, funcionario(["clientes"])).find((i) => i.url === "/clientes")!;
  assertEquals(clientes.items!.map((s) => s.url), ["/clientes"]);
});

Deno.test("funcionário nunca vê Plano, Equipe nem Multi Empresas (mesmo com configurações liberadas)", () => {
  const v = ver(funcionario(["plano", "equipe", "configuracoes"]));
  assertEquals([v.includes("/plano"), v.includes("/equipe"), v.includes("/multi-empresas"), v.includes("/configuracoes")], [false, false, false, true]);
});

Deno.test("gerente de filial / funcionário da filial: mesma regra por permissão (sem item a mais)", () => {
  assertEquals(ver(funcionario(["pdv", "vendas"])), ["/pdv", "/vendas"]);
});

Deno.test("carregando permissões: nenhum item; assinatura carregando: todos (sem piscar)", () => {
  assertEquals(filtrarMenuVisivel(MENU_PRINCIPAL, { ...dono("free"), carregandoPermissoes: true }), []);
  assertEquals(filtrarMenuVisivel(MENU_PRINCIPAL, { ...dono("free"), carregandoAssinatura: true, temAssinatura: false, veNotasFiscais: true }), MENU_PRINCIPAL);
});

Deno.test("Notas fiscais: só com veNotasFiscais, em qualquer situação (assinatura carregando, admin, Ultra)", () => {
  const nf = "/notas-fiscais";
  assertEquals(MENU_PRINCIPAL.filter((i) => i.url === nf).map((i) => [i.title, i.modulo, i.items]), [["Notas fiscais", "configuracoes", undefined]]);
  for (const extra of [{}, { isAdmin: true }, { isUltra: true }, { carregandoAssinatura: true, temAssinatura: false }]) {
    for (const v of [undefined, false]) assertEquals(ver({ ...dono("profissional"), ...extra, veNotasFiscais: v }).includes(nf), false);
    const [com, sem] = [true, false].map((v) => ver({ ...dono("profissional"), ...extra, veNotasFiscais: v }));
    assertEquals(com.filter((x) => x !== nf), sem);
    assertEquals(com.includes(nf), true);
  }
  // Funcionário: exige também o módulo Configurações, onde o Fiscal e a importação ficam.
  assertEquals(ver({ ...funcionario(["pdv", "vendas"]), veNotasFiscais: true }), ["/pdv", "/vendas"]);
  assertEquals(ver({ ...funcionario(["configuracoes"]), veNotasFiscais: true }).includes(nf), true);
});

Deno.test("desktop × celular × PWA instalado: a regra não depende de tela nem de display-mode", () => {
  // A função só recebe perfil/plano/permissões — o resultado é o mesmo nos três.
  const ctx = dono("intermediario");
  const desktop = ver(ctx), celular = ver(ctx), pwa = ver(ctx);
  assertEquals([celular, pwa], [desktop, desktop]);
});

Deno.test("barra lateral e menu do celular usam a MESMA lista e a MESMA regra (sem lista própria)", async () => {
  for (const arq of ["src/components/layout/AppSidebar.tsx", "src/components/layout/MobileMenuDrawer.tsx"]) {
    const fonte = await Deno.readTextFile(arq);
    assertEquals(fonte.includes("filtrarMenuVisivel(menuItems"), true, arq);
    assertEquals(fonte.includes("const menuItems = MENU_PRINCIPAL_COM_ICONE;"), true, arq);
    assertEquals(/url: "\/(extrato|financeiro|dashboard)"/.test(fonte), false, `${arq} ainda define itens próprios`);
    // Seções vêm de GRUPOS_MENU (o rótulo é do i18n desde a etapa 5A; o celular usa a lista direto).
    assertEquals(/GRUPOS_MENU(\.map|;)/.test(fonte), true, arq);
  }
});

Deno.test("seções cobrem os itens certos e o menu admin tem Cupons e Alterações", () => {
  const agrupadas = GRUPOS_MENU.flatMap((g) => g.urls);
  const soltos = MENU_PRINCIPAL.map((i) => i.url).filter((u) => !agrupadas.includes(u));
  assertEquals(soltos, ["/configuracoes"]);
  assertEquals(ADMIN_MENU.some((a) => a.url === "/admin/cupons") && ADMIN_MENU.some((a) => a.url === "/admin/alteracoes-correcoes"), true);
});

Deno.test("Fiscal (em Configurações) e Importar XML de compra (em Notas fiscais) não têm item próprio no menu", async () => {
  assertEquals(MENU_PRINCIPAL.filter((i) => i.url.startsWith("/configuracoes")).map((i) => i.url), ["/configuracoes"]);
  for (const arq of ["AppSidebar.tsx", "MobileMenuDrawer.tsx", "iconesMenu.ts"]) {
    assertEquals((await Deno.readTextFile(`src/components/layout/${arq}`)).includes("/configuracoes/fiscal"), false, arq);
  }
  // useI18nVisivel só lê o cache de admin que esta chamada preenche: sem ela o idioma do admin some.
  assertEquals((await Deno.readTextFile("src/components/layout/AppSidebar.tsx")).includes("= useNotasFiscaisVisivel();"), true);
  // A regra é só admin do MecApp, num lugar só: nada de fiscal liberado, importação de XML nem permissão.
  const regra = await Deno.readTextFile("src/hooks/useNotasFiscaisVisivel.ts");
  assertEquals(regra.includes("= useIsAdminMecApp();") && regra.includes("visivel: isAdmin === true"), true);
  assertEquals(/useFiscalVisivel|useImportacaoXmlCompraVisivel|useFuncionarioPermissoes/.test(regra), false);
  assertEquals((await Deno.readTextFile("src/components/layout/MobileMenuDrawer.tsx")).includes("= useNotasFiscaisVisivel();"), true);
  // Produtos não tem mais o botão/diálogo.
  assertEquals(/XmlCompra|Importar XML/.test(await Deno.readTextFile("src/pages/Produtos.tsx")), false);
});

Deno.test("Marketing (/marketing): seção própria \"marketing\" com Avaliações do Google, ícone Star, fora do menu admin", async () => {
  const item = MENU_PRINCIPAL.find((i) => i.url === "/marketing")!;
  assertEquals([item.title, item.modulo, item.items, item.novoAte], ["Avaliações do Google", "marketing", undefined, "2027-01-15"]);
  assertEquals(GRUPOS_MENU.find((g) => g.key === "pessoas")!.urls.includes("/marketing"), false);
  assertEquals(GRUPOS_MENU.find((g) => g.key === "marketing")!.urls, ["/marketing"]);
  // /marketing está em uma só seção.
  assertEquals(GRUPOS_MENU.filter((g) => g.urls.includes("/marketing")).map((g) => g.key), ["marketing"]);
  const icones = await Deno.readTextFile("src/components/layout/iconesMenu.ts");
  assertEquals(icones.includes('"/marketing": Star'), true);
  // Megaphone segue nos itens de admin que já o usavam e vira o ícone do cabeçalho da seção.
  assertEquals(icones.includes('"/admin/feedbacks": Megaphone') && icones.includes('"/admin/avisos": Megaphone'), true);
  assertEquals((await Deno.readTextFile("src/components/layout/AppSidebar.tsx")).includes("marketing: { icon: Megaphone }"), true);
  // O Marketing de admin continua sendo outro item, outra rota.
  assertEquals(ADMIN_MENU.some((a) => a.url === "/admin/marketing"), true);
  assertEquals(ADMIN_MENU.some((a) => a.url === "/marketing"), false);
});

Deno.test("Seções: ordem (marketing logo após pessoas, antes de administrativo) e itens das outras seções idênticos", () => {
  assertEquals(GRUPOS_MENU.map((g) => g.key), ["atendimento", "estoque", "pessoas", "marketing", "administrativo", "conta-suporte"]);
  assertEquals(Object.fromEntries(GRUPOS_MENU.filter((g) => g.key !== "marketing").map((g) => [g.key, g.urls])), {
    atendimento: ["/dashboard", "/pdv", "/os", "/orcamentos", "/pedidos", "/precificador"],
    estoque: ["/produtos", "/compatibilidade-pelicula", "/servicos", "/dispositivos", "/catalogo", "/origem-dispositivos", "/remessas"],
    pessoas: ["/clientes", "/fornecedores", "/equipe"],
    administrativo: ["/contas", "/vendas", "/notas-fiscais", "/financeiro", "/multi-empresas"],
    "conta-suporte": ["/plano", "/indique-e-ganhe", "/suporte", "/tutoriais", "/baixar-app"],
  });
  // Os demais itens (título, url, módulo, submenus) não mudaram.
  assertEquals(MENU_PRINCIPAL.filter((i) => i.url !== "/marketing").map((i) => [i.title, i.url, i.modulo, (i.items ?? []).map((s) => s.url).join(",")]), [
    ["Dashboard", "/dashboard", "dashboard", ""], ["PDV", "/pdv", "pdv", ""], ["Ordem de Serviço", "/os", "ordem_servico", ""],
    ["Produtos e Peças", "/produtos", "produtos_pecas", ""], ["Comp. Película/Vidro", "/compatibilidade-pelicula", "produtos_pecas", ""],
    ["Serviços", "/servicos", "servicos", ""], ["Dispositivos", "/dispositivos", "dispositivos", ""],
    ["Remessas Corporativas", "/remessas", "remessas_corporativas", ""], ["Catálogo", "/catalogo", "catalogo", ""],
    ["Origem de Dispositivos", "/origem-dispositivos", "origem_dispositivos", ""], ["Fornecedores", "/fornecedores", "fornecedores", ""],
    ["Clientes", "/clientes", "clientes", "/clientes,/fidelidade"], ["Orçamentos", "/orcamentos", "orcamentos", ""],
    ["Pedidos/Encomendas", "/pedidos", "pedidos", ""], ["Contas", "/contas", "contas", ""], ["Vendas", "/vendas", "vendas", ""],
    ["Notas fiscais", "/notas-fiscais", "configuracoes", ""], ["Financeiro", "/financeiro", "financeiro", "/financeiro,/extrato,/relatorios"], ["Equipe", "/equipe", "equipe", ""],
    ["Configurações", "/configuracoes", "configuracoes", ""], ["Suporte", "/suporte", "suporte", ""],
    ["Plano", "/plano", "plano", ""], ["Tutoriais", "/tutoriais", "tutoriais", ""], ["Baixar App", "/baixar-app", "suporte", ""],
    ["Multi Empresas", "/multi-empresas", "configuracoes", ""], ["Precificador", "/precificador", "precificador", ""],
    ["Indique e ganhe", "/indique-e-ganhe", "plano", ""],
  ]);
});

const secao = (key: string, ctx: ContextoMenu) =>
  itensDaSecao(GRUPOS_MENU.find((g) => g.key === key)!.urls, filtrarMenuVisivel(MENU_PRINCIPAL, ctx)).map((i) => i.url);

Deno.test("Seção Marketing: funcionário SEM o módulo não vê a seção (nem o cabeçalho); COM o módulo vê", async () => {
  assertEquals(secao("marketing", funcionario(["dashboard", "clientes", "equipe"])), []);
  assertEquals(secao("marketing", funcionario(["dashboard", "marketing"])), ["/marketing"]);
  // Pessoas sem Marketing: o funcionário só com marketing não vê Pessoas.
  assertEquals(secao("pessoas", funcionario(["marketing"])), []);
  // Os dois menus escondem a seção inteira quando itensDaSecao volta vazio.
  for (const arq of ["src/components/layout/AppSidebar.tsx", "src/components/layout/MobileMenuDrawer.tsx"]) {
    const fonte = await Deno.readTextFile(arq);
    assertEquals(/const itensDoGrupo = itensDaSecao\(grupo\.urls, menusVisiveis\);\s*if \(itensDoGrupo\.length === 0\) return null;/.test(fonte), true, arq);
  }
});

Deno.test("Seção Marketing: dono vê em todos os planos; Pessoas = Clientes, Fornecedores, Equipe", () => {
  for (const p of ["free", "basico", "intermediario", "profissional", "ultra"] as const) {
    assertEquals(secao("marketing", dono(p, { temAcessoPlano: () => false })), ["/marketing"], p);
    assertEquals(secao("pessoas", dono(p)), ["/clientes", "/fornecedores", "/equipe"], p);
  }
});

Deno.test("Seção Marketing: estado salvo antigo (sem a chave) = recolhida; padrão só Atendimento aberta", async () => {
  for (const arq of ["src/components/layout/AppSidebar.tsx", "src/components/layout/MobileMenuDrawer.tsx"]) {
    const fonte = await Deno.readTextFile(arq);
    assertEquals(fonte.includes("return salvo ? JSON.parse(salvo) : { atendimento: true };"), true, arq);
    // Recolhida = !gruposExpandidos[key]: chave ausente (undefined) recolhe.
    assertEquals(fonte.includes("!gruposExpandidos[grupo.key]"), true, arq);
  }
});

Deno.test("Marketing: dono vê em TODOS os planos (sem trava de plano)", () => {
  for (const p of ["free", "basico", "intermediario", "profissional", "ultra"] as const) {
    // Mesmo que temAcessoPlano("marketing") devolvesse false, o item aparece.
    assertEquals(ver(dono(p, { temAcessoPlano: () => false })).includes("/marketing"), true, p);
  }
});

Deno.test("Marketing: funcionário só vê com o módulo marketing liberado", () => {
  assertEquals(ver(funcionario(["dashboard", "ordem_servico", "clientes"])).includes("/marketing"), false);
  assertEquals(ver(funcionario(["dashboard", "marketing"])).includes("/marketing"), true);
});

Deno.test("Marketing: funcionário já cadastrado (permissões sem a chave) fica SEM acesso", async () => {
  const tipos = await Deno.readTextFile("src/types/funcionario.ts");
  const padrao = tipos.slice(tipos.indexOf("export const PERMISSOES_DEFAULT"));
  assertEquals(/\n {4}marketing: false,/.test(padrao.slice(0, padrao.indexOf("recursos:"))), true);
  // A leitura mescla o salvo sobre PERMISSOES_DEFAULT: chave ausente = false.
  const hook = await Deno.readTextFile("src/hooks/useFuncionarioPermissoes.ts");
  assertEquals(hook.includes("modulos: { ...PERMISSOES_DEFAULT.modulos, ...(raw?.modulos ?? {}) }"), true);
  assertEquals(hook.includes('"/marketing": "marketing"'), true);
  assertEquals((await Deno.readTextFile("src/components/equipe/SeletorPermissoes.tsx")).includes('modulo: "marketing", label: "Marketing"'), true);
});

// ── Marketing do Profissional em diante: a trava é na PÁGINA, não no menu ──

Deno.test("Marketing: dono vê o item em Free, Básico, Intermediário, Profissional, Ultra, trial e admin (limites reais)", () => {
  const planos: PlanoTipo[] = ["free", "demonstracao", "basico_mensal", "basico_anual", "intermediario_mensal", "intermediario_anual",
    "profissional_mensal", "profissional_anual", "profissional_ultra_mensal", "profissional_ultra_anual", "trial", "admin"];
  for (const p of planos) {
    const modulos = LIMITES_POR_PLANO[p].modulos as Record<string, boolean>;
    const ctx = dono("free", {
      temAcessoPlano: (m) => modulos[m] ?? true,
      isUltra: p.startsWith("profissional_ultra"),
      isAdmin: p === "admin",
    });
    assertEquals(ver(ctx).includes("/marketing"), true, p);
  }
  // E o limite de fato difere: abaixo do Profissional o módulo está desligado.
  assertEquals(LIMITES_POR_PLANO.intermediario_mensal.modulos.marketing, false);
  assertEquals(LIMITES_POR_PLANO.profissional_mensal.modulos.marketing, true);
});

Deno.test("Marketing: funcionário segue pela permissão (sem permissão não vê; com permissão vê), mesmo com plano do dono sem o módulo", () => {
  const semPlano = (mods: string[]): ContextoMenu => ({ ...funcionario(mods), temAcessoPlano: (m) => m !== "marketing" });
  assertEquals(ver(semPlano(["dashboard"])).includes("/marketing"), false);
  assertEquals(ver(semPlano(["dashboard", "marketing"])).includes("/marketing"), true);
});

// ── Etiqueta "Novo" ───────────────────────────────────────────────────────

Deno.test("etiquetaNovoVisivel: até a data (inclusive), some no dia seguinte", () => {
  const novoAte = "2027-01-15";
  assertEquals(etiquetaNovoVisivel({ novoAte, hoje: "2026-11-27" }), true);
  assertEquals(etiquetaNovoVisivel({ novoAte, hoje: "2027-01-15" }), true);
  assertEquals(etiquetaNovoVisivel({ novoAte, hoje: "2027-01-16" }), false);
  assertEquals(etiquetaNovoVisivel({ novoAte, hoje: "2028-01-01" }), false);
});

Deno.test("etiquetaNovoVisivel: sem novoAte (ou data malformada) = sem etiqueta", () => {
  assertEquals(etiquetaNovoVisivel({ novoAte: undefined, hoje: "2026-11-27" }), false);
  assertEquals(etiquetaNovoVisivel({ novoAte: null, hoje: "2026-11-27" }), false);
  assertEquals(etiquetaNovoVisivel({ novoAte: "", hoje: "2026-11-27" }), false);
  assertEquals(etiquetaNovoVisivel({ novoAte: "15/01/2027", hoje: "2026-11-27" }), false);
  assertEquals(etiquetaNovoVisivel({ novoAte: "2027-01-15", hoje: "27/11/2026" }), false);
});

Deno.test("Etiqueta Novo: só Avaliações do Google (2027-01-15) e Indique e ganhe (2027-01-31) têm novoAte; dia local", () => {
  assertEquals(MENU_PRINCIPAL.filter((i) => i.novoAte).map((i) => [i.url, i.novoAte]), [["/marketing", "2027-01-15"], ["/indique-e-ganhe", "2027-01-31"]]);
  assertEquals(diaLocalISO(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
});

Deno.test("Etiqueta Novo: cores fixas, texto legível (>= 4,5:1) e pílula destacada de QUALQUER fundo de menu (>= 3:1)", () => {
  const { fundo, texto, contorno } = CORES_ETIQUETA_NOVO;
  assert(contraste(texto, fundo) >= 4.5, `texto × pílula = ${contraste(texto, fundo).toFixed(2)}`);
  // Pílula ou contorno se destaca do fundo do menu: padrão, cores de exemplo e uma varredura de todas as cores.
  const destaque = (bg: string) => Math.max(contraste(fundo, bg), contraste(contorno, bg));
  const exemplos = ["#ffffff", "#f1f5f9", "#fde68a", "#facc15", "#22c55e", "#047857", "#0f766e", "#2563eb", "#dc2626", "#7c3aed", "#111827", "#000000"];
  const fundos = [variavelParaHex(VARIAVEIS_MENU_PADRAO.background), ...exemplos.map((hex) => variavelParaHex(variaveisDoMenu(hex)!.background))];
  for (const bg of fundos) assert(destaque(bg) >= 3, `fundo ${bg}: ${destaque(bg).toFixed(2)}`);
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
    const bg = `#${hex(r)}${hex(g)}${hex(b)}`;
    assert(destaque(bg) >= 3, `fundo ${bg}: ${destaque(bg).toFixed(2)}`);
  }
});

Deno.test("Etiqueta Novo: a pílula não usa as variáveis do menu (--sidebar-*) e o texto vem do i18n", async () => {
  const comp = await Deno.readTextFile("src/components/layout/EtiquetaNovo.tsx");
  assertEquals(/(bg|text|ring|border)-(sidebar|primary)|var\(--sidebar/.test(comp), false);
  assertEquals(comp.includes("CORES_ETIQUETA_NOVO"), true);
  assertEquals(comp.includes('t("novo")'), true);
  for (const arq of ["src/components/layout/AppSidebar.tsx", "src/components/layout/MobileMenuDrawer.tsx"]) {
    const fonte = await Deno.readTextFile(arq);
    assertEquals(fonte.includes("useEtiquetaNovoMenu()"), true, arq);
    assertEquals(fonte.includes("<EtiquetaNovo"), true, arq);
  }
  assertEquals((await Deno.readTextFile("src/components/layout/AppSidebar.tsx")).includes("{collapsed && novo && <PontoNovo"), true);
});

Deno.test("Etiqueta Novo: abrir a página NÃO faz sumir (hook sem localStorage nem efeito de rota; clique só navega)", async () => {
  const hook = await Deno.readTextFile("src/hooks/useEtiquetaNovoMenu.ts");
  assertEquals(/localStorage|useEffect|useLocation|jaAbriu|marcarAberto/.test(hook), false);
  assertEquals(hook.includes("diaLocalISO(new Date())"), true);
  for (const arq of ["src/components/layout/AppSidebar.tsx", "src/components/layout/MobileMenuDrawer.tsx"]) {
    const fonte = await Deno.readTextFile(arq);
    assertEquals(/marcarAberto|novo_visto/.test(fonte), false, arq);
  }
});


Deno.test("Indique e ganhe: todo dono vê (qualquer plano, sem trava); funcionário nunca, nem com o módulo plano", () => {
  for (const plano of ["free", "basico", "intermediario", "profissional", "ultra"] as const) {
    assert(ver(dono(plano, { temAcessoPlano: () => false })).includes("/indique-e-ganhe"), plano);
  }
  assertEquals(ver(funcionario(["plano", "dashboard", "suporte"])).includes("/indique-e-ganhe"), false);
});
