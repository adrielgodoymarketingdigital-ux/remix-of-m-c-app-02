// Escolha na hora de imprimir e aviso azul de peça separada (sem navegador, banco nem rede).
// Uso: node scripts/testes-os-total-na-hora/build.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import servicosPtBR from "@/locales/pt-BR/servicos";
import servicosEs from "@/locales/es/servicos";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import { AvisoPecaSeparadaOS } from "@/components/ordens/AvisoPecaSeparadaOS";
import { EscolhaJuntarPecaRecibo } from "@/components/ordens/EscolhaJuntarPecaRecibo";
import { PainelNfseOS, type PainelNfseOSProps } from "@/components/fiscal/PainelNfseOS";
import { ImpressaoA4Padrao } from "@/components/ordens/ImpressaoA4Padrao";
import { ImpressaoA4Tech } from "@/components/ordens/ImpressaoA4Tech";
import { ImpressaoCupom80mm } from "@/components/ordens/ImpressaoCupom80mm";
import { OSPrintLayout } from "@/components/ordens/OSPrintLayout";
import { ImpressaoA4Personalizado } from "@/components/ordens/recibo-personalizado/ImpressaoA4Personalizado";
import { montarDadosReciboOS } from "@/lib/ordemServico/reciboOS";
import { gerarOrdemServicoCupom80mmPDF, gerarOrdemServicoPDF } from "@/lib/gerarOrdemServicoPDF";
import type { OrdemServico } from "@/hooks/useOrdensServico";
import type { ConfiguracaoLoja, LayoutOSConfig } from "@/types/configuracao-loja";
import { estadoFiscal } from "./fiscalFalso";

await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  resources: { "pt-BR": { servicos: servicosPtBR, configuracoes: configuracoesPtBR }, es: { servicos: servicosEs } },
  interpolation: { escapeValue: false },
});

const TEXTO_AVISO = "Peça e mão de obra aparecem separadas por causa da nota fiscal";

// OS depois de "Separar a peça": serviço 120 (mão de obra) + peça avulsa 180 + película 30. Total 380.
const avarias = {
  servicos_realizados: [
    { id: "s1", nome: "Troca de tela", preco: 120, custo: 0, peca_valor: 0, lucro: 120, custo_confirmado: true },
    { id: "s2", nome: "Limpeza interna", preco: 50, custo: 0, lucro: 50 },
  ],
  produtos_utilizados: [
    { id: "avulso-1", nome: "Tela iPhone 11 avulsa", tipo: "peca", quantidade: 1, preco_unitario: 180, custo_unitario: 120, preco_total: 180, avulso: true, separado_da_linha: "0" },
    { id: "prod-1", nome: "Pelicula 3D", tipo: "produto", quantidade: 1, preco_unitario: 30, custo_unitario: 5, preco_total: 30 },
  ],
};
const semPecaSeparada = { ...avarias, produtos_utilizados: [avarias.produtos_utilizados[1]] };
const ordem = {
  id: "os-1", numero_os: "123", status: "entregue", total: 380, avarias,
  dispositivo_tipo: "Celular", dispositivo_marca: "Apple", dispositivo_modelo: "iPhone 11",
  defeito_relatado: "Tela quebrada", created_at: "2026-12-20T12:00:00Z", data_saida: "2026-12-21T12:00:00Z",
  cliente: { nome: "Cliente Teste", telefone: null, cpf: null },
} as unknown as OrdemServico;

// ─── Aviso ───────────────────────────────────────────────────────────────

test("aviso: com fiscal e peça separada aparece, em azul (info)", () => {
  estadoFiscal.visivel = true;
  const html = renderToStaticMarkup(<AvisoPecaSeparadaOS avarias={avarias} />);
  assert.match(html, /data-testid="aviso-peca-separada"/);
  assert.ok(html.includes(TEXTO_AVISO));
  assert.ok(html.includes("só o valor total"));
  assert.match(html, /border-sky-300 bg-sky-50/);
  assert.doesNotMatch(html, /amber|red-|orange/);
});

test("aviso: sem fiscal não aparece", () => {
  estadoFiscal.visivel = false;
  assert.equal(renderToStaticMarkup(<AvisoPecaSeparadaOS avarias={avarias} />), "");
});

test("aviso: OS sem peça separada não aparece (mesmo com fiscal)", () => {
  estadoFiscal.visivel = true;
  assert.equal(renderToStaticMarkup(<AvisoPecaSeparadaOS avarias={semPecaSeparada} />), "");
  assert.equal(renderToStaticMarkup(<AvisoPecaSeparadaOS avarias={null} />), "");
  // Formulário da OS (wizard): só a lista de produtos.
  assert.ok(renderToStaticMarkup(<AvisoPecaSeparadaOS avarias={{ produtos_utilizados: avarias.produtos_utilizados }} />).includes(TEXTO_AVISO));
});

test("aviso: espanhol", async () => {
  estadoFiscal.visivel = true;
  await i18n.changeLanguage("es");
  const html = renderToStaticMarkup(<AvisoPecaSeparadaOS avarias={avarias} />);
  await i18n.changeLanguage("pt-BR");
  assert.ok(html.includes("La pieza y la mano de obra aparecen separadas"));
});

test("caixa da NFS-e: mostra o aviso azul só com peça separada", () => {
  const base: PainelNfseOSProps = {
    nota: null, carregando: false, erroCarregar: false, emitindo: false, atualizando: false, baixando: null,
    confirmando: false, onConfirmando: () => {}, onConfirmarEmissao: () => {}, onAtualizar: () => {}, onBaixar: () => {},
  };
  assert.ok(renderToStaticMarkup(<PainelNfseOS {...base} pecaSeparada />).includes(TEXTO_AVISO));
  assert.ok(!renderToStaticMarkup(<PainelNfseOS {...base} />).includes(TEXTO_AVISO));
});

// ─── Escolha ─────────────────────────────────────────────────────────────

test("escolha: duas opções, marcada conforme o valor", () => {
  const total = renderToStaticMarkup(<EscolhaJuntarPecaRecibo juntar onChange={() => {}} />);
  assert.ok(total.includes("Mostrar só o total (peça e serviço juntos)"));
  assert.ok(total.includes("Mostrar separado (peça e mão de obra)"));
  const marcado = (html: string) => (html.match(/<input[^>]*>/g) ?? []).filter((i) => i.includes('checked=""')).map((i) => /value="(\w+)"/.exec(i)?.[1]);
  assert.deepEqual(marcado(total), ["total"]);
  const separado = renderToStaticMarkup(<EscolhaJuntarPecaRecibo juntar={false} onChange={() => {}} />);
  assert.deepEqual(marcado(separado), ["separado"]);
});

// ─── Documentos: a escolha da hora vence o padrão da loja ────────────────

const BASE: LayoutOSConfig = {
  mostrar_logo_impressao: false, mostrar_checklist: false, mostrar_avarias: false, mostrar_senha: false,
  mostrar_assinaturas: false, mostrar_termos_condicoes: false,
};
const layout = (padraoJuntar: boolean): LayoutOSConfig => ({ ...BASE, juntar_peca_separada_recibo: padraoJuntar });
const loja = (padraoJuntar: boolean) => ({ nome_loja: "Loja Teste", layout_os_config: layout(padraoJuntar) }) as unknown as ConfiguracaoLoja;
const PECA = "Tela iPhone 11 avulsa";
const tem = (texto: string, valor: string) => texto.replace(/\s|&nbsp;/g, "").includes(valor.replace(/\s/g, ""));

/** "separado" com a loja LIGADA = 2 linhas; "total" com a loja DESLIGADA = 1 linha; total 380 nos dois. */
function conferir(nome: string, separadoComLojaLigada: string, totalComLojaDesligada: string, comValores = true) {
  assert.ok(separadoComLojaLigada.includes(PECA), `${nome}: escolha "separado" vence a loja ligada (peça em linha própria)`);
  assert.ok(!totalComLojaDesligada.includes(PECA), `${nome}: escolha "total" vence a loja desligada (sem a linha da peça)`);
  for (const h of [separadoComLojaLigada, totalComLojaDesligada]) {
    assert.ok(h.includes("Troca de tela") && h.includes("Pelicula 3D"), `${nome}: serviço e produto do cadastro`);
  }
  if (comValores) {
    assert.ok(tem(separadoComLojaLigada, "120,00"), `${nome}: separado mostra a mão de obra 120`);
    assert.ok(tem(totalComLojaDesligada, "300,00"), `${nome}: total mostra o serviço 300`);
    assert.ok(tem(separadoComLojaLigada, "380,00") && tem(totalComLojaDesligada, "380,00"), `${nome}: mesmo total 380`);
  }
}

test("A4 Padrão", () => {
  const r = (padrao: boolean, escolha: boolean) => renderToStaticMarkup(
    <ImpressaoA4Padrao ordem={ordem} configuracaoLoja={loja(padrao)} layoutConfig={layout(padrao)} termoGarantia="" juntarPecaSeparada={escolha} />);
  conferir("A4 Padrão", r(true, false), r(false, true));
  // Sem escolha: padrão da loja (comportamento de hoje).
  const semEscolha = (padrao: boolean) => renderToStaticMarkup(
    <ImpressaoA4Padrao ordem={ordem} configuracaoLoja={loja(padrao)} layoutConfig={layout(padrao)} termoGarantia="" />);
  assert.ok(!semEscolha(true).includes(PECA));
  assert.ok(semEscolha(false).includes(PECA));
});

test("A4 Tech", () => {
  const r = (padrao: boolean, escolha: boolean) => renderToStaticMarkup(
    <ImpressaoA4Tech ordem={ordem} configuracaoLoja={loja(padrao)} layoutConfig={layout(padrao)} termoGarantia="" juntarPecaSeparada={escolha} />);
  conferir("A4 Tech", r(true, false), r(false, true));
});

test("Cupom 80mm", () => {
  const r = (padrao: boolean, escolha: boolean) => renderToStaticMarkup(
    <ImpressaoCupom80mm ordem={ordem} configuracaoLoja={loja(padrao)} juntarPecaSeparada={escolha} />);
  conferir("Cupom 80mm", r(true, false), r(false, true));
});

test("OSPrintLayout", () => {
  const r = (padrao: boolean, escolha: boolean) => renderToStaticMarkup(
    <OSPrintLayout ordem={ordem} configuracaoLoja={loja(padrao)} layoutConfig={layout(padrao)} termoGarantia="" juntarPecaSeparada={escolha} />);
  conferir("OSPrintLayout", r(true, false), r(false, true));
});

test("Recibo A4 personalizado", () => {
  const r = (padrao: boolean, escolha: boolean) => renderToStaticMarkup(
    <ImpressaoA4Personalizado ordem={ordem} configuracaoLoja={loja(padrao)} layoutConfig={layout(padrao)} termoGarantia="" juntarPecaSeparada={escolha} />);
  conferir("A4 personalizado", r(true, false), r(false, true));
});

test("Recibo de pagamento (reciboOS): o diálogo passa a escolha já decidida", () => {
  const rec = { recebido: 380, aReceber: 0, vencimentoSaldo: null };
  const itens = (juntar: boolean) => montarDadosReciboOS(ordem, rec as never, { nome_loja: "Loja Teste" }, null, [], juntar).itens;
  assert.ok(itens(false).includes(PECA));
  assert.ok(!itens(true).includes(PECA));
});

test("PDF completo", async () => {
  const r = async (padrao: boolean, escolha: boolean) => (await gerarOrdemServicoPDF(ordem, loja(padrao), "completo", { juntarPecaSeparada: escolha })).text();
  conferir("PDF A4", await r(true, false), await r(false, true));
  // Sem escolha: padrão da loja.
  assert.ok(!(await (await gerarOrdemServicoPDF(ordem, loja(true))).text()).includes(PECA));
});

test("PDF 80mm", async () => {
  const r = async (padrao: boolean, escolha: boolean) => (await gerarOrdemServicoCupom80mmPDF(ordem, loja(padrao), [], { juntarPecaSeparada: escolha })).text();
  conferir("PDF 80mm", await r(true, false), await r(false, true));
  assert.ok((await (await gerarOrdemServicoCupom80mmPDF(ordem, loja(false))).text()).includes(PECA));
});
