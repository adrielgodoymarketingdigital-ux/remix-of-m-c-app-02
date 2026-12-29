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
import { AvisoUsoNotas } from "@/components/fiscal/AvisoUsoNotas";
import { useUsoNotasFiscais } from "@/hooks/useUsoNotasFiscais";
import { PassoConclusao } from "@/components/fiscal/ativacao/PassoConclusao";
import { PassoProducao } from "@/components/fiscal/ativacao/PassoProducao";
import { useProducaoLoja } from "@/hooks/useProducaoLoja";
import type { AtivacaoFiscal as Ativacao } from "@/hooks/useAtivacaoFiscal";
import configuracoesPtBR from "@/locales/pt-BR/configuracoes";
import configuracoesEs from "@/locales/es/configuracoes";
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

const situacao = (producao: boolean, etapa = "nenhuma", extra: object = {}) => ({
  producao,
  producaoLoja: { etapa, enviando: false, enviar: () => Promise.resolve() },
  uso: { usadas: 0, limite: 50 },
  cscConfigurado: false,
  config: { regime_tributario: "simples_nacional", spedy_company_id: "e1", certificado_status: "valido", certificado_validade: "2027-11-20" },
  estado: {
    termosAceitos: true, dadosCompletos: true, conectada: true,
    certificadoStatus: "valido", certificadoValidade: "2027-11-20", hoje: "2026-12-28",
  },
  ...extra,
}) as unknown as Ativacao;

test("conclusão em teste: lista o que falta da NFS-e com link e avisa que teste não conta", () => {
  const h = html(<PassoConclusao ativacao={situacao(false)} onCadastrarCsc={() => {}} />);
  for (const item of ["codigos", "aliquota", "atividade", "revisado"] as const) assert.ok(h.includes(configuracoesPtBR.nfse.checklist[item]));
  assert.match(h, /href="\/configuracoes\?aba=fiscal&amp;secao=empresa"/);
  assert.match(h, /0 de 50/);
  assert.match(h, /Notas de teste não contam/);
  assert.match(h, /Cadastrar CSC/);
});

/** AvisoUsoNotas de um dono liberado com o uso já lido. */
function avisoUso(uso: object, el = <AvisoUsoNotas />, admin = false) {
  const qc = novoCliente();
  qc.setQueryData(["is-admin-mecapp"], admin);
  qc.setQueryData(["fiscal-meu-acesso"], true);
  qc.setQueryData(["fiscal-meu-uso"], uso);
  return html(el, qc);
}

test("sem limite: tela Fiscal e caixa da OS mostram só 'Notas deste mês: N', em pt-BR e es", async () => {
  for (const admin of [false, true]) {
    const h = avisoUso({ usadas: 73, limite: null, semLimite: true }, undefined, admin);
    assert.match(h, /Notas deste mês: 73</);
    assert.doesNotMatch(h, /73 de|role="alert"|aviso-uso-notas|progress/);
  }
  i18n.addResourceBundle("es", "configuracoes", configuracoesEs);
  await i18n.changeLanguage("es");
  try {
    assert.match(avisoUso({ usadas: 73, limite: null, semLimite: true }), /Notas de este mes: 73</);
  } finally {
    await i18n.changeLanguage("pt-BR");
  }
});

test("com limite: igual a antes (nada abaixo de 80%, amarelo, vermelho)", () => {
  assert.equal(avisoUso({ usadas: 39, limite: 50, semLimite: false }), "");
  assert.match(avisoUso({ usadas: 40, limite: 50, semLimite: false }), /aviso-uso-notas-atencao[\s\S]*40 de 50 notas/);
  assert.match(avisoUso({ usadas: 50, limite: 50, semLimite: false }), /aviso-uso-notas-limite[\s\S]*50 de 50 notas/);
});

test("sem limite no assistente: só o número, uma vez, sem 'de X'", () => {
  const uso = { usadas: 73, limite: null, semLimite: true };
  const h = avisoUso(uso, <PassoConclusao ativacao={situacao(true, "nenhuma", { uso })} />);
  assert.match(h, /data-testid="ativacao-uso">73</);
  assert.doesNotMatch(h, /73 de|uso-notas-sem-limite|aviso-uso-notas/);
});

test("leitura do uso: pede a RPC v2; limite null só com sem_limite; com limite devolve o número", async () => {
  for (const [linha, esperado] of [
    [{ usadas: 3, limite: null, sem_limite: true }, { usadas: 3, limite: null, semLimite: true }],
    [{ usadas: 3, limite: 50, sem_limite: false }, { usadas: 3, limite: 50, semLimite: false }],
  ]) {
    const qc = novoCliente();
    respostas["rpc:fiscal_meu_uso_v2"] = () => ({ data: [linha], error: null });
    usarHook(qc, () => useUsoNotasFiscais(true));
    const consulta = qc.getQueryCache().find({ queryKey: ["fiscal-meu-uso"] })!;
    assert.deepEqual(await consulta.fetch(), esperado);
  }
  assert.ok(chamadas.every((c) => c.nome === "fiscal_meu_uso_v2"));
});

test("loja em produção: só leitura, sem nenhum botão e sem texto de teste", () => {
  const h = html(<PassoConclusao ativacao={situacao(true)} />);
  assert.match(h, /Sua loja está em produção/);
  assert.doesNotMatch(h, /<button/);
  assert.doesNotMatch(h, /ambiente de teste|Notas de teste/);
});

// ── D3: nota REAL na loja do dono ──
const completa = {
  config: {
    regime_tributario: "simples_nacional", spedy_company_id: "e1", certificado_status: "valido", certificado_validade: "2027-11-20",
    nfse_codigo_tributacao_nacional: "140201", nfse_aliquota_simples: 6, nfse_atividade_simples: "servicesAnnexIII", nfse_revisado_contador: true,
  },
};
const conclusao = (etapa: string, producao = false) => html(<PassoConclusao ativacao={situacao(producao, etapa)} onProducao={() => {}} />);

test("nota real: o cartão só aparece para dono liberado; incerta não tem botão; ativa troca o certificado", () => {
  assert.doesNotMatch(conclusao("nenhuma"), /cartao-producao/);
  assert.match(conclusao("ativar"), /Ativar nota real<\/button>/);
  const incerta = conclusao("suporte");
  assert.match(incerta, /Não tente de novo/);
  assert.doesNotMatch(/data-testid="cartao-producao"[\s\S]*?(?=data-testid|$)/.exec(incerta)![0], /<button/);
  const ativa = conclusao("ativa", true);
  assert.match(ativa, /Trocar certificado<\/button>/);
  assert.match(ativa, /emite nota REAL/);
  assert.doesNotMatch(ativa, /ambiente de teste/);
});

test("nota real: termos, dados que faltam e os avisos vêm antes; envio travado até responder", () => {
  const passo = (etapa: string, extra: object = {}) => html(<PassoProducao ativacao={situacao(false, etapa, extra)} onVoltar={() => {}} />);
  const semTermos = passo("ativar", { ...completa, estado: { ...situacao(false).estado, termosAceitos: false } });
  assert.match(semTermos, /data-etapa="termos"/);
  assert.doesNotMatch(semTermos, /type="file"/);
  assert.match(passo("ativar"), /data-etapa="dados"/);
  const h = passo("ativar", completa);
  assert.match(h, /data-etapa="ativar"/);
  for (const k of ["avisoValor", "avisoOsTeste", "avisoSemTeste", "pergunta", "contador", "entendi", "certificadoDeNovo"] as const) {
    assert.ok(h.includes(configuracoesPtBR.ativacaoFiscal.producao[k]), k);
  }
  assert.match(/<button[^>]*type="submit"[^>]*>/.exec(h)![0], /disabled/);
  assert.match(passo("suporte", completa), /precisa ser conferida pelo suporte/);
  assert.doesNotMatch(passo("suporte", completa), /type="file"/);
  const renovar = passo("ativa", completa);
  assert.match(renovar, /data-etapa="renovar"/);
  assert.doesNotMatch(renovar, /Último número emitido|já emitiu/);
  assert.doesNotMatch(/<button[^>]*type="submit"[^>]*>/.exec(renovar)![0], /disabled=/);
});

for (const [caso, admin] of [["dono", false], ["admin", true]] as const) {
  test(`nota real: envio do ${caso}: só os campos certos, sem CNPJ nem id de empresa; nada fica no cache`, async () => {
    const qc = novoCliente();
    qc.setQueryData(["is-admin-mecapp"], admin);
    respostas["function:fiscal-producao-ativar"] = () => ({ data: null, error: erroHttp(409, { error: "Recusado.", faltando: ["x"] }) });
    const { enviar, dono } = usarHook(qc, () => useProducaoLoja(true));
    assert.equal(dono, !admin);
    const arquivo = new File(["conteudo-falso"], "loja.pfx");
    await assert.rejects(enviar({ arquivo, senha: SENHA, numeracao: { serie: "1", proximoNumero: 43 } }), /Recusado/);
    await assert.rejects(enviar({ arquivo, senha: SENHA }), /Recusado/);
    const corpos = chamadas.filter((c) => c.nome === "fiscal-producao-ativar").map((c) => c.corpo as FormData);
    assert.deepEqual([...corpos[0].keys()], ["certificado", "senha", "serie", "proximo_numero", "confirmar_nota_real"]);
    assert.equal(corpos[0].get("proximo_numero"), "43");
    assert.deepEqual([...corpos[1].keys()], ["certificado", "senha"], "renovação não manda número");
    await espera();
    assert.equal(qc.getMutationCache().getAll().length, 0);
    assert.ok(!cacheInteiro(qc).includes(SENHA));
    assert.equal(chamadas.filter((c) => c.nome === "fiscal_minha_producao").length, 0, "render estático não consulta");
  });
}

test("textos novos existem em pt-BR e es, com as mesmas chaves e variáveis", () => {
  const achatar = (o: object, p = ""): [string, string][] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? achatar(v, `${p}${k}.`) : [[p + k, (String(v).match(/{{\w+}}/g) ?? []).sort().join()]] as [string, string][]));
  for (const s of ["ativacaoFiscal", "formCertificado", "conexaoEmissor"] as const) {
    assert.deepEqual(achatar(configuracoesEs[s]).sort(), achatar(configuracoesPtBR[s]).sort(), s);
  }
  assert.ok("soSimples" in configuracoesEs.nfse);
});

test("cartão da tela Fiscal: rótulo conforme a situação e link para o assistente", () => {
  const cfg = { spedy_company_id: null, certificado_status: null, certificado_validade: null };
  const comeco = html(<CartaoAtivacaoFiscal config={null} />);
  assert.match(comeco, /Começar/);
  assert.match(comeco, /href="\/configuracoes\?aba=fiscal&amp;secao=ativacao"/);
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
    "src/hooks/useProducaoLoja.ts",
    "src/lib/fiscal/producaoLoja.ts",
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
