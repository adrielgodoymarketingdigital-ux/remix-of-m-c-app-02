// Tomador obrigatório da NFS-e (01/01/2027) num DOM simulado (jsdom +
// testing-library): aviso amarelo antes da data sem travar Emitir; a partir da
// data, Emitir desabilitado até salvar um CPF/CNPJ válido; máscara e validação
// do campo; OS sem cliente; e a gravação (só a coluna do documento, filtrada
// por id + user_id). Sem banco/rede/Spedy.
// Uso: bash scripts/testes-fiscal-tomador/run.sh
import { afterEach, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { useState, type ReactNode } from "react";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
import { PainelNfseOS, type PainelNfseOSProps } from "@/components/fiscal/PainelNfseOS";
import { situacaoTomadorNfse, type ClienteTomador, type SituacaoTomadorNfse } from "@/lib/fiscal/reformaTributaria";
import { ErroDocumentoTomador, useSalvarDocumentoTomador } from "@/hooks/useSalvarDocumentoTomador";
import { limpar, registro, roteiro } from "./supabaseFalso";
import { permissoes } from "./permissoesFalsas";

before(async () => {
  await i18n.use(initReactI18next).init({
    lng: "pt-BR",
    fallbackLng: "pt-BR",
    resources: { "pt-BR": { configuracoes: configuracoesPtBR }, es: { configuracoes: configuracoesEs } },
    interpolation: { escapeValue: false },
  });
});

beforeEach(() => {
  limpar();
  Object.assign(permissoes, { isFuncionario: false, lojaUserId: null, podeSincronizarClientes: false });
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("pt-BR");
});

const ANTES = "2026-12-31";
const DEPOIS = "2027-01-01";
const SEM_DOC: ClienteTomador = { nome: "Fulano", cpf: null, cnpj: null };

function painel(p: Partial<PainelNfseOSProps>) {
  const chamadas = { abrir: 0, confirmar: 0, salvos: [] as string[] };
  render(
    <PainelNfseOS
      nota={null}
      carregando={false}
      erroCarregar={false}
      emitindo={false}
      atualizando={false}
      baixando={null}
      confirmando={false}
      onConfirmando={(a) => { if (a) chamadas.abrir++; }}
      onConfirmarEmissao={() => chamadas.confirmar++}
      onAtualizar={() => {}}
      onBaixar={() => {}}
      onSalvarDocumento={async (d) => { chamadas.salvos.push(d); return true; }}
      {...p}
    />,
  );
  return chamadas;
}

/** Caixa com estado: salvar o documento grava no "cliente" e recalcula a situação (como o refetch real). */
function CaixaComCliente({ hoje, inicial, salvos }: { hoje: string; inicial: ClienteTomador; salvos: string[] }) {
  const [cliente, setCliente] = useState<ClienteTomador>(inicial);
  return (
    <PainelNfseOS
      nota={null} carregando={false} erroCarregar={false} emitindo={false} atualizando={false} baixando={null}
      confirmando={false} onConfirmando={() => {}} onConfirmarEmissao={() => {}} onAtualizar={() => {}} onBaixar={() => {}}
      tomador={situacaoTomadorNfse(cliente, hoje)}
      onSalvarDocumento={async (d) => {
        salvos.push(d);
        setCliente((c) => ({ ...c, cpf: d }));
        return true;
      }}
    />
  );
}

const emitir = () => screen.getByTestId("nfse-os-emitir") as HTMLButtonElement;
const campo = () => screen.getByTestId("nfse-os-tomador-documento") as HTMLInputElement;
const salvar = () => screen.getByTestId("nfse-os-tomador-salvar") as HTMLButtonElement;

// ---------------------------------------------------------------------------
// Antes / depois da data
// ---------------------------------------------------------------------------

test("antes de 01/01/2027, cliente sem documento: aviso amarelo + campo, Emitir continua liberado", () => {
  painel({ tomador: situacaoTomadorNfse(SEM_DOC, ANTES) });
  const caixa = screen.getByTestId("nfse-os-tomador");
  assert.equal(caixa.getAttribute("data-bloqueia"), "nao");
  assert.match(caixa.textContent ?? "", /A partir de 01\/01\/2027 a NFS-e exige CPF ou CNPJ do cliente\. Peça o documento agora\./);
  assert.ok(campo());
  assert.equal(emitir().disabled, false);
});

test("a partir de 01/01/2027 sem documento válido: Emitir desabilitado, mesmo campo para preencher", () => {
  painel({ tomador: situacaoTomadorNfse({ nome: "Fulano", cpf: "123.456.789-00" }, DEPOIS) });
  const caixa = screen.getByTestId("nfse-os-tomador");
  assert.equal(caixa.getAttribute("data-bloqueia"), "sim");
  assert.match(caixa.textContent ?? "", /Cadastre o documento do cliente para emitir/);
  assert.ok(campo());
  assert.equal(emitir().disabled, true);
});

test("Tentar de novo (nota rejeitada) também trava a partir da data", () => {
  painel({
    nota: { id: "n", status: "rejeitada", tentativa: 1, numero: null, motivo_erro: "x", incerto: false, xml_url: null, pdf_url: null, created_at: "2027-01-01", motivo_cancelamento: null, cancelada_em: null },
    tomador: situacaoTomadorNfse(SEM_DOC, DEPOIS),
  });
  assert.ok(screen.getByTestId("nfse-os-tomador"));
  assert.equal(emitir().disabled, true);
});

test("cliente com documento válido: nada de aviso, Emitir liberado nos dois lados da data", () => {
  for (const hoje of [ANTES, DEPOIS]) {
    painel({ tomador: situacaoTomadorNfse({ nome: "Fulano", cpf: "123.456.789-09" }, hoje) });
    assert.equal(screen.queryByTestId("nfse-os-tomador"), null, hoje);
    assert.equal(emitir().disabled, false, hoje);
    cleanup();
  }
});

test("cliente ainda carregando: sem aviso e sem trava (o servidor confere)", () => {
  painel({ tomador: situacaoTomadorNfse(undefined, DEPOIS) });
  assert.equal(screen.queryByTestId("nfse-os-tomador"), null);
  assert.equal(emitir().disabled, false);
});

test("OS sem cliente cadastrado: explica vincular/cadastrar, sem campo; trava só a partir da data", () => {
  painel({ tomador: situacaoTomadorNfse(null, ANTES) });
  assert.match(screen.getByTestId("nfse-os-tomador").textContent ?? "", /não tem cliente cadastrado: edite a OS para vincular ou cadastrar o cliente/);
  assert.equal(screen.queryByTestId("nfse-os-tomador-documento"), null);
  assert.equal(emitir().disabled, false);
  cleanup();
  painel({ tomador: situacaoTomadorNfse(null, DEPOIS) });
  assert.equal(screen.getByTestId("nfse-os-tomador").getAttribute("data-bloqueia"), "sim");
  assert.equal(emitir().disabled, true);
});

// ---------------------------------------------------------------------------
// Campo: máscara, validação e salvar
// ---------------------------------------------------------------------------

test("máscara e validação: CPF inválido mostra erro ao sair do campo e não deixa salvar; CNPJ válido deixa", async () => {
  const u = userEvent.setup();
  painel({ tomador: situacaoTomadorNfse(SEM_DOC, DEPOIS) });
  await u.type(campo(), "12345678900");
  assert.equal(campo().value, "123.456.789-00");
  assert.equal(salvar().disabled, true);
  assert.equal(screen.queryByTestId("nfse-os-tomador-erro"), null); // ainda digitando
  await u.tab();
  assert.match(screen.getByTestId("nfse-os-tomador-erro").textContent ?? "", /CPF ou CNPJ inválido/);
  assert.equal(campo().getAttribute("aria-invalid"), "true");

  await u.clear(campo());
  await u.type(campo(), "11222333000181");
  assert.equal(campo().value, "11.222.333/0001-81");
  assert.equal(screen.queryByTestId("nfse-os-tomador-erro"), null);
  assert.equal(salvar().disabled, false);
});

test("sequência repetida é recusada mesmo com 11 dígitos", async () => {
  const u = userEvent.setup();
  painel({ tomador: situacaoTomadorNfse(SEM_DOC, ANTES) });
  await u.type(campo(), "11111111111");
  assert.equal(salvar().disabled, true);
});

test("salvar documento válido libera o Emitir (a partir da data)", async () => {
  const u = userEvent.setup();
  const salvos: string[] = [];
  render(<CaixaComCliente hoje={DEPOIS} inicial={SEM_DOC} salvos={salvos} />);
  assert.equal(emitir().disabled, true);
  await u.type(campo(), "12345678909");
  await u.click(salvar());
  await waitFor(() => assert.equal(screen.queryByTestId("nfse-os-tomador"), null));
  assert.deepEqual(salvos, ["123.456.789-09"]);
  assert.equal(emitir().disabled, false);
});

test("Enter no campo também salva; falha ao salvar mantém o que foi digitado", async () => {
  const u = userEvent.setup();
  const salvos: string[] = [];
  painel({ tomador: situacaoTomadorNfse(SEM_DOC, ANTES), onSalvarDocumento: async (d) => { salvos.push(d); return false; } });
  await u.type(campo(), "52998224725{Enter}");
  assert.deepEqual(salvos, ["529.982.247-25"]);
  assert.equal(campo().value, "529.982.247-25");
});

test("salvando: botão desabilitado com 'Salvando...'", async () => {
  const u = userEvent.setup();
  painel({ tomador: situacaoTomadorNfse(SEM_DOC, ANTES), salvandoDocumento: true });
  await u.type(campo(), "12345678909");
  assert.equal(salvar().disabled, true);
  assert.match(salvar().textContent ?? "", /Salvando/);
});

// ---------------------------------------------------------------------------
// Diálogos de emissão
// ---------------------------------------------------------------------------

test("diálogo de teste (homologação): aviso de antes da data aparece também ali", () => {
  painel({ confirmando: true, tomador: situacaoTomadorNfse(SEM_DOC, ANTES) });
  const dialogo = screen.getByRole("alertdialog");
  assert.match(dialogo.textContent ?? "", /Peça o documento agora/);
  const confirmar = Array.from(dialogo.querySelectorAll("button")).find((b) => /Emitir|Confirmar/i.test(b.textContent ?? ""))!;
  assert.equal(confirmar.disabled, false);
});

test("diálogo da nota REAL com bloqueio: confirmar desabilitado mesmo com o checkbox marcado", () => {
  painel({ confirmando: true, ambiente: "producao", entendeNotaReal: true, tomador: situacaoTomadorNfse(SEM_DOC, DEPOIS) });
  const dialogo = screen.getByRole("alertdialog");
  const confirmar = Array.from(dialogo.querySelectorAll("button")).find((b) => b.className.includes("bg-red-600"))!;
  assert.equal(confirmar.disabled, true);
  cleanup();
  painel({ confirmando: true, ambiente: "producao", entendeNotaReal: true, tomador: { tipo: "ok" } as SituacaoTomadorNfse });
  const ok = Array.from(screen.getByRole("alertdialog").querySelectorAll("button")).find((b) => b.className.includes("bg-red-600"))!;
  assert.equal(ok.disabled, false);
});

test("textos em espanhol", async () => {
  await i18n.changeLanguage("es");
  painel({ tomador: situacaoTomadorNfse(SEM_DOC, ANTES) });
  assert.match(screen.getByTestId("nfse-os-tomador").textContent ?? "", /A partir del 01\/01\/2027 la NFS-e exige el CPF o CNPJ del cliente/);
  assert.match(salvar().textContent ?? "", /Guardar en el cliente/);
});

// ---------------------------------------------------------------------------
// Gravação no cadastro do cliente
// ---------------------------------------------------------------------------

// Hook chamado sem act() assíncrono: no pacote CJS o act cai no MessageChannel e
// as portas abertas não deixam o node sair. Sem ambiente de act, sem aviso.
// gcTime Infinity: sem timer de coleta pendurado.
const semAct = async <T,>(f: () => Promise<T>): Promise<T> => {
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  g.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    return await f();
  } finally {
    g.IS_REACT_ACT_ENVIRONMENT = true;
  }
};
const clienteQuery = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity }, queries: { gcTime: Infinity } } });
const comQuery = ({ children }: { children: ReactNode }) => <QueryClientProvider client={clienteQuery}>{children}</QueryClientProvider>;

test("gravação: só a coluna do documento, com máscara, filtrada por id + user_id do dono", async () => {
  const { result } = renderHook(() => useSalvarDocumentoTomador("os-1"), { wrapper: comQuery });
  await semAct(() => result.current.mutateAsync({ cliente: { id: "cli-1", cpf: null, cnpj: null }, documento: "12345678909" }));
  assert.equal(registro.tabela, "clientes");
  assert.deepEqual(registro.dados, { cpf: "123.456.789-09" });
  assert.deepEqual(registro.filtros, [["id", "cli-1"], ["user_id", "dono-1"]]);

  limpar();
  await semAct(() => result.current.mutateAsync({ cliente: { id: "cli-1", cpf: "999" }, documento: "11.222.333/0001-81" }));
  assert.deepEqual(registro.dados, { cnpj: "11.222.333/0001-81" });
});

test("gravação: funcionário com permissão de clientes grava no cliente do dono (como useClientes)", async () => {
  Object.assign(permissoes, { isFuncionario: true, lojaUserId: "dono-9", podeSincronizarClientes: true });
  roteiro.usuario = { id: "func-1" };
  const { result } = renderHook(() => useSalvarDocumentoTomador("os-1"), { wrapper: comQuery });
  await semAct(() => result.current.mutateAsync({ cliente: { id: "cli-1" }, documento: "12345678909" }));
  assert.deepEqual(registro.filtros, [["id", "cli-1"], ["user_id", "dono-9"]]);
});

test("gravação: documento inválido não chama o banco; RLS sem linha = naoEncontrado; erro = falha", async () => {
  const { result } = renderHook(() => useSalvarDocumentoTomador("os-1"), { wrapper: comQuery });
  const codigo = async (documento: string) => {
    try {
      await semAct(() => result.current.mutateAsync({ cliente: { id: "cli-1" }, documento }));
      return "ok";
    } catch (e) {
      assert.ok(e instanceof ErroDocumentoTomador);
      // A mensagem do erro nunca carrega o documento.
      assert.doesNotMatch(String((e as Error).message), /\d{3}/);
      return (e as ErroDocumentoTomador).codigo;
    }
  };
  assert.equal(await codigo("123.456.789-00"), "invalido");
  assert.equal(registro.tabela, undefined);
  roteiro.linhas = [];
  assert.equal(await codigo("12345678909"), "naoEncontrado");
  roteiro.erro = { message: "rls" };
  assert.equal(await codigo("12345678909"), "falha");
  roteiro.erro = null;
  roteiro.usuario = null;
  assert.equal(await codigo("12345678909"), "sessao");
});
