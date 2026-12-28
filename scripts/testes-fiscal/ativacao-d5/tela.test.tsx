// Testes do assistente de ativação do fiscal (Parte D, D5), sem navegador, banco
// nem rede. Só valores inventados. Uso: node scripts/testes-fiscal/ativacao-d5/build.mjs
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { corpoDoErroFiscal, MSG_SEM_CONEXAO } from "@/hooks/useConfigFiscal";
import { useConexaoEmissor } from "@/hooks/useConexaoEmissor";
import { useCscNfce } from "@/hooks/useCscNfce";
import { chamadas, limparFalso, respostas } from "./supabaseFalso";

beforeEach(limparFalso);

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
    const qc = new QueryClient();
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
    const qc = new QueryClient();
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
