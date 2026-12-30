// deno test --no-check --no-lock --node-modules-dir=none -A scripts/testes-config-abas/
// Quem vê o quê nas abas de Configurações, comparado com a tela de onde cada seção veio.
import { assertEquals } from "jsr:@std/assert@1";
import {
  abasVisiveis, ABAS_CONFIGURACOES, type AcessosConfiguracoes, destinoRotaAntiga, destinoSecaoXmlCompra, linkConfiguracoes,
  localDaUrl, paramsDoLocal, ROTAS_ANTIGAS, SECOES_POR_ABA, secoesVisiveis,
} from "../../src/lib/configuracoes/abasConfiguracoes.ts";

const nada: AcessosConfiguracoes = { fiscal: false, pdv: false, vendas: false, os: false, produtos: false, notaVenda: false, estoqueBaixo: false };
const modulos = { pdv: true, vendas: true, os: true, produtos: true };
const PAPEIS: Record<string, AcessosConfiguracoes> = {
  admin: { ...modulos, fiscal: true, notaVenda: true, estoqueBaixo: true },
  dono: { ...nada, ...modulos, estoqueBaixo: true },
  donoFree: { ...nada, ...modulos, vendas: false, estoqueBaixo: true },
  gerente: { ...nada, ...modulos },
  soConfiguracoes: nada,
};
const vis = (a: AcessosConfiguracoes) => Object.fromEntries(abasVisiveis(a).map((x) => [x, secoesVisiveis(x, a)]));
const u = (s: string) => new URLSearchParams(s);
const LOJA = [...SECOES_POR_ABA.loja], CONTA = [...SECOES_POR_ABA.conta];

Deno.test("papéis: cada um vê só o que já via em alguma tela", () => {
  assertEquals(vis(PAPEIS.admin), Object.fromEntries(ABAS_CONFIGURACOES.map((a) => [a, SECOES_POR_ABA[a].filter((s) => s !== "acesso")])));
  assertEquals(vis(PAPEIS.dono), { loja: LOJA, vendas: ["recibo", "layout", "taxas", "estoque"], conta: CONTA });
  assertEquals(vis(PAPEIS.donoFree).vendas, ["recibo", "layout", "taxas", "estoque"]);
  assertEquals(vis(PAPEIS.gerente), { loja: LOJA, vendas: ["recibo", "layout", "taxas"], conta: CONTA });
  assertEquals(vis(PAPEIS.soConfiguracoes), { loja: LOJA, vendas: ["recibo"], conta: CONTA });
});

Deno.test("todas as combinações de módulos: seção trazida de outra tela exige o módulo de origem", () => {
  let n = 0;
  for (let b = 0; b < 128; b++) {
    const [pdv, vendas, os, produtos, notaVenda, estoqueBaixo, fiscal] = [1, 2, 4, 8, 16, 32, 64].map((m) => (b & m) > 0);
    const v = vis({ pdv, vendas, os, produtos, notaVenda, estoqueBaixo, fiscal });
    assertEquals(v.loja, LOJA); assertEquals(v.conta, CONTA);
    assertEquals(v.vendas, ["recibo", ...(pdv || vendas ? ["layout"] : []), ...(pdv || os ? ["taxas"] : []), ...(pdv && notaVenda ? ["ao-fechar"] : []), ...(produtos && estoqueBaixo ? ["estoque"] : [])]);
    const f = fiscal ? ["ativacao", "empresa", "csc", "perfis"] : [];
    assertEquals(v.fiscal, f.length ? f : undefined);
    n++;
  }
  assertEquals(n, 128);
});

Deno.test("carregando: a aba Fiscal não aparece e a URL espera em vez de redirecionar", () => {
  const c = { ...PAPEIS.dono, fiscal: null, estoqueBaixo: null };
  assertEquals(abasVisiveis(c), ["loja", "vendas", "conta"]);
  assertEquals(localDaUrl(u("aba=fiscal"), c), { situacao: "carregando" });
  assertEquals(localDaUrl(u("aba=vendas&secao=estoque"), c), { situacao: "carregando" });
  assertEquals(localDaUrl(u(""), c), { situacao: "ok", aba: "loja", secao: "perfil" });
});

Deno.test("URL → aba e seção", () => {
  const a = PAPEIS.admin, ok = (aba: string, secao: string) => ({ situacao: "ok", aba, secao });
  assertEquals(localDaUrl(u("lang=es"), a), ok("loja", "perfil"));
  assertEquals(localDaUrl(u("aba=fiscal"), a), ok("fiscal", "empresa"));
  assertEquals(localDaUrl(u("aba=fiscal&secao=certificado"), a), ok("fiscal", "empresa"));
  assertEquals(localDaUrl(u("secao=taxas"), a), ok("vendas", "taxas"));
  assertEquals(localDaUrl(u("aba=conta&secao=taxas"), a), ok("conta", "notificacoes"));
  assertEquals(localDaUrl(u("aba=xyz&secao=toString"), a), ok("loja", "perfil"));
  for (const aba of ABAS_CONFIGURACOES) for (const s of SECOES_POR_ABA[aba].filter((x) => x !== "acesso")) {
    assertEquals(localDaUrl(new URL(`http://x${linkConfiguracoes(aba, s)}`).searchParams, a), ok(aba, s));
  }
});

Deno.test("sem acesso: Fiscal vai ao Dashboard; outra seção cai na primeira da aba", () => {
  for (const p of ["dono", "donoFree", "gerente", "soConfiguracoes"]) {
    for (const s of ["", "&secao=ativacao"]) assertEquals(localDaUrl(u(`aba=fiscal${s}`), PAPEIS[p]), { situacao: "negado" });
  }
  assertEquals(localDaUrl(u("aba=vendas&secao=estoque"), PAPEIS.gerente), { situacao: "ok", aba: "vendas", secao: "recibo" });
  assertEquals(localDaUrl(u("aba=vendas&secao=taxas"), nada), { situacao: "ok", aba: "vendas", secao: "recibo" });
});

Deno.test("Fiscal simples: sem o fiscal, o aviso do plano (ou a consulta) é a única seção da aba", () => {
  const r = { ...PAPEIS.dono, fiscalResumo: true };
  assertEquals(vis(r).fiscal, ["acesso"]);
  for (const s of ["", "&secao=ativacao", "&secao=empresa", "&secao=acesso"]) {
    assertEquals(localDaUrl(u(`aba=fiscal${s}`), r), { situacao: "ok", aba: "fiscal", secao: "acesso" });
  }
  // Quem vê o fiscal nunca vê o aviso, mesmo pedindo pela URL; carregando, espera.
  assertEquals(vis({ ...PAPEIS.admin, fiscalResumo: true }).fiscal, ["ativacao", "empresa", "csc", "perfis"]);
  assertEquals(localDaUrl(u("aba=fiscal&secao=acesso"), PAPEIS.admin), { situacao: "ok", aba: "fiscal", secao: "empresa" });
  assertEquals(localDaUrl(u("aba=fiscal&secao=acesso"), { ...r, fiscal: null }), { situacao: "carregando" });
  assertEquals(localDaUrl(u("aba=fiscal&secao=acesso"), PAPEIS.dono), { situacao: "negado" });
});

Deno.test("rotas antigas: seção certa, parâmetros e âncora preservados", () => {
  assertEquals(Object.entries(ROTAS_ANTIGAS).map(([r, s]) => { const d = destinoRotaAntiga(s, "", ""); return [r, d.pathname + d.search]; }), [
    ["/configuracoes/fiscal", "/configuracoes?aba=fiscal&secao=empresa"],
    ["/configuracoes/fiscal/ativacao", "/configuracoes?aba=fiscal&secao=ativacao"],
    ["/configuracoes/fiscal/xml-compra", "/notas-fiscais?aba=entrada"],
  ]);
  assertEquals(destinoRotaAntiga("empresa", "?lang=es&x=1", "#conexao-emissor"), { pathname: "/configuracoes", search: "?lang=es&x=1&aba=fiscal&secao=empresa", hash: "#conexao-emissor" });
  assertEquals(paramsDoLocal(u("lang=es&aba=fiscal&secao=csc"), "conta").toString(), "lang=es&aba=conta");
});

Deno.test("importação de XML: rota e link antigos vão para Notas fiscais › Entrada, com os outros parâmetros", () => {
  assertEquals(destinoRotaAntiga("xml-compra", "?lang=es&x=1", "#a"), { pathname: "/notas-fiscais", search: "?lang=es&x=1&aba=entrada", hash: "#a" });
  assertEquals(destinoSecaoXmlCompra("?aba=fiscal&secao=xml-compra&lang=es", "#a"), { pathname: "/notas-fiscais", search: "?aba=entrada&lang=es", hash: "#a" });
  assertEquals(destinoSecaoXmlCompra("?secao=xml-compra", "")?.search, "?aba=entrada");
  // Outra aba pedida, outra seção ou nada: fica em Configurações.
  for (const x of ["", "?aba=fiscal", "?aba=fiscal&secao=csc", "?aba=conta&secao=xml-compra"]) assertEquals(destinoSecaoXmlCompra(x, ""), null, x);
});
