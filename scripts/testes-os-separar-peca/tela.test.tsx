// Render da caixa da NFS-e da OS com peça embutida (sem navegador, banco nem rede).
// Uso: node scripts/testes-os-separar-peca/build.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import { PainelNfseOS, type PainelNfseOSProps } from "@/components/fiscal/PainelNfseOS";
import type { NotaNfseOS } from "@/lib/fiscal/nfse";
import { linhasComPecaEmbutida, situacaoPecaEmbutida } from "@/lib/ordemServico/separarPecaOS";

await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  resources: { "pt-BR": { configuracoes: configuracoesPtBR }, es: { configuracoes: configuracoesEs } },
  interpolation: { escapeValue: false },
});

const AV = { servicos_realizados: [{ id: "s1", nome: "Troca de tela", preco: 300, custo: 120, peca_id: "p1", peca_valor: 120 }] };
const linhas = linhasComPecaEmbutida(AV);
const nota = (status: NotaNfseOS["status"]): NotaNfseOS => ({
  id: "n1", status, tentativa: 1, numero: status === "autorizada" ? "55" : null, motivo_erro: null, incerto: false,
  xml_url: null, pdf_url: null, created_at: "2026-12-22",
});
const painel = (p: Partial<PainelNfseOSProps>) =>
  renderToStaticMarkup(
    <PainelNfseOS
      nota={null} carregando={false} erroCarregar={false} emitindo={false} atualizando={false} baixando={null}
      confirmando={false} onConfirmando={() => {}} onConfirmarEmissao={() => {}} onAtualizar={() => {}} onBaixar={() => {}}
      onSepararPeca={() => {}}
      {...p}
    />,
  );

test("peça embutida sem nota: explicação clara e botão Separar a peça", () => {
  const html = painel({ pecaEmbutida: situacaoPecaEmbutida(linhas, null) });
  assert.match(html, /data-testid="nfse-os-peca-embutida"/);
  assert.match(html, /Esta OS tem uma peça embutida no preço do serviço\. A NFS-e só pode conter a mão de obra\. Separe a peça para emitir\./);
  assert.match(html, /data-testid="nfse-os-separar-peca"[^>]*>.*Separar a peça/);
  assert.doesNotMatch(html, /nfse-os-ja-tem-nfse/);
});

test("nota rejeitada: ainda oferece separar (é o caso de corrigir e tentar de novo)", () => {
  const html = painel({ nota: nota("rejeitada"), pecaEmbutida: situacaoPecaEmbutida(linhas, "rejeitada") });
  assert.match(html, /nfse-os-separar-peca/);
  assert.match(html, />Tentar de novo</);
});

test("NFS-e autorizada: 'Esta OS já tem NFS-e' e nenhum botão de separar", () => {
  for (const status of ["autorizada", "processando"] as const) {
    const html = painel({ nota: nota(status), pecaEmbutida: situacaoPecaEmbutida(linhas, status) });
    assert.match(html, /data-testid="nfse-os-ja-tem-nfse"[^>]*>Esta OS já tem NFS-e\./, status);
    assert.doesNotMatch(html, /nfse-os-separar-peca/, status);
    assert.doesNotMatch(html, /Separar a peça/, status);
  }
});

test("sem peça embutida: caixa igual à de antes", () => {
  const html = painel({ pecaEmbutida: situacaoPecaEmbutida([], null) });
  assert.doesNotMatch(html, /nfse-os-peca-embutida|nfse-os-ja-tem-nfse|Separar a peça/);
  assert.equal(html, painel({}));
});

test("espanhol: explicação e botão traduzidos", async () => {
  await i18n.changeLanguage("es");
  const html = painel({ pecaEmbutida: situacaoPecaEmbutida(linhas, null) });
  await i18n.changeLanguage("pt-BR");
  assert.match(html, /Esta OS tiene una pieza incluida en el precio del servicio/);
  assert.match(html, /Separar la pieza/);
});
