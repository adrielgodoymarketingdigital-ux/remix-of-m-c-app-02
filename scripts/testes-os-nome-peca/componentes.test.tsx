// Componentes do "nome da peça separada" num DOM simulado (jsdom + testing-library).
// Diálogo "Separar a peça" (campo Nome da peça) e lista "Produtos/Peças Selecionados"
// da OS (SelecionadorProduto REAL; só useProdutos/cadastro/Supabase falsos).
// Uso: bash scripts/testes-os-nome-peca/run.sh
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import servicosPtBR from "@/locales/pt-BR/servicos";
import servicosEs from "@/locales/es/servicos";
import { DialogSepararPecaOS } from "@/components/fiscal/DialogSepararPecaOS";
import { SelecionadorProduto } from "@/components/ordens/SelecionadorProduto";
import { linhasComPecaEmbutida, type SeparacaoPeca } from "@/lib/ordemServico/separarPecaOS";
import type { ProdutoUtilizado } from "@/types/ordem-servico";
import { TooltipProvider } from "@/components/ui/tooltip";

before(async () => {
  await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  fallbackLng: "pt-BR",
  resources: {
    "pt-BR": { configuracoes: configuracoesPtBR, servicos: servicosPtBR },
    es: { configuracoes: configuracoesEs, servicos: servicosEs },
  },
  interpolation: { escapeValue: false },
  });
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("pt-BR");
});

// ---------------------------------------------------------------------------
// Diálogo "Separar a peça"
const LINHAS = linhasComPecaEmbutida({
  servicos_realizados: [{ nome: "Troca de Bateria iPhone 13 1 Linha", preco: 250, custo: 90, peca_valor: 90 }],
});

function abrirDialogo() {
  const enviados: SeparacaoPeca[][] = [];
  render(<DialogSepararPecaOS open onOpenChange={() => {}} linhas={LINHAS} salvando={false} onConfirmar={(s) => enviados.push(s)} />);
  return enviados;
}
const botao = (nome: RegExp) => screen.getByRole("button", { name: nome });
const campoNome = () => screen.getByTestId("separar-nome-peca") as HTMLInputElement;
const campoVenda = () => screen.getByLabelText("Valor de venda da peça") as HTMLInputElement;

test("diálogo: campo Nome da peça opcional, com placeholder e limite de 80", () => {
  abrirDialogo();
  const campo = campoNome();
  assert.equal(campo.placeholder, "Ex.: Bateria iPhone 13");
  assert.equal(campo.maxLength, 80);
  assert.ok(screen.getByText("Nome da peça (opcional)"));
  // Só o valor de venda é obrigatório.
  assert.equal(botao(/Continuar/).hasAttribute("disabled"), true);
  fireEvent.change(campoVenda(), { target: { value: "150" } });
  assert.equal(botao(/Continuar/).hasAttribute("disabled"), false, "nome vazio não bloqueia");
});

test("diálogo: nome vazio -> revisão mostra o nome padrão e o envio vai SEM 'nome'", async () => {
  const u = userEvent.setup();
  const enviados = abrirDialogo();
  await u.type(campoVenda(), "150");
  await u.click(botao(/Continuar/));
  assert.equal(screen.getByTestId("separar-nome-revisao").textContent, "Peça - Troca de Bateria iPhone 13 1 Linha");
  assert.equal(screen.queryByTestId("separar-nome-peca"), null, "revisão sem campo");
  await u.click(botao(/Confirmar separação/));
  assert.deepEqual(enviados, [[{ indice: 0, chave: "0", preco: 250, custo: 90, venda: 150 }]]);
  assert.equal("nome" in enviados[0][0], false);
});

test("diálogo: nome digitado aparece na revisão e vai aparado dentro do item", async () => {
  const u = userEvent.setup();
  const enviados = abrirDialogo();
  await u.type(campoVenda(), "150");
  await u.type(campoNome(), "  Bateria iPhone 13  ");
  await u.click(botao(/Continuar/));
  assert.equal(screen.getByTestId("separar-nome-revisao").textContent, "Bateria iPhone 13");
  // Voltar mantém o que foi digitado.
  await u.click(botao(/Voltar/));
  assert.equal(campoNome().value, "  Bateria iPhone 13  ");
  await u.click(botao(/Continuar/));
  await u.click(botao(/Confirmar separação/));
  assert.deepEqual(enviados, [[{ indice: 0, chave: "0", preco: 250, custo: 90, venda: 150, nome: "Bateria iPhone 13" }]]);
});

test("diálogo: digitar mais de 80 para no 80; colado com 81 (sem maxLength) mostra erro e bloqueia", async () => {
  const u = userEvent.setup();
  abrirDialogo();
  await u.type(campoVenda(), "150");
  await u.type(campoNome(), "x".repeat(85));
  assert.equal(campoNome().value.length, 80);
  assert.equal(botao(/Continuar/).hasAttribute("disabled"), false);
  // Valor forçado acima do limite (ex.: navegador que ignora maxLength).
  fireEvent.change(campoNome(), { target: { value: "y".repeat(81) } });
  assert.ok(screen.getByText("Use no máximo 80 caracteres."));
  assert.equal(botao(/Continuar/).hasAttribute("disabled"), true);
});

test("diálogo em espanhol: rótulo e placeholder traduzidos", async () => {
  await i18n.changeLanguage("es");
  abrirDialogo();
  assert.ok(screen.getByText("Nombre de la pieza (opcional)"));
  assert.equal(campoNome().placeholder, "Ej.: Batería iPhone 13");
});

// ---------------------------------------------------------------------------
// Lista "Produtos/Peças Selecionados" (SelecionadorProduto real)
const peca = (id: string, nome: string, chave?: string): ProdutoUtilizado => ({
  id, nome, tipo: "peca", quantidade: 1, preco_unitario: 150, custo_unitario: 90, preco_total: 150,
  ...(chave !== undefined ? { avulso: true, separado_da_linha: chave } : {}),
});
// Serviços como o formulário da OS os guarda (linha_id em linha_os; peca_valor no topo).
const SERVICOS = [
  { id: "srv-a", nome: "Troca de Bateria iPhone 13", preco: 100, custo: 0, peca_valor: 0, linha_os: { linha_id: "L-1" } },
  { id: "srv-b", nome: "Troca de tela", preco: 120, custo: 0, peca_valor: 0 },
  { id: "srv-c", nome: "Limpeza", preco: 50, custo: 0 },
];

function Lista({ inicial, aoMudar, aoEnviar }: {
  inicial: ProdutoUtilizado[];
  aoMudar?: (p: ProdutoUtilizado[]) => void;
  aoEnviar?: () => void;
}) {
  const [produtos, setProdutos] = useState(inicial);
  return (
    // O app tem TooltipProvider na raiz (App.tsx).
    <TooltipProvider>
      <form onSubmit={(e) => { e.preventDefault(); aoEnviar?.(); }}>
        <SelecionadorProduto
          value={produtos}
          onChange={(p) => { aoMudar?.(p); setProdutos(p); }}
          servicos={SERVICOS}
        />
      </form>
    </TooltipProvider>
  );
}
const itemDe = (nome: string) => screen.getByText(nome).closest(".bg-muted") as HTMLElement;

test("etiqueta: achou por linha_id, por posição, e não achou; peça do cadastro sem etiqueta", () => {
  render(<Lista inicial={[
    peca("avulso-1", "Peça por id", "L-1"),
    peca("avulso-2", "Peça por posição", "1"),
    peca("avulso-3", "Peça órfã", "L-9"),
    peca("avulso-4", "Peça posição sem marca", "2"),
    peca("peca-cad", "Tela do cadastro"),
  ]} />);
  const etiqueta = (nome: string) => within(itemDe(nome)).queryByTestId("etiqueta-peca-separada")?.textContent ?? null;
  assert.equal(etiqueta("Peça por id"), "Peça separada do serviço: Troca de Bateria iPhone 13");
  assert.equal(etiqueta("Peça por posição"), "Peça separada do serviço: Troca de tela");
  assert.equal(etiqueta("Peça órfã"), "Peça separada de um serviço");
  assert.equal(etiqueta("Peça posição sem marca"), "Peça separada de um serviço", "Limpeza não tem peca_valor 0");
  assert.equal(etiqueta("Tela do cadastro"), null);
  // Lápis só nas peças separadas.
  assert.equal(screen.getAllByTestId("renomear-peca-separada").length, 4);
  assert.equal(within(itemDe("Tela do cadastro")).queryByTestId("renomear-peca-separada"), null);
});

test("etiqueta sem a lista de serviços (prop ausente): genérica", () => {
  render(<TooltipProvider><SelecionadorProduto value={[peca("avulso-1", "Peça X", "L-1")]} onChange={() => {}} /></TooltipProvider>);
  assert.equal(screen.getByTestId("etiqueta-peca-separada").textContent, "Peça separada de um serviço");
});

test("etiqueta em espanhol", async () => {
  await i18n.changeLanguage("es");
  render(<Lista inicial={[peca("avulso-1", "Peça X", "L-1"), peca("avulso-2", "Peça Y", "L-9")]} />);
  const textos = screen.getAllByTestId("etiqueta-peca-separada").map((e) => e.textContent);
  assert.deepEqual(textos, ["Pieza separada del servicio: Troca de Bateria iPhone 13", "Pieza separada de un servicio"]);
});

test("renomear: lápis -> campo -> confirmar troca o nome no estado da OS (só daquele item)", async () => {
  const u = userEvent.setup();
  const mudancas: ProdutoUtilizado[][] = [];
  render(<Lista inicial={[peca("peca-cad", "Tela do cadastro"), peca("avulso-1", "Peça - Troca de Bateria iPhone 13", "L-1")]} aoMudar={(p) => mudancas.push(p)} />);
  await u.click(screen.getByTestId("renomear-peca-separada"));
  const campo = screen.getByTestId("campo-nome-peca-separada") as HTMLInputElement;
  assert.equal(campo.value, "Peça - Troca de Bateria iPhone 13");
  assert.equal(campo.maxLength, 80);
  await u.clear(campo);
  await u.type(campo, "  Bateria iPhone 13 ");
  await u.click(screen.getByTestId("confirmar-nome-peca-separada"));
  assert.equal(screen.getByTestId("nome-peca-separada").textContent, "Bateria iPhone 13");
  assert.equal(mudancas.length, 1);
  assert.deepEqual(mudancas[0][1], { ...peca("avulso-1", "Bateria iPhone 13", "L-1") });
  assert.deepEqual(mudancas[0][0], peca("peca-cad", "Tela do cadastro"), "peça do cadastro intacta");
  // Etiqueta continua.
  assert.equal(screen.getByTestId("etiqueta-peca-separada").textContent, "Peça separada do serviço: Troca de Bateria iPhone 13");
});

test("renomear: cancelar não muda nada", async () => {
  const u = userEvent.setup();
  const mudancas: ProdutoUtilizado[][] = [];
  render(<Lista inicial={[peca("avulso-1", "Nome antigo", "L-1")]} aoMudar={(p) => mudancas.push(p)} />);
  await u.click(screen.getByTestId("renomear-peca-separada"));
  await u.type(screen.getByTestId("campo-nome-peca-separada"), " novo");
  await u.click(screen.getByTestId("cancelar-nome-peca-separada"));
  assert.equal(screen.getByTestId("nome-peca-separada").textContent, "Nome antigo");
  assert.equal(mudancas.length, 0);
  // Reabrir começa do nome atual (não do texto cancelado).
  await u.click(screen.getByTestId("renomear-peca-separada"));
  assert.equal((screen.getByTestId("campo-nome-peca-separada") as HTMLInputElement).value, "Nome antigo");
});

test("renomear: vazio (ou só espaços) volta ao nome anterior", async () => {
  const u = userEvent.setup();
  const mudancas: ProdutoUtilizado[][] = [];
  render(<Lista inicial={[peca("avulso-1", "Nome antigo", "L-1")]} aoMudar={(p) => mudancas.push(p)} />);
  await u.click(screen.getByTestId("renomear-peca-separada"));
  const campo = screen.getByTestId("campo-nome-peca-separada");
  await u.clear(campo);
  await u.type(campo, "   ");
  await u.click(screen.getByTestId("confirmar-nome-peca-separada"));
  assert.equal(screen.getByTestId("nome-peca-separada").textContent, "Nome antigo");
  assert.equal(mudancas.length, 0);
});

test("renomear: Enter confirma e NÃO envia o formulário da OS", async () => {
  const u = userEvent.setup();
  let envios = 0;
  render(<Lista inicial={[peca("avulso-1", "Nome antigo", "L-1")]} aoEnviar={() => envios++} />);
  await u.click(screen.getByTestId("renomear-peca-separada"));
  const campo = screen.getByTestId("campo-nome-peca-separada");
  await u.clear(campo);
  await u.type(campo, "Bateria{Enter}");
  assert.equal(screen.getByTestId("nome-peca-separada").textContent, "Bateria");
  assert.equal(envios, 0);
});
