// deno test supabase/functions/fiscal-nfse-emitir/
// Emissão da NFS-e da OS com token, banco, emissor e Storage simulados (sem rede).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { ADMIN, CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, type Linha, LOJISTA, postJson } from "../_shared/testes/fiscalFake.ts";
import {
  CLIENTE_ID,
  clienteCpf,
  FILIAL_ID,
  MATRIZ_ID,
  MATRIZ_OUTRO_USUARIO,
  montarDepsNfse,
  notaEmissor,
  OS_ID,
  OS_OUTRA_LOJA,
  osBase,
  OUTRO_USUARIO,
  provedorNfseFake,
  tabelasNfse,
} from "../_shared/testes/nfseFake.ts";
import { MSG as MSG_ACESSO } from "../_shared/fiscal/acesso.ts";
import { MSG_NFSE_FLUXO as MSG } from "../_shared/fiscal/nfseAcesso.ts";
import { MOTIVO_DOCUMENTO_TOMADOR, osEhDaMatriz } from "../_shared/fiscal/nfseRegras.ts";
import { ErroNfse, MSG_NFSE } from "../_shared/fiscal/spedyNfse.ts";
import { MSG_REFORMA } from "../_shared/fiscal/reformaTributaria.ts";
import { criarHandler } from "./emitirNfse.ts";
import { integrationIdNfse } from "../_shared/fiscal/nfse.ts";

type Roteiro = Parameters<typeof provedorNfseFake>[0];

async function montar(
  over: Parameters<typeof tabelasNfse>[0] = {},
  roteiro: Roteiro = {},
  extra: Parameters<typeof montarDepsNfse>[2] = {},
) {
  const tabelas = await tabelasNfse(over);
  const p = provedorNfseFake(roteiro);
  const { deps, logs } = montarDepsNfse(tabelas, p.provedor, extra);
  return { handler: criarHandler(deps), tabelas, p, logs };
}

const emitir = (h: (r: Request) => Promise<Response>, token = "token-admin", os = OS_ID) =>
  h(postJson(token, { ordem_servico_id: os }));

const corpoEnviado = (p: ReturnType<typeof provedorNfseFake>) =>
  p.chamadas.find((c) => c.metodo === "emitir")!.args[1] as Record<string, unknown>;

const semDadosPessoais = (t: Record<string, Linha[]>, logs: string[]) => {
  const tudo = JSON.stringify([t.notas_fiscais, t.notas_fiscais_eventos]) + logs.join("\n");
  for (const proibido of ["Cliente Teste", "12345678909", "123.456.789-09", "11222333000181", CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA]) {
    assert(!tudo.includes(proibido), `vazou: ${proibido}`);
  }
};

Deno.test("caminho feliz: só a mão de obra vai na nota; linha gravada antes do envio; sem dados pessoais", async () => {
  const { handler, tabelas, p, logs } = await montar({}, {
    emitir: () => {
      // Linha "processando" já existe quando o emissor é chamado.
      assertEquals(tabelas.notas_fiscais.length, 1);
      assertEquals(tabelas.notas_fiscais[0].status, "processando");
      return notaEmissor();
    },
  });
  const r = await emitir(handler);
  assertEquals(r.status, 200);
  const corpo = corpoEnviado(p);
  // 120 (mão de obra da troca com peça repassada) + 50; peça repassada (300) e película (40) fora.
  assertEquals((corpo.total as Linha).invoiceAmount, 170);
  assertEquals(corpo.integrationId, OS_ID);
  assertEquals(corpo.nationalTaxationCode, "010701");
  assertEquals(corpo.taxationType, "taxationInMunicipality");
  assertEquals(corpo.approximateTaxes, { simplesNacionalRate: 6 });
  assertEquals("issRate" in (corpo.total as Linha), false);
  assertEquals(corpo.receiver, { name: "Cliente Teste", federalTaxNumber: "12345678909" });
  assert(String(corpo.description).startsWith("OS 1234 - Troca de tela; Limpeza"));
  // Série e número ficam com a empresa no emissor.
  for (const k of ["rpsNumber", "rpsSeries", "number", "environmentType"]) assertEquals(k in corpo, false);

  const nota = tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.spedy_id, nota.tentativa, nota.referencia], ["processando", "nf-spedy-1", 1, `nfse-os-${OS_ID}-1`]);
  assertEquals((nota.payload_enviado as Linha).receiver, { tipoDocumento: "cpf" });
  // Settings com a chave TITULAR (a da empresa leva 403 em /companies); a nota, com a da empresa.
  assertEquals(p.chamadas[0].args, ["emp-falsa-1", CHAVE_TITULAR_FALSA]);
  assertEquals(p.chamadas.find((c) => c.metodo === "emitir")!.args[0], CHAVE_EMPRESA_FALSA);
  assert(tabelas.notas_fiscais_eventos.some((e) => e.tipo === "nfse.aceita"));
  semDadosPessoais(tabelas, logs);
});

Deno.test("sem o secret da chave titular: 500 antes de ler settings; nada enviado nem gravado", async () => {
  const { handler, p, tabelas } = await montar({}, {}, { chaveTitular: () => "" });
  const r = await emitir(handler);
  assertEquals([r.status, (await r.json()).error], [500, MSG_ACESSO.titularNaoConfigurada]);
  assertEquals([p.quantas("lerConfigNfse"), p.quantas("emitir")], [0, 0]);
  assertEquals(tabelas.notas_fiscais.length, 0);
});

Deno.test("nunca envia ambiente nem 'simulation'; empresa em simulation ou production é bloqueada sem emitir", async () => {
  for (const ambiente of ["simulation", "production", null]) {
    const { handler, p, tabelas } = await montar({}, { config: { ambiente, metodoEmissao: "annfs", serie: "1", proximoNumero: 1 } });
    const r = await emitir(handler);
    assertEquals(r.status, 409);
    assertEquals((await r.json()).error, MSG.ambienteEmpresa);
    assertEquals(p.quantas("emitir"), 0);
    assertEquals(tabelas.notas_fiscais.length, 0);
    assert(tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo === "ambiente_empresa"));
  }
  const { handler, p } = await montar();
  await emitir(handler);
  assert(!JSON.stringify(corpoEnviado(p)).includes("simulation"));
});

Deno.test("nota devolvida fora de development: 'ambiente inesperado', não é sucesso", async () => {
  const { handler, tabelas } = await montar({}, { emitir: notaEmissor({ ambiente: "simulation", status: "authorized" }) });
  const r = await emitir(handler);
  assertEquals(r.status, 502);
  assertEquals((await r.json()).error, MSG.ambienteInesperado);
  assertEquals([tabelas.notas_fiscais[0].status, tabelas.notas_fiscais[0].ambiente_emissor], ["erro", "simulation"]);
});

Deno.test("rejeitada na resposta: motivo traduzido na nota, texto bruto só no evento", async () => {
  const bruto = "E0312 - Codigo de tributacao nacional inexistente para o municipio";
  const { handler, tabelas } = await montar({}, { emitir: notaEmissor({ status: "rejected", codigoProcessamento: "E0312", mensagemProcessamento: bruto }) });
  assertEquals((await emitir(handler)).status, 200);
  const nota = tabelas.notas_fiscais[0];
  assertEquals(nota.status, "rejeitada");
  assert(String(nota.motivo_erro).includes("código de tributação nacional"));
  assert(!JSON.stringify(nota).includes("E0312"));
  assert(tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo_bruto === bruto));
});

Deno.test("idempotência: clicar duas vezes devolve a mesma nota e envia uma vez só", async () => {
  const { handler, tabelas, p } = await montar();
  assertEquals((await emitir(handler)).status, 200);
  const r2 = await emitir(handler);
  assertEquals(r2.status, 200);
  const corpo = await r2.json();
  assertEquals(corpo.existente, true);
  assertEquals(corpo.nota.id, tabelas.notas_fiscais[0].id);
  assertEquals(p.quantas("emitir"), 1);
  assertEquals(tabelas.notas_fiscais.length, 1);
  assertEquals("payload_enviado" in corpo.nota, false);
});

Deno.test("corrida: dois cliques simultâneos -> uma linha ativa e um envio só (índice único)", async () => {
  const { handler, tabelas, p } = await montar();
  const [r1, r2] = await Promise.all([emitir(handler), emitir(handler)]);
  assertEquals([r1.status, r2.status], [200, 200]);
  const [c1, c2] = [await r1.json(), await r2.json()];
  assertEquals(c1.nota.id, c2.nota.id);
  assertEquals(p.quantas("emitir"), 1);
  assertEquals(tabelas.notas_fiscais.length, 1);
});

Deno.test("OS sem mão de obra e OS só com peças: 422 sem chamar o emissor", async () => {
  const soPecas = osBase({ avarias: { servicos_realizados: [], produtos_utilizados: [{ nome: "Tela", quantidade: 1, preco_total: 300 }] } });
  const servicoZero = osBase({ avarias: { servicos_realizados: [{ nome: "Avaliação", preco: 0 }] } });
  for (const os of [soPecas, servicoZero, osBase({ avarias: null })]) {
    const { handler, p, tabelas } = await montar({ os: [os] });
    const r = await emitir(handler);
    assertEquals(r.status, 422);
    assertEquals((await r.json()).error, MSG.semMaoDeObra);
    assertEquals(p.chamadas.length, 0);
    assertEquals(tabelas.notas_fiscais.length, 0);
  }
});

Deno.test("peça embutida no preço (regra antiga) e OS com desconto: bloqueadas", async () => {
  const embutida = osBase({ avarias: { servicos_realizados: [{ nome: "Troca de tela", preco: 400, peca_id: "p1", peca_valor: 250 }] } });
  const comDesconto = osBase({ avarias: { ...(osBase().avarias as Linha), dados_pagamento: { desconto: 10 } } });
  for (const [os, msg] of [[embutida, MSG.pecaEmbutida], [comDesconto, MSG.desconto]] as const) {
    const { handler, p } = await montar({ os: [os] });
    const r = await emitir(handler);
    assertEquals(r.status, 422);
    assertEquals((await r.json()).error, msg);
    assertEquals(p.quantas("emitir"), 0);
  }
});

Deno.test("ISS retido: tomador CNPJ do mesmo município ou município desconhecido bloqueia; CPF e outra cidade seguem", async () => {
  const cnpj = (extra: Linha) => clienteCpf({ cpf: null, cnpj: "11.222.333/0001-81", ...extra });
  const casos: [Linha[], Linha[] | undefined, number][] = [
    [[cnpj({})], undefined, 422], // mesma cidade (Araras/SP)
    [[cnpj({ cidade: " araras ", estado: "sp" })], undefined, 422], // mesma, escrita diferente
    [[cnpj({ cidade: null })], undefined, 422], // cidade do cliente desconhecida
    [[cnpj({ cidade: "Limeira" })], [{ id: "l", user_id: "x", empresa_id: null, cidade: null, estado: null }], 422], // loja desconhecida
    [[cnpj({ cidade: "Limeira" })], undefined, 200], // outra cidade
    [[clienteCpf()], undefined, 200], // CPF na mesma cidade
  ];
  for (const [clientes, loja, esperado] of casos) {
    const { handler, p, tabelas, logs } = await montar({ clientes, loja: loja?.map((l) => ({ ...l, user_id: "11111111-1111-1111-1111-111111111111" })) });
    const r = await emitir(handler);
    assertEquals(r.status, esperado, JSON.stringify(clientes[0]));
    if (esperado === 422) {
      assertEquals((await r.json()).error, MSG.issRetido);
      assertEquals(p.quantas("emitir"), 0);
      assert(tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo === "iss_retido"));
    }
    semDadosPessoais(tabelas, logs);
  }
});

Deno.test("tomador sem CPF/CNPJ: receiver omitido; recusa por tomador vira a mensagem pedida", async () => {
  const semDoc = [clienteCpf({ cpf: null, cnpj: null })];
  const ok = await montar({ clientes: semDoc });
  assertEquals((await emitir(ok.handler)).status, 200);
  assertEquals("receiver" in corpoEnviado(ok.p), false);
  assertEquals((ok.tabelas.notas_fiscais[0].payload_enviado as Linha).receiver, null);

  const recusa = await montar({ clientes: semDoc }, { emitir: notaEmissor({ status: "rejected", mensagemProcessamento: "Tomador nao informado" }) });
  await emitir(recusa.handler);
  assertEquals(recusa.tabelas.notas_fiscais[0].motivo_erro, MOTIVO_DOCUMENTO_TOMADOR);

  const erro400 = await montar({ clientes: semDoc }, { emitir: new ErroNfse("validacao", MSG_NFSE.validacao, false, 400, "O CPF/CNPJ do tomador e obrigatorio") });
  const r = await emitir(erro400.handler);
  assertEquals(r.status, 502);
  assertEquals((await r.json()).error, MOTIVO_DOCUMENTO_TOMADOR);
  assertEquals(erro400.tabelas.notas_fiscais[0].status, "erro");
});

Deno.test("método de emissão diferente de annfs: login de prefeitura bloqueia com a mensagem pedida", async () => {
  const { handler, p, tabelas } = await montar({}, {
    config: { ambiente: "development", metodoEmissao: "normal", serie: "1", proximoNumero: 1 },
    municipio: { codigoIbge: "3503307", nome: "Araras", uf: "SP", provedores: [{ codigo: "sigissWeb", nome: "Sigiss Web", regimes: ["simplesNacional"], metodoEmissao: "normal", autenticacao: "userName" }] },
  });
  const r = await emitir(handler);
  assertEquals(r.status, 409);
  assertEquals((await r.json()).error, MSG.portal);
  assertEquals(p.quantas("emitir"), 0);
  assert(tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo === "login_prefeitura"));

  // Sem login de prefeitura (ou consulta do município falhando): mensagem geral, também bloqueia.
  const outro = await montar({}, { config: { ambiente: "development", metodoEmissao: "normal", serie: null, proximoNumero: null }, municipio: new Error("fora") });
  const r2 = await emitir(outro.handler);
  assertEquals([r2.status, (await r2.json()).error], [409, MSG.soNacional]);
});

Deno.test("código salvo antes da regra de 6 dígitos (com pontos) sai só com dígitos na nota", async () => {
  const { handler, p } = await montar({ config: { nfse_codigo_tributacao_nacional: "01.07.01", nfse_codigo_servico_municipal: "0.01" } });
  assertEquals((await emitir(handler)).status, 200);
  const corpo = corpoEnviado(p);
  assertEquals([corpo.nationalTaxationCode, corpo.cityServiceCode], ["010701", "001"]);
});

Deno.test("OS sem número e serviço sem nome: a nota sai com a descrição padrão", async () => {
  const os = osBase({ numero_os: null, avarias: { servicos_realizados: [{ id: "s1", nome: "  ", preco: 80, custo: 0 }] } });
  const { handler, p, tabelas, logs } = await montar({ os: [os] });
  assertEquals((await emitir(handler)).status, 200);
  assertEquals(corpoEnviado(p).description, "Serviço de conserto e manutenção de aparelho");
  assertEquals(tabelas.notas_fiscais.length, 1);
  semDadosPessoais(tabelas, logs);
});

Deno.test("descrição vazia mesmo com a reserva: 422 em português, sem linha e sem chamar o emissor", async () => {
  const os = osBase({ numero_os: "", avarias: { servicos_realizados: [{ id: "s1", nome: "", preco: 80, custo: 0 }] } });
  const { handler, p, tabelas } = await montar({ os: [os] }, {}, { descricaoPadrao: "   " });
  const r = await emitir(handler);
  assertEquals([r.status, (await r.json()).error], [422, "A descrição do serviço não pode ficar vazia."]);
  assertEquals(tabelas.notas_fiscais.length, 0);
  assertEquals(p.chamadas.length, 0);
});

Deno.test("pré-requisito faltando: 400 com a lista, sem chamar o emissor", async () => {
  const casos: Linha[] = [
    { nfse_codigo_tributacao_nacional: null },
    { nfse_codigo_tributacao_nacional: "14.01" },
    { nfse_aliquota_simples: null },
    { nfse_revisado_contador: false },
    { certificado_status: "vencido" },
    { certificado_validade: "2026-12-01" },
    { spedy_company_id: null },
  ];
  for (const config of casos) {
    const { handler, p } = await montar({ config });
    const r = await emitir(handler);
    assertEquals(r.status, 400, JSON.stringify(config));
    const corpo = await r.json();
    assertEquals(corpo.error, MSG.faltaDados);
    assertEquals(corpo.faltando.length, 1);
    assertEquals(p.chamadas.length, 0);
  }
  // MEI não exige alíquota do Simples (e não a envia).
  const mei = await montar({ config: { regime_tributario: "mei", nfse_aliquota_simples: null } });
  assertEquals((await emitir(mei.handler)).status, 200);
  assertEquals("approximateTaxes" in corpoEnviado(mei.p), false);
});

Deno.test("não admin, sem token e corpo inválido: recusados sem nada gravado", async () => {
  const { handler, p, tabelas } = await montar();
  assertEquals((await handler(postJson(undefined, { ordem_servico_id: OS_ID }))).status, 401);
  assertEquals((await emitir(handler, "token-lojista")).status, 403);
  assertEquals((await handler(postJson("token-admin", { ordem_servico_id: "1; drop" }))).status, 400);
  assertEquals((await handler(postJson("token-admin", {}))).status, 400);
  assertEquals(p.chamadas.length, 0);
  assertEquals(tabelas.notas_fiscais.length, 0);
  assert(LOJISTA);
});

Deno.test("ambiente de produção no MecApp sem liberação: bloqueado antes de tudo", async () => {
  // Produção controlada: sem o acesso de produção (secrets/lista) = 409 producao_nao_liberada.
  const { handler, p } = await montar({ config: { ambiente: "producao" } });
  const r = await emitir(handler);
  assertEquals(r.status, 409);
  assertEquals((await r.json()).motivo, "producao_nao_liberada");
  assertEquals(p.chamadas.length, 0);
});

Deno.test("isolamento: OS de outra loja e OS de filial não emitem", async () => {
  const daOutra = osBase({ id: OS_OUTRA_LOJA, user_id: OUTRO_USUARIO });
  const { handler, p } = await montar({ os: [osBase(), daOutra] });
  const r = await emitir(handler, "token-admin", OS_OUTRA_LOJA);
  assertEquals(r.status, 404);
  assertEquals((await r.json()).error, MSG.osNaoEncontrada);
  assertEquals(p.chamadas.length, 0);

  const filial = await montar({ os: [osBase({ empresa_id: "emp-filial" })] });
  assertEquals((await emitir(filial.handler)).status, 409);
  assertEquals(filial.p.chamadas.length, 0);

  // Cliente de outro usuário (cliente_id apontando para fora) não vira tomador.
  const clienteAlheio = await montar({ clientes: [clienteCpf({ user_id: OUTRO_USUARIO })] });
  assertEquals((await emitir(clienteAlheio.handler)).status, 200);
  assertEquals("receiver" in corpoEnviado(clienteAlheio.p), false);
  assert(CLIENTE_ID);
});

// --- Matriz x filial: OS do dono com matriz é gravada com empresa_id = id da matriz (resolverLojaGravacao).

const recusadaComoFilial = async (r: Response, p: ReturnType<typeof provedorNfseFake>, tabelas: Record<string, Linha[]>) => {
  assertEquals(r.status, 409);
  assertEquals((await r.json()).error, MSG.filial);
  assertEquals(p.chamadas.length, 0);
  assertEquals(tabelas.notas_fiscais.length, 0);
};

Deno.test("matriz (a): OS com empresa_id null emite (mesmo sem empresa cadastrada)", async () => {
  const { handler, tabelas } = await montar({ os: [osBase({ empresa_id: null })], empresas: [] });
  assertEquals((await emitir(handler)).status, 200);
  assertEquals(tabelas.notas_fiscais.length, 1);
});

Deno.test("matriz (b): OS com empresa_id = id da matriz do dono emite; nota segue com empresa_id null", async () => {
  const { handler, tabelas, p } = await montar({ os: [osBase({ empresa_id: MATRIZ_ID })] });
  assertEquals((await emitir(handler)).status, 200);
  assert(p.chamadas.some((c) => c.metodo === "emitir"));
  assertEquals(tabelas.notas_fiscais.length, 1);
  assertEquals(tabelas.notas_fiscais[0].empresa_id, null);
});

Deno.test("matriz (c): OS com empresa_id de filial do dono -> 409", async () => {
  const { handler, tabelas, p } = await montar({ os: [osBase({ empresa_id: FILIAL_ID })] });
  await recusadaComoFilial(await emitir(handler), p, tabelas);
});

Deno.test("matriz (c'): OS com empresa_id = matriz de OUTRO usuário -> 409", async () => {
  const { handler, tabelas, p } = await montar({ os: [osBase({ empresa_id: MATRIZ_OUTRO_USUARIO })] });
  await recusadaComoFilial(await emitir(handler), p, tabelas);
});

Deno.test("matriz (d): empresa_id preenchido e matriz não identificável -> 409 (falha fechada)", async () => {
  const casos: Linha[][] = [
    [], // dono sem matriz
    [{ id: MATRIZ_ID, proprietario_id: ADMIN, tipo: "matriz", ativa: false }], // matriz inativa
    [ // duas matrizes ativas: ambíguo
      { id: MATRIZ_ID, proprietario_id: ADMIN, tipo: "matriz", ativa: true },
      { id: FILIAL_ID, proprietario_id: ADMIN, tipo: "matriz", ativa: true },
    ],
  ];
  for (const empresas of casos) {
    const { handler, tabelas, p } = await montar({ os: [osBase({ empresa_id: MATRIZ_ID })], empresas });
    await recusadaComoFilial(await emitir(handler), p, tabelas);
  }

  // Erro de leitura da tabela empresas também bloqueia (não vira 500 nem libera).
  const tabelas = await tabelasNfse({ os: [osBase({ empresa_id: MATRIZ_ID })] });
  const p = provedorNfseFake({});
  const { deps } = montarDepsNfse(tabelas, p.provedor);
  const db = deps.db;
  const erro = { data: null, error: { message: "falha de leitura" } };
  // deno-lint-ignore no-explicit-any
  const falha: any = { select: () => falha, eq: () => falha, limit: () => falha, then: (ok: (v: unknown) => unknown) => Promise.resolve(erro).then(ok) };
  const handler = criarHandler({ ...deps, db: { from: (t: string) => (t === "empresas" ? falha : db.from(t)) } as typeof db });
  await recusadaComoFilial(await emitir(handler), p, tabelas);
});

Deno.test("matriz (e): OS de outro usuário com empresa_id da matriz dele continua recusada (404)", async () => {
  const daOutra = osBase({ id: OS_OUTRA_LOJA, user_id: OUTRO_USUARIO, empresa_id: MATRIZ_OUTRO_USUARIO });
  const { handler, p, tabelas } = await montar({ os: [osBase(), daOutra] });
  const r = await emitir(handler, "token-admin", OS_OUTRA_LOJA);
  assertEquals(r.status, 404);
  assertEquals((await r.json()).error, MSG.osNaoEncontrada);
  assertEquals(p.chamadas.length, 0);
  assertEquals(tabelas.notas_fiscais.length, 0);
});

Deno.test("osEhDaMatriz: regra pura", () => {
  assertEquals(osEhDaMatriz(null, null), true);
  assertEquals(osEhDaMatriz(undefined, MATRIZ_ID), true);
  assertEquals(osEhDaMatriz(MATRIZ_ID, MATRIZ_ID), true);
  assertEquals(osEhDaMatriz(FILIAL_ID, MATRIZ_ID), false);
  assertEquals(osEhDaMatriz(MATRIZ_ID, null), false);
  assertEquals(osEhDaMatriz("", MATRIZ_ID), false);
});

Deno.test("timeout do emissor: registro mantido em conferência; novo clique não reenvia", async () => {
  const { handler, tabelas, p } = await montar({}, { emitir: new ErroNfse("tempo_esgotado", MSG_NFSE.tempo_esgotado, true) });
  const r = await emitir(handler);
  assertEquals(r.status, 202);
  assertEquals((await r.json()).aviso, MSG.incerto);
  const nota = tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.incerto, nota.spedy_id ?? null], ["processando", true, null]);
  // Segundo clique: devolve a mesma, sem reenviar.
  const r2 = await emitir(handler);
  assertEquals((await r2.json()).existente, true);
  assertEquals(p.quantas("emitir"), 1);
  assertEquals(tabelas.notas_fiscais.length, 1);
  assert(tabelas.notas_fiscais_eventos.some((e) => e.tipo === "nfse.incerto"));
});

Deno.test("Tentar de novo: rejeitada -> nova linha, mesmo integrationId", async () => {
  const anterior: Linha = {
    id: "nota-ant", user_id: "11111111-1111-1111-1111-111111111111", tipo: "nfse", origem: "os", origem_id: OS_ID,
    status: "rejeitada", tentativa: 1, spedy_id: "nf-spedy-1", referencia: `nfse-os-${OS_ID}-1`,
  };
  const { handler, tabelas, p } = await montar({ notas: [anterior] }, { consultar: notaEmissor({ status: "rejected" }) });
  assertEquals((await emitir(handler)).status, 200);
  assertEquals(tabelas.notas_fiscais.length, 2);
  const nova = tabelas.notas_fiscais[1];
  assertEquals([nova.tentativa, nova.referencia], [2, `nfse-os-${OS_ID}-2`]);
  assertEquals(corpoEnviado(p).integrationId, OS_ID);
});

Deno.test("Tentar de novo nunca reenvia nota já autorizada no emissor: reativa a anterior", async () => {
  const anterior = (): Linha => ({
    id: "nota-ant", user_id: "11111111-1111-1111-1111-111111111111", tipo: "nfse", origem: "os", origem_id: OS_ID,
    status: "rejeitada", tentativa: 1, spedy_id: "nf-spedy-1",
  });
  const { handler, tabelas, p } = await montar({ notas: [anterior()] }, { consultar: notaEmissor({ status: "authorized" }) });
  const r = await emitir(handler);
  assertEquals(r.status, 200);
  assertEquals((await r.json()).existente, true);
  assertEquals(p.quantas("emitir"), 0);
  assertEquals(tabelas.notas_fiscais.length, 1);
  assertEquals(tabelas.notas_fiscais[0].status, "processando");

  // Cancelada no emissor (banco ainda 'rejeitada'): grava 'cancelada' e emite NOVA tentativa com integrationId novo.
  const canc = await montar({ notas: [anterior()] }, { consultar: notaEmissor({ status: "canceled" }) });
  const rc = await emitir(canc.handler);
  assertEquals(rc.status, 200);
  assertEquals(canc.p.quantas("emitir"), 1);
  assertEquals(canc.tabelas.notas_fiscais[0].status, "cancelada");
  assertEquals(corpoEnviado(canc.p).integrationId, await integrationIdNfse(OS_ID, 2));

  // Não deu para conferir a anterior: não arrisca reenviar.
  const falha = await montar({ notas: [anterior()] }, { consultar: new ErroNfse("rede", MSG_NFSE.rede, true) });
  const rf = await emitir(falha.handler);
  assertEquals([rf.status, (await rf.json()).error], [502, MSG.conferirAntes]);
  assertEquals(falha.p.quantas("emitir"), 0);
});

Deno.test("erro de validação no envio (400): nota em erro com motivo em português, sem texto bruto", async () => {
  const detalhe = "nationalTaxationCode invalido";
  const { handler, tabelas } = await montar({}, { emitir: new ErroNfse("validacao", MSG_NFSE.validacao, false, 400, detalhe) });
  const r = await emitir(handler);
  assertEquals(r.status, 502);
  const nota = tabelas.notas_fiscais[0];
  assertEquals(nota.status, "erro");
  assert(!String(nota.motivo_erro).includes("invalido"));
  assert(tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo_bruto === detalhe));
});

// ---------------------------------------------------------------------------
// Reforma tributária: atividade do Simples (25/12/2026) e tomador (01/01/2027).
// A data vem SEMPRE de deps.hoje (injetada); nunca do relógio real.
// ---------------------------------------------------------------------------

const dia = (d: string) => ({ hoje: () => d });

Deno.test("atividade do Simples: ME/EPP com atividade configurada envia simplesNacionalActivity na raiz (antes e depois do corte)", async () => {
  for (const d of ["2026-12-16", "2026-12-25", "2027-02-01"]) {
    const { handler, p, tabelas } = await montar({ config: { nfse_atividade_simples: "servicesAnnexIII" } }, {}, dia(d));
    assertEquals((await emitir(handler)).status, 200, d);
    const corpo = corpoEnviado(p);
    assertEquals(corpo.simplesNacionalActivity, "servicesAnnexIII", d);
    assertEquals("simplesNacionalActivity" in (corpo.total as Linha), false);
    // payload_enviado guarda a atividade (não é dado pessoal).
    assertEquals((tabelas.notas_fiscais[0].payload_enviado as Linha).simplesNacionalActivity, "servicesAnnexIII");
  }
});

Deno.test("atividade do Simples: ME/EPP sem atividade antes de 25/12/2026 emite como antes, sem o campo", async () => {
  for (const d of ["2026-12-16", "2026-12-24"]) {
    const { handler, p } = await montar({ config: { nfse_atividade_simples: null } }, {}, dia(d));
    assertEquals((await emitir(handler)).status, 200, d);
    assertEquals("simplesNacionalActivity" in corpoEnviado(p), false, d);
  }
});

Deno.test("atividade do Simples: ME/EPP sem atividade a partir de 25/12/2026 bloqueia ANTES do emissor, sem linha", async () => {
  for (const [d, atividade] of [["2026-12-25", null], ["2026-12-31", ""], ["2027-01-10", "valorInventado"]] as const) {
    const { handler, p, tabelas } = await montar({ config: { nfse_atividade_simples: atividade } }, {}, dia(d));
    const r = await emitir(handler);
    assertEquals(r.status, 422, d);
    const corpo = await r.json();
    assertEquals([corpo.error, corpo.motivo], [MSG_REFORMA.atividadeSimples, "atividade_simples"]);
    assertEquals(p.chamadas.length, 0, "nada chamado no emissor (nem settings)");
    assertEquals(tabelas.notas_fiscais.length, 0);
    assert(tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo === "atividade_simples"));
  }
});

Deno.test("atividade do Simples: MEI e lucro presumido nunca enviam atividade, mesmo configurada e depois do corte", async () => {
  for (const regime of ["mei", "lucro_presumido"]) {
    for (const atividade of [null, "servicesAnnexIII"]) {
      const { handler, p } = await montar({ config: { regime_tributario: regime, nfse_atividade_simples: atividade } }, {}, dia("2026-12-26"));
      assertEquals((await emitir(handler)).status, 200, `${regime} ${atividade}`);
      assertEquals("simplesNacionalActivity" in corpoEnviado(p), false, `${regime} ${atividade}`);
    }
  }
});

Deno.test("atividade do Simples: pré-requisitos continuam vindo antes (400 com a lista)", async () => {
  const { handler, p } = await montar({ config: { nfse_atividade_simples: null, nfse_revisado_contador: false } }, {}, dia("2026-12-26"));
  const r = await emitir(handler);
  assertEquals(r.status, 400);
  assertEquals((await r.json()).error, MSG.faltaDados);
  assertEquals(p.chamadas.length, 0);
});

Deno.test("atividade do Simples: em produção a liberação por usuário continua vindo antes", async () => {
  const { handler, p } = await montar({ config: { ambiente: "producao", nfse_atividade_simples: null } }, {}, dia("2026-12-26"));
  const r = await emitir(handler);
  assertEquals([r.status, (await r.json()).motivo], [409, "producao_nao_liberada"]);
  assertEquals(p.chamadas.length, 0);
});

Deno.test("tomador: antes de 01/01/2027 nada muda (sem documento emite sem receiver)", async () => {
  for (const d of ["2026-12-16", "2026-12-31"]) {
    const { handler, p } = await montar(
      { config: { nfse_atividade_simples: "servicesAnnexIII" }, clientes: [clienteCpf({ cpf: null, cnpj: null })] },
      {},
      dia(d),
    );
    assertEquals((await emitir(handler)).status, 200, d);
    assertEquals("receiver" in corpoEnviado(p), false, d);
  }
  // Sem cliente na OS também segue em 2026.
  const semCliente = await montar({ config: { nfse_atividade_simples: "servicesAnnexIII" }, os: [osBase({ cliente_id: null })] }, {}, dia("2026-12-31"));
  assertEquals((await emitir(semCliente.handler)).status, 200);
});

Deno.test("tomador: antes de 01/01/2027 documento inválido não vai ao emissor (nota sai sem tomador, como sem documento)", async () => {
  for (const [nome, cli, docs] of [
    ["CPF com dígito errado", { cpf: "123.456.789-00" }, ["123.456.789-00", "12345678900"]],
    ["CPF repetido", { cpf: "222.222.222-22" }, ["222.222.222-22", "22222222222"]],
    ["CNPJ com dígito errado", { cpf: null, cnpj: "11.222.333/0001-00" }, ["11.222.333/0001-00", "11222333000100"]],
  ] as [string, Linha, string[]][]) {
    const { handler, p, tabelas, logs } = await montar(
      { config: { nfse_atividade_simples: "servicesAnnexIII" }, clientes: [clienteCpf(cli)] },
      {},
      dia("2026-12-31"),
    );
    assertEquals((await emitir(handler)).status, 200, nome);
    assertEquals("receiver" in corpoEnviado(p), false, nome);
    assertEquals((tabelas.notas_fiscais[0].payload_enviado as Linha).receiver, null, nome);
    const tudo = JSON.stringify([tabelas.notas_fiscais, tabelas.notas_fiscais_eventos]) + logs.join("\n");
    for (const doc of docs) {
      assert(!tudo.includes(doc), `${nome}: vazou ${doc}`);
    }
    semDadosPessoais(tabelas, logs);
  }
});

Deno.test("tomador: 422 de 2027 traz a mensagem pedida, sem documento nem nome no corpo", async () => {
  const { handler, p, tabelas } = await montar(
    { config: { nfse_atividade_simples: "servicesAnnexIII" }, clientes: [clienteCpf({ cpf: "123.456.789-00" })] },
    {},
    dia("2027-01-01"),
  );
  const r = await emitir(handler);
  const texto = await r.text();
  assertEquals(r.status, 422);
  assertEquals(JSON.parse(texto).error,
    "A partir de 01/01/2027 a NFS-e exige CPF ou CNPJ do cliente. Cadastre o documento do cliente e tente de novo.");
  for (const proibido of ["123.456.789-00", "12345678900", "Cliente Teste"]) assert(!texto.includes(proibido), proibido);
  assertEquals([p.chamadas.length, tabelas.notas_fiscais.length], [0, 0]);
});

Deno.test("tomador: a partir de 01/01/2027 sem tomador válido bloqueia ANTES do emissor; evento sem dados pessoais", async () => {
  const casos: [string, Linha[], Linha?][] = [
    ["sem documento", [clienteCpf({ cpf: null, cnpj: null })]],
    ["CPF com dígito errado", [clienteCpf({ cpf: "123.456.789-00" })]],
    ["CPF repetido", [clienteCpf({ cpf: "111.111.111-11" })]],
    ["CNPJ com dígito errado", [clienteCpf({ cpf: null, cnpj: "11.222.333/0001-00" })]],
    ["sem nome", [clienteCpf({ nome: "  " })]],
    ["sem cliente", [clienteCpf()], osBase({ cliente_id: null })],
  ];
  for (const [nome, clientes, os] of casos) {
    const { handler, p, tabelas, logs } = await montar(
      { config: { nfse_atividade_simples: "servicesAnnexIII" }, clientes, os: os ? [os] : undefined },
      {},
      dia("2027-01-01"),
    );
    const r = await emitir(handler);
    assertEquals(r.status, 422, nome);
    const corpo = await r.json();
    assertEquals([corpo.error, corpo.motivo], [MSG_REFORMA.tomadorObrigatorio, "tomador_obrigatorio"], nome);
    assertEquals(p.chamadas.length, 0, nome);
    assertEquals(tabelas.notas_fiscais.length, 0, nome);
    const ev = tabelas.notas_fiscais_eventos.find((e) => (e.payload as Linha).motivo === "tomador_obrigatorio");
    assert(ev, nome);
    assertEquals(Object.keys(ev!.payload as Linha).sort(), ["motivo", "ordem_servico_id"]);
    semDadosPessoais(tabelas, logs);
  }
});

Deno.test("tomador: a partir de 01/01/2027 com CPF ou CNPJ válidos emite com receiver", async () => {
  const cpf = await montar({ config: { nfse_atividade_simples: "servicesAnnexIII" } }, {}, dia("2027-01-01"));
  assertEquals((await emitir(cpf.handler)).status, 200);
  assertEquals(corpoEnviado(cpf.p).receiver, { name: "Cliente Teste", federalTaxNumber: "12345678909" });

  // CNPJ válido de outra cidade (não cai no ISS retido).
  const cnpj = await montar(
    { config: { nfse_atividade_simples: "servicesAnnexIII" }, clientes: [clienteCpf({ cpf: null, cnpj: "11.222.333/0001-81", cidade: "Limeira" })] },
    {},
    dia("2027-01-15"),
  );
  assertEquals((await emitir(cnpj.handler)).status, 200);
  assertEquals((corpoEnviado(cnpj.p).receiver as Linha).federalTaxNumber, "11222333000181");
});

Deno.test("tomador: ISS retido continua bloqueando em 2027 (CNPJ válido do mesmo município)", async () => {
  const { handler, p } = await montar(
    { config: { nfse_atividade_simples: "servicesAnnexIII" }, clientes: [clienteCpf({ cpf: null, cnpj: "11.222.333/0001-81" })] },
    {},
    dia("2027-01-05"),
  );
  const r = await emitir(handler);
  assertEquals([r.status, (await r.json()).motivo], [422, "iss_retido"]);
  assertEquals(p.chamadas.length, 0);
});

Deno.test("reforma: em 2027 a falta de atividade é avisada antes da falta de tomador", async () => {
  const { handler } = await montar({ config: { nfse_atividade_simples: null }, clientes: [clienteCpf({ cpf: null })] }, {}, dia("2027-01-02"));
  assertEquals((await (await emitir(handler)).json()).motivo, "atividade_simples");
});

Deno.test("E0120 (IM do prestador) vira a explicação de tirar a inscrição municipal na Spedy", async () => {
  const bruto = "E0120 - IM do prestador não deve ser informado";
  const { handler, tabelas } = await montar({}, { emitir: notaEmissor({ status: "rejected", codigoProcessamento: "E0120", mensagemProcessamento: bruto }) });
  assertEquals((await emitir(handler)).status, 200);
  const nota = tabelas.notas_fiscais[0];
  assertEquals(nota.status, "rejeitada");
  assert(String(nota.motivo_erro).includes("inscrição municipal"));
  assert(String(nota.motivo_erro).includes("Spedy"));
  assert(!String(nota.motivo_erro).includes("E0120"));
});

// ---------------------------------------------------------------------------
// Reemissão depois de cancelar (integrationId por tentativa)
// ---------------------------------------------------------------------------
const linhaNota = (extra: Linha): Linha => ({
  id: "nota-1", user_id: ADMIN, tipo: "nfse", origem: "os", origem_id: OS_ID, ambiente: "homologacao",
  status: "rejeitada", tentativa: 1, spedy_id: "nf-spedy-1", referencia: `nfse-os-${OS_ID}-1`,
  payload_enviado: { integrationId: OS_ID }, ...extra,
});

Deno.test("reemitir: última tentativa cancelada (banco e emissor) -> tentativa 2, integrationId e referência novos, 1 envio", async () => {
  const { handler, tabelas, p } = await montar({
    notas: [linhaNota({ status: "cancelada", cancelada_em: "2026-12-17T10:00:00.000Z", motivo_cancelamento: "Serviço refeito com outro valor" })],
  });
  const r = await emitir(handler);
  assertEquals(r.status, 200);
  assertEquals([p.quantas("emitir"), p.quantas("consultar")], [1, 0]);
  const id2 = await integrationIdNfse(OS_ID, 2);
  assert(id2 !== OS_ID);
  assertEquals(corpoEnviado(p).integrationId, id2);
  assertEquals(tabelas.notas_fiscais.length, 2);
  const nova = tabelas.notas_fiscais[1];
  assertEquals([nova.tentativa, nova.referencia, nova.status], [2, `nfse-os-${OS_ID}-2`, "processando"]);
  assertEquals((nova.payload_enviado as Linha).integrationId, id2);
  // A cancelada fica como histórico, intacta.
  const antiga = tabelas.notas_fiscais[0];
  assertEquals([antiga.status, antiga.motivo_cancelamento, antiga.cancelada_em], ["cancelada", "Serviço refeito com outro valor", "2026-12-17T10:00:00.000Z"]);
});

Deno.test("reemitir: cancelada só no emissor ('autorizada' no banco) -> antiga vira 'cancelada' (sem motivo inventado) e a nova sai", async () => {
  const { handler, tabelas, p } = await montar(
    { notas: [linhaNota({ status: "autorizada", motivo_cancelamento: null, cancelada_em: null })] },
    { consultar: notaEmissor({ status: "canceled" }) },
  );
  const r = await emitir(handler);
  assertEquals(r.status, 200);
  assertEquals([p.quantas("consultar"), p.quantas("emitir")], [1, 1]);
  const antiga = tabelas.notas_fiscais[0];
  assertEquals([antiga.status, antiga.cancelada_em, antiga.motivo_cancelamento], ["cancelada", "2026-12-16T15:00:00.000Z", null]);
  assert(tabelas.notas_fiscais_eventos.some((e) => e.tipo === "nfse.cancelada"));
  assertEquals(tabelas.notas_fiscais[1].tentativa, 2);
  assertEquals(corpoEnviado(p).integrationId, await integrationIdNfse(OS_ID, 2));
});

Deno.test("nota ativa (autorizada/processando) que o emissor NÃO cancelou: devolve a existente, sem reenviar", async () => {
  for (const [status, remoto] of [["autorizada", "authorized"], ["processando", "enqueued"]]) {
    const { handler, tabelas, p } = await montar({ notas: [linhaNota({ status })] }, { consultar: notaEmissor({ status: remoto }) });
    const r = await emitir(handler);
    assertEquals([r.status, (await r.json()).existente], [200, true], status);
    assertEquals(p.quantas("emitir"), 0, status);
    assertEquals([tabelas.notas_fiscais.length, tabelas.notas_fiscais[0].status], [1, status]);
  }
  // Conferência falhou: também devolve a existente (nunca cria outra no escuro).
  const falha = await montar({ notas: [linhaNota({ status: "autorizada" })] }, { consultar: new ErroNfse("rede", MSG_NFSE.rede, true) });
  assertEquals((await (await emitir(falha.handler)).json()).existente, true);
  assertEquals(falha.p.quantas("emitir"), 0);
});

Deno.test("Tentar de novo depois de uma reemissão rejeitada: MESMO integrationId da tentativa rejeitada (não o da nova)", async () => {
  const id2 = await integrationIdNfse(OS_ID, 2);
  const { handler, tabelas, p } = await montar({
    notas: [
      linhaNota({ id: "nota-1", status: "cancelada" }),
      linhaNota({ id: "nota-2", status: "rejeitada", tentativa: 2, spedy_id: "nf-spedy-2", referencia: `nfse-os-${OS_ID}-2`, payload_enviado: { integrationId: id2 } }),
    ],
  }, { consultar: notaEmissor({ id: "nf-spedy-2", status: "rejected" }) });
  assertEquals((await emitir(handler)).status, 200);
  assertEquals(corpoEnviado(p).integrationId, id2);
  assert(corpoEnviado(p).integrationId !== await integrationIdNfse(OS_ID, 3));
  assertEquals([tabelas.notas_fiscais[2].tentativa, tabelas.notas_fiscais[2].referencia], [3, `nfse-os-${OS_ID}-3`]);
});

Deno.test("duas OS não se misturam: cancelada de uma OS não muda a tentativa nem o integrationId da outra", async () => {
  const { handler, p } = await montar({
    notas: [linhaNota({ id: "nota-outra", origem_id: OS_OUTRA_LOJA, status: "cancelada", tentativa: 4, referencia: `nfse-os-${OS_OUTRA_LOJA}-4` })],
  });
  assertEquals((await emitir(handler)).status, 200);
  assertEquals(corpoEnviado(p).integrationId, OS_ID);
  assert(await integrationIdNfse(OS_ID, 2) !== await integrationIdNfse(OS_OUTRA_LOJA, 2));
});
