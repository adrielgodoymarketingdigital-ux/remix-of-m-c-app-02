// Tela do "Cancelar NFS-e" num DOM simulado (jsdom + testing-library): botão no
// painel da OS só para nota autorizada, diálogo em dois passos (motivo +
// checkbox) e os estados "aguardando o emissor" e "cancelada". Sem banco/rede.
// Uso: bash scripts/testes-fiscal-cancelar-nfse/run.sh
import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import { PainelNfseOS, type PainelNfseOSProps } from "@/components/fiscal/PainelNfseOS";
import { DialogCancelarNfse } from "@/components/fiscal/DialogCancelarNfse";
import {
  acoesNfse,
  cancelamentoSemResposta,
  corpoCancelamentoNfse,
  dataCancelamentoNfse,
  estadoCancelamentoNfse,
  type NotaNfseOS,
  podeConfirmarCancelamento,
  validarMotivoCancelamento,
} from "@/lib/fiscal/nfse";

before(async () => {
  await i18n.use(initReactI18next).init({
    lng: "pt-BR",
    fallbackLng: "pt-BR",
    resources: { "pt-BR": { configuracoes: configuracoesPtBR }, es: { configuracoes: configuracoesEs } },
    interpolation: { escapeValue: false },
  });
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("pt-BR");
});

const AUTORIZADA: NotaNfseOS = {
  id: "n1", status: "autorizada", tentativa: 1, numero: "14", motivo_erro: null, incerto: false,
  xml_url: "u/n1.xml", pdf_url: "u/n1.pdf", created_at: "2026-12-16", motivo_cancelamento: null, cancelada_em: null,
};
const MOTIVO = "Serviço não realizado, nota emitida por engano";

function painel(p: Partial<PainelNfseOSProps>) {
  const chamadas = { cancelar: 0, atualizar: 0 };
  render(
    <PainelNfseOS
      nota={null}
      carregando={false}
      erroCarregar={false}
      emitindo={false}
      atualizando={false}
      baixando={null}
      confirmando={false}
      onConfirmando={() => {}}
      onConfirmarEmissao={() => {}}
      onAtualizar={() => chamadas.atualizar++}
      onBaixar={() => {}}
      onCancelar={() => chamadas.cancelar++}
      {...p}
    />,
  );
  return chamadas;
}
const botaoCancelar = () => screen.queryByTestId("nfse-os-cancelar");

// ---------------------------------------------------------------------------
// Botão no painel
// ---------------------------------------------------------------------------

test("botão 'Cancelar NFS-e' aparece só na nota autorizada (sem pedido em andamento)", () => {
  const c = painel({ nota: AUTORIZADA });
  const b = botaoCancelar();
  assert.ok(b);
  assert.match(b!.textContent ?? "", /Cancelar NFS-e/);
  fireEvent.click(b!);
  assert.equal(c.cancelar, 1);
  // XML/PDF seguem lá.
  assert.ok(screen.getByText("Baixar PDF"));
  assert.ok(screen.getByText("Baixar XML"));
});

test("sem nota, processando, rejeitada, erro e cancelada: nenhum botão de cancelar", () => {
  for (const nota of [
    null,
    { ...AUTORIZADA, status: "processando" as const },
    { ...AUTORIZADA, status: "rejeitada" as const, motivo_erro: "A prefeitura recusou a nota." },
    { ...AUTORIZADA, status: "erro" as const },
    { ...AUTORIZADA, status: "cancelada" as const, cancelada_em: "2026-12-17T13:00:00.000Z" },
  ]) {
    painel({ nota });
    assert.equal(botaoCancelar(), null, String(nota?.status));
    cleanup();
  }
});

test("sem onCancelar (quem chama não liberou) o botão não aparece", () => {
  painel({ nota: AUTORIZADA, onCancelar: undefined });
  assert.equal(botaoCancelar(), null);
});

test("estado 'aguardando': aviso, botão Atualizar e nada de Cancelar de novo", () => {
  const c = painel({ nota: { ...AUTORIZADA, motivo_cancelamento: MOTIVO } });
  assert.match(screen.getByTestId("nfse-os-cancelamento-aguardando").textContent ?? "", /Cancelamento solicitado, aguardando o emissor/);
  assert.equal(botaoCancelar(), null);
  fireEvent.click(screen.getByText("Atualizar status"));
  assert.equal(c.atualizar, 1);
  assert.ok(screen.getByText("Baixar PDF"));
});

test("estado 'cancelada': data dd/mm/aaaa (Brasília) e motivo; XML/PDF disponíveis; sem Atualizar", () => {
  // 02:30 UTC de 18/12 ainda é 17/12 em Brasília.
  painel({ nota: { ...AUTORIZADA, status: "cancelada", motivo_cancelamento: MOTIVO, cancelada_em: "2026-12-18T02:30:00.000Z" } });
  const caixa = screen.getByTestId("nfse-os-cancelada");
  assert.match(caixa.textContent ?? "", /NFS-e cancelada em 17\/12\/2026/);
  assert.match(caixa.textContent ?? "", new RegExp(`Motivo: ${MOTIVO}`));
  assert.ok(screen.getByText("Baixar PDF"));
  assert.ok(screen.getByText("Baixar XML"));
  assert.equal(screen.queryByText("Atualizar status"), null);
  assert.equal(screen.queryByText("Tentar de novo"), null);
});

test("cancelada fora do MecApp (sem motivo nem data): só 'NFS-e cancelada'", () => {
  painel({ nota: { ...AUTORIZADA, status: "cancelada" } });
  assert.equal((screen.getByTestId("nfse-os-cancelada").textContent ?? "").trim(), "NFS-e cancelada");
});

// ---------------------------------------------------------------------------
// Diálogo
// ---------------------------------------------------------------------------

function dialogo(ambiente: "homologacao" | "producao" = "producao") {
  const enviados: string[] = [];
  render(<DialogCancelarNfse open onOpenChange={() => {}} ambiente={ambiente} cancelando={false} onConfirmar={(m) => enviados.push(m)} />);
  return enviados;
}
const continuar = () => screen.getByTestId("cancelar-nfse-continuar") as HTMLButtonElement;
const campo = () => screen.getByTestId("cancelar-nfse-motivo") as HTMLTextAreaElement;
const checkbox = () => screen.getByTestId("cancelar-nfse-checkbox");

test("diálogo: aviso em linguagem simples, campo Motivo (máx. 255) e checkbox; começa desabilitado", () => {
  dialogo();
  assert.ok(screen.getByText(/ação fiscal real/));
  assert.ok(screen.getByText(/no mesmo mês da emissão, antes de declarar o imposto/));
  assert.ok(screen.getByText(/Confirme com seu contador/));
  assert.equal(campo().maxLength, 255);
  assert.ok(screen.getByText("Entendo que o cancelamento é uma ação fiscal e não pode ser desfeito"));
  assert.equal(continuar().disabled, true);
  // Produção não mostra o aviso de teste; homologação mostra.
  assert.equal(screen.queryByTestId("cancelar-nfse-aviso-teste"), null);
  cleanup();
  dialogo("homologacao");
  assert.ok(screen.getByTestId("cancelar-nfse-aviso-teste"));
});

test("diálogo exige motivo válido E checkbox; motivo curto mostra o erro", async () => {
  const u = userEvent.setup();
  dialogo();
  await u.type(campo(), "curto");
  assert.match(screen.getByTestId("cancelar-nfse-erro").textContent ?? "", /pelo menos 15 caracteres/);
  await u.click(checkbox());
  assert.equal(continuar().disabled, true, "checkbox sem motivo válido");
  await u.clear(campo());
  await u.type(campo(), MOTIVO);
  assert.equal(screen.queryByTestId("cancelar-nfse-erro"), null);
  assert.equal(continuar().disabled, false);
  await u.click(checkbox());
  assert.equal(continuar().disabled, true, "motivo válido sem checkbox");
});

test("diálogo em dois passos: Continuar revisa; só o segundo clique confirma, com o motivo sem espaços nas pontas", async () => {
  const u = userEvent.setup();
  const enviados = dialogo();
  await u.type(campo(), `  ${MOTIVO}  `);
  await u.click(checkbox());
  await u.click(continuar());
  assert.deepEqual(enviados, [], "primeiro passo não envia");
  assert.ok(screen.getByText("Confirmar o cancelamento?"));
  assert.equal(screen.getByTestId("cancelar-nfse-motivo-revisao").textContent, MOTIVO);
  // Voltar preserva o que foi digitado.
  await u.click(screen.getByText("Voltar"));
  assert.equal(campo().value.trim(), MOTIVO);
  await u.click(continuar());
  await u.click(screen.getByTestId("cancelar-nfse-confirmar"));
  assert.deepEqual(enviados, [MOTIVO]);
});

test("diálogo: quebra de linha colada vira espaço (uma linha só)", () => {
  dialogo();
  fireEvent.change(campo(), { target: { value: "Primeira parte do motivo\nsegunda parte" } });
  assert.equal(campo().value, "Primeira parte do motivo segunda parte");
});

test("diálogo (es): textos traduzidos", async () => {
  await i18n.changeLanguage("es");
  dialogo();
  assert.ok(screen.getByText(/acción fiscal real/));
  assert.ok(screen.getByText("Entiendo que la cancelación es una acción fiscal y no se puede deshacer"));
  cleanup();
  painel({ nota: { ...AUTORIZADA, motivo_cancelamento: MOTIVO } });
  assert.match(screen.getByTestId("nfse-os-cancelamento-aguardando").textContent ?? "", /Cancelación solicitada, esperando al emisor/);
});

// ---------------------------------------------------------------------------
// Regras puras
// ---------------------------------------------------------------------------

test("regras: limites 15..255, sem quebra de linha; estado do cancelamento; corpo com confirmarCancelamento", () => {
  assert.equal(validarMotivoCancelamento("x".repeat(14)).ok, false);
  assert.equal(validarMotivoCancelamento("x".repeat(15)).ok, true);
  assert.equal(validarMotivoCancelamento("x".repeat(255)).ok, true);
  assert.equal(validarMotivoCancelamento("x".repeat(256)).ok, false);
  assert.deepEqual(validarMotivoCancelamento("Linha um do motivo\nlinha dois"), { ok: false, erro: "quebra_linha" });
  assert.equal(podeConfirmarCancelamento(MOTIVO, false), false);
  assert.equal(podeConfirmarCancelamento(MOTIVO, true), true);
  assert.equal(estadoCancelamentoNfse(null), null);
  assert.equal(estadoCancelamentoNfse({ ...AUTORIZADA, status: "rejeitada" }), null);
  assert.equal(estadoCancelamentoNfse(AUTORIZADA), "pode_cancelar");
  assert.equal(estadoCancelamentoNfse({ ...AUTORIZADA, motivo_cancelamento: MOTIVO }), "aguardando");
  assert.equal(estadoCancelamentoNfse({ ...AUTORIZADA, status: "cancelada" }), "cancelada");
  assert.deepEqual(corpoCancelamentoNfse("n1", `  ${MOTIVO} `), { nota_id: "n1", motivo: MOTIVO, confirmarCancelamento: true });
  assert.equal(dataCancelamentoNfse(null), null);
  assert.equal(dataCancelamentoNfse("2026-12-22T15:00:00.000Z"), "22/12/2026");
});

// ---------------------------------------------------------------------------
// Reemissão depois de cancelar e pedido sem resposta
// ---------------------------------------------------------------------------

test("depois de cancelada: 'Emitir NFS-e' volta e a nota cancelada fica visível acima, como histórico", () => {
  painel({ nota: { ...AUTORIZADA, status: "cancelada", motivo_cancelamento: MOTIVO, cancelada_em: "2026-12-17T13:00:00.000Z" } });
  const emitir = screen.getByText("Emitir NFS-e");
  const cancelada = screen.getByTestId("nfse-os-cancelada");
  assert.ok(emitir);
  // A caixa da cancelada vem antes do botão no documento.
  assert.ok(cancelada.compareDocumentPosition(emitir) & Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(screen.queryByText("Tentar de novo"), null);
  assert.equal(botaoCancelar(), null);
  assert.deepEqual(acoesNfse({ ...AUTORIZADA, status: "cancelada" }).emitir, true);
});

test("diálogo de emissão REAL: texto novo sobre cancelar (pt-BR e es), sem 'Não há cancelamento por aqui'", async () => {
  painel({ nota: null, ambiente: "producao", confirmando: true });
  assert.ok(screen.getByText(/Se precisar cancelar, use o botão Cancelar NFS-e nesta mesma caixa, dentro do prazo do município; confirme com seu contador\./));
  assert.equal(screen.queryByText(/Não há cancelamento por aqui/), null);
  cleanup();
  await i18n.changeLanguage("es");
  painel({ nota: null, ambiente: "producao", confirmando: true });
  assert.ok(screen.getByText(/Si necesitas cancelarla, usa el botón Cancelar NFS-e/));
  assert.equal(screen.queryByText(/No hay cancelación por aquí/), null);
});

test("aguardando há mais de 24 horas: aviso para falar com suporte/contador; antes disso, não", () => {
  const pedido = "2026-12-20T12:00:00.000Z";
  const nota = { ...AUTORIZADA, motivo_cancelamento: MOTIVO, cancelamento_solicitado_em: pedido };
  const c = painel({ nota, agora: Date.parse("2026-12-21T12:00:01.000Z") });
  assert.match(screen.getByTestId("nfse-os-cancelamento-sem-resposta").textContent ?? "", /O emissor ainda não confirmou\. Fale com o suporte ou seu contador\./);
  // Só texto: nenhum pedido novo, nenhum botão de cancelar.
  assert.equal(botaoCancelar(), null);
  assert.equal(c.cancelar, 0);
  cleanup();
  painel({ nota, agora: Date.parse("2026-12-21T11:59:59.000Z") });
  assert.ok(screen.getByTestId("nfse-os-cancelamento-aguardando"));
  assert.equal(screen.queryByTestId("nfse-os-cancelamento-sem-resposta"), null);
});

test("regras: cancelamentoSemResposta só para 'aguardando' com hora do pedido e mais de 24 horas", () => {
  const agora = Date.parse("2026-12-23T12:00:00.000Z");
  const base = { ...AUTORIZADA, motivo_cancelamento: MOTIVO };
  assert.equal(cancelamentoSemResposta({ ...base, cancelamento_solicitado_em: "2026-12-22T11:00:00.000Z" }, agora), true);
  assert.equal(cancelamentoSemResposta({ ...base, cancelamento_solicitado_em: "2026-12-22T13:00:00.000Z" }, agora), false);
  assert.equal(cancelamentoSemResposta({ ...base, cancelamento_solicitado_em: null }, agora), false);
  assert.equal(cancelamentoSemResposta({ ...AUTORIZADA, cancelamento_solicitado_em: "2026-12-01T00:00:00.000Z" }, agora), false);
  assert.equal(cancelamentoSemResposta({ ...base, status: "cancelada", cancelamento_solicitado_em: "2026-12-01T00:00:00.000Z" }, agora), false);
  assert.equal(cancelamentoSemResposta(null, agora), false);
});
