// Testes do assistente de ativação do fiscal (Parte D, D5), sem navegador, banco
// nem rede. Só valores inventados. Uso: node scripts/testes-fiscal/ativacao-d5/build.mjs
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { corpoDoErroFiscal, MSG_SEM_CONEXAO } from "@/hooks/useConfigFiscal";
import { useConexaoEmissor } from "@/hooks/useConexaoEmissor";
import { useCscNfce } from "@/hooks/useCscNfce";
import { useDadosEmpresaFiscal } from "@/hooks/useDadosEmpresaFiscal";
import { FormCertificadoA1 } from "@/components/fiscal/FormCertificadoA1";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";
import AtivacaoFiscal from "@/pages/AtivacaoFiscal";
import { CartaoAtivacaoFiscal } from "@/components/fiscal/ativacao/CartaoAtivacaoFiscal";
import { PassoConclusao } from "@/components/fiscal/ativacao/PassoConclusao";
import type { AtivacaoFiscal as Ativacao } from "@/hooks/useAtivacaoFiscal";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import { chamadas, limparFalso, respostas } from "./supabaseFalso";

await i18n.use(initReactI18next).init({
  lng: "pt-BR",
  resources: { "pt-BR": { configuracoes: configuracoesPtBR } },
  interpolation: { escapeValue: false },
});

beforeEach(limparFalso);

// Os temporizadores de limpeza do cache seguram o processo: limpa tudo no fim.
const clientes: QueryClient[] = [];
function novoCliente() {
  const qc = new QueryClient();
  clientes.push(qc);
  return qc;
}
after(() => clientes.forEach((qc) => qc.clear()));

const SENHA = "senha-falsa-123";
const TOKEN = "CSC-FALSO-0123456789";
const espera = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const erroHttp = (status: number, corpo: unknown) =>
  new FunctionsHttpError(new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } }));

/** Usa um hook uma vez, com o QueryClient dado, e devolve o resultado (mutações funcionam sem DOM). */
function usarHook<T>(qc: QueryClient, hook: () => T): T {
  let r: T | undefined;
  function Sonda(): ReactElement | null {
    r = hook();
    return null;
  }
  renderToStaticMarkup(<QueryClientProvider client={qc}><Sonda /></QueryClientProvider>);
  return r as T;
}

/** Tudo que o React Query guarda: mutações (variáveis, dados, erro) e consultas. */
const cacheInteiro = (qc: QueryClient) =>
  qc.getMutationCache().getAll().length +
  JSON.stringify(qc.getMutationCache().getAll().map((m) => [m.state.variables, m.state.data, String(m.state.error)])) +
  JSON.stringify(qc.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]));

// ── Commit 1: cache e mensagens ──
for (const caso of ["sucesso", "falha do servidor", "sem internet"] as const) {
  const resposta = (dados: unknown) => () =>
    caso === "sucesso"
      ? { data: dados, error: null }
      : { data: null, error: caso === "sem internet" ? new FunctionsFetchError(new Error("x")) : erroHttp(400, { error: "Recusado." }) };

  test(`certificado: senha e arquivo não ficam no cache (${caso})`, async () => {
    const qc = novoCliente();
    respostas["function:fiscal-certificado-enviar"] = resposta({
      config: { spedy_company_id: "e1", certificado_validade: "2027-12-01", certificado_status: "valido" },
    });
    const { enviarCertificado } = usarHook(qc, useConexaoEmissor);
    const envio = enviarCertificado.mutateAsync({ arquivo: new File(["conteudo-falso"], "loja.pfx"), senha: SENHA });
    if (caso === "sucesso") await envio;
    else await assert.rejects(envio, new RegExp(caso === "sem internet" ? "Confira sua internet" : "Recusado"));
    await espera();
    const corpo = chamadas.find((c) => c.nome === "fiscal-certificado-enviar")?.corpo as FormData;
    assert.equal(corpo.get("senha"), SENHA, "a senha chegou à função");
    assert.equal(qc.getMutationCache().getAll().length, 0);
    assert.ok(!cacheInteiro(qc).includes(SENHA));
  });

  test(`CSC: não fica no cache (${caso})`, async () => {
    const qc = novoCliente();
    respostas["function:fiscal-csc-salvar"] = resposta({ csc_configurado: true });
    const { salvar } = usarHook(qc, () => useCscNfce(true));
    const envio = salvar.mutateAsync({ csc_id: "1", csc_token: TOKEN });
    if (caso === "sucesso") await envio;
    else await assert.rejects(envio);
    await espera();
    assert.deepEqual(chamadas.find((c) => c.nome === "fiscal-csc-salvar")?.corpo, { csc_id: "1", csc_token: TOKEN });
    assert.equal(qc.getMutationCache().getAll().length, 0);
    assert.ok(!cacheInteiro(qc).includes(TOKEN));
  });
}

test("corpoDoErroFiscal: nunca devolve a mensagem crua da biblioteca", async () => {
  assert.deepEqual(await corpoDoErroFiscal(new FunctionsFetchError(new Error("x"))), { mensagem: MSG_SEM_CONEXAO });
  assert.deepEqual(await corpoDoErroFiscal(new FunctionsRelayError(new Error("x"))), { mensagem: null });
  assert.deepEqual(await corpoDoErroFiscal(new Error("Unexpected token <")), { mensagem: null });
  assert.deepEqual(await corpoDoErroFiscal(erroHttp(400, { error: "Faltam dados.", faltando: ["CNPJ"] })), { mensagem: "Faltam dados.", faltando: ["CNPJ"] });
});

// ── Commit 2: extrações ──
const CNPJ = "11.222.333/0001-81"; // de exemplo
const dadosEmpresa = (loja: Partial<ConfiguracaoLoja> | null, over: { bloqueado?: boolean; carregandoLoja?: boolean } = {}) =>
  usarHook(novoCliente(), () =>
    useDadosEmpresaFiscal({
      loja: loja as ConfiguracaoLoja | null,
      carregandoLoja: false,
      atualizarLoja: () => Promise.resolve(true),
      bloqueado: false,
      desabilitado: false,
      valoresFiscais: {},
      salvarFiscal: () => Promise.resolve(),
      ...over,
    }));

test("dados da empresa: loja em CPF, com CNPJ e carregando", () => {
  assert.equal(dadosEmpresa({ tipo_documento: "cpf", cnpj: CNPJ } as Partial<ConfiguracaoLoja>).perfilCpf, true);
  const r = dadosEmpresa({ cnpj: CNPJ, razao_social: "EMPRESA EXEMPLO" });
  assert.equal(r.perfilCpf, false);
  assert.equal(r.propsEmpresa.cnpjLoja, CNPJ);
  assert.equal(r.propsEmpresa.razaoSocialLoja, "EMPRESA EXEMPLO");
  assert.equal(r.propsEmpresa.desabilitado, false);
  assert.equal(r.propsPrevia, null);
  assert.equal(dadosEmpresa(null, { carregandoLoja: true }).propsEmpresa.desabilitado, true);
});

test("dados da empresa: buscar consulta só o CNPJ; filial e loja em CPF não consultam", async () => {
  const buscar = async (r: ReturnType<typeof dadosEmpresa>) => {
    r.propsEmpresa.onBuscar();
    await espera();
    return chamadas.filter((c) => c.nome === "consultar-cnpj");
  };
  assert.deepEqual(await buscar(dadosEmpresa({ cnpj: CNPJ }, { bloqueado: true })), []);
  assert.deepEqual(await buscar(dadosEmpresa({ cnpj: CNPJ, tipo_documento: "cpf" } as Partial<ConfiguracaoLoja>)), []);
  assert.deepEqual((await buscar(dadosEmpresa({ cnpj: CNPJ }))).map((c) => c.corpo), [{ cnpj: "11222333000181" }]);
});

test("formulário do certificado: senha protegida, sem autocomplete e vazia", () => {
  const html = renderToStaticMarkup(
    <FormCertificadoA1 desabilitado={false} enviando={false} onEnviar={() => Promise.resolve(true)} onErroLocal={() => {}} />,
  );
  const senha = /<input[^>]*id="fiscal-certificado-senha"[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(senha, /type="password"/);
  assert.match(senha, /autocomplete="new-password"/i);
  assert.match(senha, /value=""/);
  assert.match(html, /type="file"[^>]*accept="\.pfx,\.p12/);
});

// ── Commit 3: assistente ──
const html = (el: ReactElement, qc = novoCliente()) =>
  renderToStaticMarkup(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);

/** A página com o resultado das duas consultas de acesso já conhecido (liberado = fiscal_meu_acesso). */
function pagina(admin: boolean, liberado: boolean | undefined, filial = false) {
  const qc = novoCliente();
  qc.setQueryData(["is-admin-mecapp"], admin);
  if (liberado !== undefined) qc.setQueryData(["fiscal-meu-acesso"], liberado);
  (globalThis as { __filial?: boolean }).__filial = filial;
  return html(<AtivacaoFiscal />, qc);
}

test("acesso: admin e dono liberado entram; os demais não montam nada do assistente", () => {
  assert.match(pagina(true, undefined), /Ativar o fiscal/);
  assert.match(pagina(false, true), /Ativar o fiscal/);
  // Dono não liberado, funcionário e gerente: a RPC devolve false para os três.
  assert.equal(pagina(false, false), "");
  const verificando = pagina(false, undefined);
  assert.match(verificando, /animate-spin/);
  assert.doesNotMatch(verificando, /Ativar o fiscal/);
});

test("filial: só o aviso, sem passos", () => {
  const h = pagina(false, true, true);
  assert.match(h, /data-testid="ativacao-filial"/);
  assert.doesNotMatch(h, /ativacao-carregando|progresso-ativacao/);
});

const situacao = (producao: boolean) => ({
  producao,
  uso: { usadas: 0, limite: 50 },
  cscConfigurado: false,
  config: { regime_tributario: "simples_nacional", spedy_company_id: "e1", certificado_status: "valido", certificado_validade: "2027-11-20" },
  estado: {
    termosAceitos: true, dadosCompletos: true, conectada: true,
    certificadoStatus: "valido", certificadoValidade: "2027-11-20", hoje: "2026-12-28",
  },
}) as unknown as Ativacao;

test("conclusão em teste: lista o que falta da NFS-e com link e avisa que teste não conta", () => {
  const h = html(<PassoConclusao ativacao={situacao(false)} onCadastrarCsc={() => {}} />);
  for (const item of ["codigos", "aliquota", "atividade", "revisado"] as const) assert.ok(h.includes(configuracoesPtBR.nfse.checklist[item]));
  assert.match(h, /href="\/configuracoes\/fiscal"/);
  assert.match(h, /0 de 50/);
  assert.match(h, /Notas de teste não contam/);
  assert.match(h, /Cadastrar CSC/);
});

test("loja em produção: só leitura, sem nenhum botão e sem texto de teste", () => {
  const h = html(<PassoConclusao ativacao={situacao(true)} />);
  assert.match(h, /Sua loja está em produção/);
  assert.doesNotMatch(h, /<button/);
  assert.doesNotMatch(h, /ambiente de teste|Notas de teste/);
});

test("cartão da tela Fiscal: rótulo conforme a situação e link para o assistente", () => {
  const cfg = { spedy_company_id: null, certificado_status: null, certificado_validade: null };
  const comeco = html(<CartaoAtivacaoFiscal config={null} />);
  assert.match(comeco, /Começar/);
  assert.match(comeco, /href="\/configuracoes\/fiscal\/ativacao"/);
  assert.match(html(<CartaoAtivacaoFiscal config={cfg} />), /Continuar ativação/);
  assert.match(html(<CartaoAtivacaoFiscal config={{ ...cfg, ambiente: "producao" }} />), /Ver situação/);
});

test("arquivos do assistente não usam console nem storage do navegador", () => {
  const pasta = "src/components/fiscal/ativacao";
  const arquivos = [
    ...readdirSync(pasta).map((a) => `${pasta}/${a}`),
    "src/components/fiscal/FormCertificadoA1.tsx",
    "src/components/fiscal/SecaoCscNfce.tsx",
    "src/hooks/useAtivacaoFiscal.ts",
    "src/hooks/useConexaoEmissor.ts",
    "src/hooks/useCscNfce.ts",
    "src/hooks/useDadosEmpresaFiscal.ts",
    "src/lib/fiscal/ativacao.ts",
    "src/pages/AtivacaoFiscal.tsx",
  ];
  assert.ok(arquivos.length > 10);
  for (const a of arquivos) {
    assert.doesNotMatch(readFileSync(a, "utf8"), /console\.|localStorage|sessionStorage|indexedDB|document\.cookie/, a);
  }
});
