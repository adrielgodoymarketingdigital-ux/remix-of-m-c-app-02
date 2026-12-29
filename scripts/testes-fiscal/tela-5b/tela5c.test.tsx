// Render da aba "Venda de produtos" com a emissão de teste (5C): quando o Emitir
// habilita, o aviso de nota de teste, produção travada e o que aparece depois de
// emitir. Uso: node scripts/testes-fiscal/tela-5b/build.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import { PainelNotaProdutosOS, type PainelNotaProdutosOSProps } from "@/components/fiscal/PainelNotaProdutosOS";
import type { NotaProdutosOS } from "@/hooks/useNotaProdutosEmissao";
import { chaveCadastro, type EntradaPendenciasProdutos, situacaoNotaProdutosOS } from "@/lib/fiscal/notaProdutosOS";

await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  resources: { "pt-BR": { configuracoes: configuracoesPtBR }, es: { configuracoes: configuracoesEs } },
  interpolation: { escapeValue: false },
});

const situacao = (over: Partial<EntradaPendenciasProdutos> = {}, ncm: string | null = "85177900") =>
  situacaoNotaProdutosOS({
    avarias: { produtos_utilizados: [{ id: "p", nome: "Película", tipo: "produto", quantidade: 1, preco_total: 40 }], dados_pagamento: { forma: "pix" } },
    cliente: { cpf: "52998224725" },
    cadastros: { [chaveCadastro("produto", "p")]: { ncm, unidade: "UN", perfil_tributario_id: "p1", tem_nota_entrada: true } },
    perfisValidados: new Set(["p1"]),
    comXmlEntrada: new Set(),
    config: { regime_tributario: "simples_nacional", serie_nfce: "1", serie_nfe: "1" },
    loja: { inscricao_estadual: "123" },
    cscConfigurado: true,
    emissao: {
      perfis: { p1: { regime_tributario: "simples_nacional", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", uf: "SP", tipo_item: "produto" } },
      ufLoja: "SP",
      pagamento: null,
    },
    ...over,
  });
const nota = (extra: Partial<NotaProdutosOS> = {}): NotaProdutosOS => ({
  id: "n1", tipo: "nfce", status: "processando", tentativa: 1, numero: null, motivo_erro: null, incerto: false, xml_url: null, pdf_url: null, created_at: "2027-01-04", ...extra,
});
const render = (p: Partial<PainelNotaProdutosOSProps> = {}) =>
  renderToStaticMarkup(
    <PainelNotaProdutosOS situacao={situacao()} carregando={false} erroCarregar={false} ambiente="homologacao" onEmitir={() => {}} {...p} />,
  );
const botao = (html: string, id: string) => new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`).exec(html)?.[0] ?? null;
const habilitado = (html: string) => {
  const b = botao(html, "nota-produtos-emitir");
  return b !== null && !/disabled=""/.test(b);
};

test("homologação sem pendência: Emitir habilitado, com 'NOTA DE TESTE, sem valor fiscal'", () => {
  const html = render();
  assert.equal(habilitado(html), true);
  assert.match(html, /NOTA DE TESTE, sem valor fiscal/);
  assert.match(html, /Emitir NFC-e de teste/);
  assert.doesNotMatch(html, /nota-produtos-producao/);
});

test("cliente CNPJ: o botão fala em NF-e", () => {
  const cliente = { cnpj: "11222333000181", endereco: "R", numero: "1", bairro: "B", cidade: "C", estado: "SP", cep: "13600000" };
  assert.match(render({ situacao: situacao({ cliente }) }), /Emitir NF-e de teste/);
});

test("com pendência (item sem NCM / sem perfil validado): Emitir desabilitado e o motivo na lista", () => {
  const semNcm = render({ situacao: situacao({}, null) });
  assert.equal(habilitado(semNcm), false);
  assert.match(semNcm, /data-codigo="item_sem_ncm"/);
  const semPerfil = render({ situacao: situacao({ perfisValidados: new Set() }) });
  assert.equal(habilitado(semPerfil), false);
  assert.match(semPerfil, /data-codigo="item_sem_perfil"/);
});

test("PRODUÇÃO (ou ambiente não informado): desabilitado, com a explicação e sem falar em teste", () => {
  for (const ambiente of ["producao", undefined] as const) {
    const html = render({ ambiente });
    assert.equal(habilitado(html), false);
    assert.match(html, /A nota de produtos em produção ainda não está liberada/);
    assert.doesNotMatch(html, /NOTA DE TESTE|de teste<\/button>/);
  }
});

test("loja já em produção com nota de TESTE antiga: o aviso de teste continua", () => {
  const html = render({ ambiente: "producao", nota: nota({ status: "autorizada", numero: "41" }) });
  assert.match(html, /NOTA DE TESTE, sem valor fiscal/);
});

test("carregando, emitindo ou sem conseguir ler a nota da OS: não deixa emitir", () => {
  for (const p of [{ carregando: true }, { carregandoNota: true }, { erroNota: true }, { emitindo: true }, { atualizando: true }, { situacao: null }, { onEmitir: undefined }]) {
    assert.equal(habilitado(render(p)), false, JSON.stringify(Object.keys(p)));
  }
});

test("depois de emitir: status e 'Atualizar status', sem Emitir e sem cancelar", () => {
  const html = render({ nota: nota() });
  assert.equal(botao(html, "nota-produtos-emitir"), null);
  assert.match(html, /data-status="processando"/);
  assert.match(html, /Atualizar status/);
  assert.doesNotMatch(html, /[Cc]ancelar|nota-produtos-pendencias|nota-produtos-nada-falta/);
});

test("autorizada: número com o modelo da nota emitida, PDF e XML; rejeitada: motivo e 'Tentar de novo'", () => {
  const ok = render({ nota: nota({ status: "autorizada", numero: "41", xml_url: "u/n.xml", pdf_url: "u/n.pdf" }) });
  assert.match(ok, /NFC-e nº 41/);
  assert.ok(botao(ok, "nota-produtos-pdf") && botao(ok, "nota-produtos-xml"));
  assert.equal(botao(ok, "nota-produtos-emitir"), null);
  assert.equal(botao(ok, "nota-produtos-atualizar"), null);
  const ruim = render({ nota: nota({ status: "rejeitada", motivo_erro: "O NCM de um item foi recusado." }) });
  assert.match(ruim, /O NCM de um item foi recusado\./);
  assert.match(ruim, /Tentar de novo/);
  assert.equal(habilitado(ruim), true);
});

test("toda pendência tem texto em pt-BR e espanhol", () => {
  const pt = configuracoesPtBR.nfse.os.produtos;
  const es = configuracoesEs.nfse.os.produtos;
  assert.deepEqual(Object.keys(es.pendencias), Object.keys(pt.pendencias));
  assert.deepEqual(Object.keys(es), Object.keys(pt));
  assert.equal(Object.keys(pt.pendencias).length, 22);
});
