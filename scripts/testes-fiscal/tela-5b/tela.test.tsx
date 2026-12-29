// Render (sem navegador, banco nem rede) da aba de produtos (botão "Informar
// dados fiscais"), do diálogo do item avulso, do campo de nota de entrada e da
// seção do CSC. Uso: node scripts/testes-fiscal/tela-5b/build.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import { PainelNotaProdutosOS } from "@/components/fiscal/PainelNotaProdutosOS";
import { SecaoCscNfce } from "@/components/fiscal/SecaoCscNfce";
import { CamposFiscaisItem } from "@/components/fiscal/CamposFiscais";
import { CAMPOS_FISCAIS_ITEM_VAZIOS } from "@/lib/fiscal/dadosFiscais";
import { chaveCadastro, type EntradaPendenciasProdutos, situacaoNotaProdutosOS } from "@/lib/fiscal/notaProdutosOS";

await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  resources: { "pt-BR": { configuracoes: configuracoesPtBR }, es: { configuracoes: configuracoesEs } },
  interpolation: { escapeValue: false },
});

const ORIGEM = "0f8fad5b-d9cb-469f-a165-70867728950e";
const separada = { id: "avulso-1", nome: "Tela iPhone 11", tipo: "peca", quantidade: 1, preco_total: 180, avulso: true, separado_da_linha: "0" };
const entrada = (produtos: unknown[], over: Partial<EntradaPendenciasProdutos> = {}): EntradaPendenciasProdutos => ({
  avarias: { produtos_utilizados: produtos },
  cliente: null,
  cadastros: {},
  perfisValidados: new Set(["p1"]),
  comXmlEntrada: new Set(),
  config: { regime_tributario: "simples_nacional", serie_nfce: "1", exigir_nota_entrada: false },
  loja: { inscricao_estadual: "123" },
  cscConfigurado: true,
  ...over,
});
const comQuery = (el: JSX.Element) => renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{el}</QueryClientProvider>);

test("aba de produtos: avulso pendente (OS antiga) ganha 'Informar dados fiscais'; Emitir segue desabilitado", () => {
  const s = situacaoNotaProdutosOS(entrada([separada]));
  const html = renderToStaticMarkup(<PainelNotaProdutosOS situacao={s} carregando={false} erroCarregar={false} onInformarDadosFiscais={() => {}} />);
  assert.match(html, /data-testid="nota-produtos-informar-dados"/);
  assert.match(html, /Informar dados fiscais/);
  assert.match(html, /Toque em &quot;Informar dados fiscais&quot; no item/);
  assert.match(html, /<button[^>]*disabled=""[^>]*data-testid="nota-produtos-emitir"/);
  // Sem callback (ex.: outra tela): sem botão.
  const sem = renderToStaticMarkup(<PainelNotaProdutosOS situacao={s} carregando={false} erroCarregar={false} />);
  assert.doesNotMatch(sem, /nota-produtos-informar-dados/);
});

test("aba de produtos: peça separada com origem e cadastro completo = sem botão e nada pendente", () => {
  const s = situacaoNotaProdutosOS(entrada([{ ...separada, peca_origem_id: ORIGEM }], {
    cadastros: { [chaveCadastro("peca", ORIGEM)]: { ncm: "85171300", unidade: "UN", perfil_tributario_id: "p1", tem_nota_entrada: true } },
  }));
  const html = renderToStaticMarkup(<PainelNotaProdutosOS situacao={s} carregando={false} erroCarregar={false} onInformarDadosFiscais={() => {}} />);
  assert.doesNotMatch(html, /nota-produtos-informar-dados/);
  assert.match(html, /data-testid="nota-produtos-nada-falta"/);
});

test("lista 'O que falta': textos de IE e CSC apontam o lugar certo", () => {
  const s = situacaoNotaProdutosOS(entrada([separada], { loja: { inscricao_estadual: "" }, cscConfigurado: false }));
  const html = renderToStaticMarkup(<PainelNotaProdutosOS situacao={s} carregando={false} erroCarregar={false} />);
  assert.match(html, /Inscrição Estadual em Configurações, aba Loja, seção Perfil/);
  assert.match(html, /cadastre na tela Fiscal, em &quot;CSC da NFC-e&quot;/);
});

test("cadastro: campo 'Tem nota fiscal de entrada?' só quando o formulário passa (produto/peça, não dispositivo)", () => {
  const com = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <CamposFiscaisItem valores={CAMPOS_FISCAIS_ITEM_VAZIOS} onChange={() => {}} tiposPerfil={["produto"]} notaEntrada="sim" onNotaEntrada={() => {}} />
    </QueryClientProvider>,
  );
  // Só a nota marcada já abre a seção (recolhível); dispositivo (sem a prop) com NCM aberto não tem o campo.
  const sem = comQuery(<CamposFiscaisItem valores={{ ...CAMPOS_FISCAIS_ITEM_VAZIOS, ncm: "85171300" }} onChange={() => {}} tiposPerfil={["produto"]} />);
  assert.match(sem, /fiscal-ncm/);
  assert.match(com, /id="fiscal-nota-entrada"/);
  assert.match(com, /Tem nota fiscal de entrada\?/);
  assert.doesNotMatch(sem, /fiscal-nota-entrada/);
});

test("CSC: sem config, campos desabilitados com o motivo; token é campo de senha, vazio, sem autocomplete", () => {
  const html = comQuery(<SecaoCscNfce habilitado={false} motivoDesabilitado="Salve os dados da empresa acima antes de cadastrar o CSC." />);
  assert.match(html, /CSC da NFC-e/);
  assert.match(html, /Salve os dados da empresa acima antes de cadastrar o CSC\./);
  const token = /<input[^>]*id="fiscal-csc-token"[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(token, /type="password"/);
  assert.match(token, /autoComplete="new-password"|autocomplete="new-password"/i);
  assert.match(token, /value=""/);
  assert.match(token, /disabled=""/);
  assert.doesNotMatch(html, /CSC cadastrado/);
});
