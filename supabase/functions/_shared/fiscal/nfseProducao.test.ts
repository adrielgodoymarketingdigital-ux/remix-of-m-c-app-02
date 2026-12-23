// deno test --no-check supabase/functions/_shared/fiscal/nfseProducao.test.ts
// (a varredura de código-fonte do fim só roda com --allow-read)
//
// NFS-e em PRODUÇÃO CONTROLADA: travas (lista de usuários, confirmação explícita,
// secrets de produção, só modo titular), URL/chave de produção nunca misturadas
// com as do sandbox, consulta pelo ambiente gravado na nota e funções de
// empresa/configuração presas ao sandbox. Sem rede; valores FALSOS.
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { MARCADOR_TITULAR } from "./acesso.ts";
import { AMBIENTE_PRODUCAO, integrationIdNfse } from "./nfse.ts";
import { type AcessoProducaoNfse, MSG_NFSE_FLUXO as MSG, usuarioLiberadoProducao } from "./nfseAcesso.ts";
import { criarSpedy, SPEDY_PRODUCAO_URL, SPEDY_SANDBOX_URL, urlSpedy } from "./spedy.ts";
import { criarSpedyLeituraEmpresa, criarSpedyNfse } from "./spedyNfse.ts";
import { depsDoAmbiente } from "./nfseAcesso.ts";
import {
  ADMIN,
  CHAVE_EMPRESA_FALSA,
  CHAVE_TITULAR_FALSA,
  CONFIG_ID,
  type Linha,
  postJson,
  TITULAR_ID_FALSO,
} from "../testes/fiscalFake.ts";
import { montarDepsNfse, notaEmissor, OS_ID, provedorNfseFake, tabelasNfse } from "../testes/nfseFake.ts";
import { criarHandler as handlerEmitir } from "../../fiscal-nfse-emitir/emitirNfse.ts";
import { criarHandler as handlerConsultar } from "../../fiscal-nfse-consultar/consultarNfse.ts";

const CHAVE_PROD_FALSA = "chave-prod-falsa-7777";
const PROD_TITULAR_ID = "titular-prod-falsa-1";
const NOTA_ID = "bbbbbbbb-0000-4000-8000-0000000000a1";

type Roteiro = Parameters<typeof provedorNfseFake>[0];

const configProd = { config: { ambiente: AMBIENTE_PRODUCAO, metodoEmissao: "annfs", serie: "1", proximoNumero: 1 } };
const notaProd = (extra = {}) => notaEmissor({ ambiente: AMBIENTE_PRODUCAO, ...extra });

const notaLinha = (extra: Linha = {}): Linha => ({
  id: NOTA_ID,
  user_id: ADMIN,
  tipo: "nfse",
  origem: "os",
  origem_id: OS_ID,
  status: "processando",
  ambiente: "producao",
  tentativa: 1,
  spedy_id: "nf-prod-1",
  payload_enviado: { receiver: { tipoDocumento: "cpf" } },
  xml_url: null,
  pdf_url: null,
  emitida_em: null,
  created_at: "2026-12-16T14:59:00.000Z",
  ...extra,
});

/**
 * Loja do dono em produção: fiscal_config.ambiente 'producao', ligada à titular
 * de PRODUÇÃO pelo marcador. Dois provedores separados: `sandbox` (deps.nfse) e
 * `prod` (deps.producao.nfse), para provar qual foi chamado.
 */
async function montar(op: {
  ambiente?: "homologacao" | "producao";
  companyId?: string;
  segredo?: string;
  notas?: Linha[];
  sandbox?: Roteiro;
  prod?: Roteiro;
  producao?: Partial<AcessoProducaoNfse> | null;
} = {}) {
  const ambiente = op.ambiente ?? "producao";
  const tabelas = await tabelasNfse({
    config: { ambiente, spedy_company_id: op.companyId ?? (ambiente === "producao" ? PROD_TITULAR_ID : TITULAR_ID_FALSO) },
    notas: op.notas ?? [],
  });
  tabelas.fiscal_segredos = [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: op.segredo ?? MARCADOR_TITULAR }];
  const sandbox = provedorNfseFake(op.sandbox ?? {});
  const prod = provedorNfseFake(op.prod ?? { config: configProd.config, emitir: notaProd(), consultar: notaProd({ status: "authorized", numero: "1", protocolo: "p-1" }) });
  const producao: AcessoProducaoNfse | undefined = op.producao === null ? undefined : {
    nfse: prod.provedor,
    chaveTitular: () => CHAVE_PROD_FALSA,
    titularId: () => PROD_TITULAR_ID,
    usuariosLiberados: () => `outro-user, ${ADMIN}`,
    ...op.producao,
  };
  const { deps, logs, arquivos } = montarDepsNfse(tabelas, sandbox.provedor, { producao });
  return { deps, tabelas, sandbox, prod, logs, arquivos };
}

const emitir = (deps: Awaited<ReturnType<typeof montar>>["deps"], corpo: Record<string, unknown> = { confirmarNotaReal: true }) =>
  handlerEmitir(deps)(postJson("token-admin", { ordem_servico_id: OS_ID, ...corpo }));
const consultar = (deps: Awaited<ReturnType<typeof montar>>["deps"]) => handlerConsultar(deps)(postJson("token-admin", { nota_id: NOTA_ID }));

const nenhumaChamada = (...ps: ReturnType<typeof provedorNfseFake>[]) => {
  for (const p of ps) assertEquals(p.chamadas.length, 0);
};

function semSegredos(tabelas: Record<string, Linha[]>, logs: string[], resposta = "") {
  const tudo = JSON.stringify([tabelas.notas_fiscais, tabelas.notas_fiscais_eventos]) + logs.join("\n") + resposta;
  for (const s of [CHAVE_PROD_FALSA, CHAVE_TITULAR_FALSA, CHAVE_EMPRESA_FALSA, "Cliente Teste", "12345678909", "123.456.789-09"]) {
    assert(!tudo.includes(s), `vazou: ${s}`);
  }
}

// ---------------------------------------------------------------------------
// Adaptador: URL por ambiente explícito
// ---------------------------------------------------------------------------

Deno.test("urlSpedy: padrão sandbox; produção só com 'producao' explícito; outro valor lança", () => {
  assertEquals(urlSpedy(), SPEDY_SANDBOX_URL);
  assertEquals(urlSpedy("homologacao"), SPEDY_SANDBOX_URL);
  assertEquals(urlSpedy("producao"), SPEDY_PRODUCAO_URL);
  assertEquals(SPEDY_PRODUCAO_URL, "https://api.spedy.com.br/v1");
  for (const v of ["production", "prod", "PRODUCAO", "", "development"]) {
    assertThrows(() => urlSpedy(v as "producao"));
  }
});

function fetchFalso() {
  const urls: string[] = [];
  const chaves: string[] = [];
  const fn = ((url: string, init: RequestInit = {}) => {
    urls.push(url);
    chaves.push((init.headers as Record<string, string>)["X-Api-Key"] ?? "");
    const corpo = url.includes("/settings") && url.includes("/companies/")
      ? { serviceInvoice: { environmentType: "production", issueType: "annfs", series: "1", nextNumber: 1 } }
      : url.includes("/certificates")
      ? [{ kind: "own", isDefault: true, isActive: true, expirationAt: "2027-01-01T00:00:00Z" }]
      : { id: "x-1", status: "enqueued", environmentType: "production", federalTaxNumber: "11222333000181", apiCredentials: { apiKey: "k" }, items: [] };
    return Promise.resolve(new Response(JSON.stringify(corpo), { status: 200 }));
  }) as typeof fetch;
  return { fn, urls, chaves };
}

Deno.test("criarSpedyNfse: sem ambiente vai ao sandbox; com 'producao' toda chamada vai à produção", async () => {
  for (const [ambiente, base] of [[undefined, SPEDY_SANDBOX_URL], ["homologacao", SPEDY_SANDBOX_URL], ["producao", SPEDY_PRODUCAO_URL]] as const) {
    const f = fetchFalso();
    const p = criarSpedyNfse({ fetch: f.fn, ambiente });
    await p.lerConfigNfse("emp-1", "k1");
    await p.emitir("k1", { description: "d", total: { invoiceAmount: 1 } });
    await p.consultar("k1", "n1");
    await p.buscarPorIntegracao("k1", "os-1");
    assert(f.urls.length === 4 && f.urls.every((u) => u.startsWith(`${base}/`)), `${ambiente}: ${f.urls.join(", ")}`);
    if (base === SPEDY_SANDBOX_URL) assert(f.urls.every((u) => !u.startsWith(SPEDY_PRODUCAO_URL)));
  }
});

Deno.test("criarSpedyLeituraEmpresa: só GET de certificados, na URL do ambiente pedido (padrão sandbox)", async () => {
  for (const [ambiente, base] of [[undefined, SPEDY_SANDBOX_URL], ["homologacao", SPEDY_SANDBOX_URL], ["producao", SPEDY_PRODUCAO_URL]] as const) {
    const f = fetchFalso();
    const metodos: string[] = [];
    const fn = ((url: string, init: RequestInit = {}) => (metodos.push(init.method ?? "GET"), f.fn(url, init))) as typeof fetch;
    const leitor = criarSpedyLeituraEmpresa({ fetch: fn, ambiente });
    assertEquals(Object.keys(leitor), ["lerEmpresa"]);
    const estado = await leitor.lerEmpresa("emp-1", "k-prod");
    assertEquals(estado.certificado?.validade, "2026-12-31");
    assertEquals(f.urls, [`${base}/companies/emp-1/certificates`]);
    assertEquals([metodos, f.chaves], [["GET"], ["k-prod"]]);
  }
});

Deno.test("depsDoAmbiente em produção: nenhum provedor do sandbox sobra (empresa só lê; criar/enviar recusam sem chamar)", async () => {
  const m = await montar();
  const chamadasEmpresa: unknown[][] = [];
  const producao: AcessoProducaoNfse = {
    ...m.deps.producao!,
    empresa: { lerEmpresa: (id, k) => (chamadasEmpresa.push([id, k]), Promise.resolve({ certificado: null })) },
  };
  const amb = await depsDoAmbiente({ ...m.deps, producao }, "producao", {});
  assert(amb.nfse === m.prod.provedor && amb.provedor !== m.deps.provedor);
  assertEquals([amb.chaveTitular(), amb.titularId()], [CHAVE_PROD_FALSA, PROD_TITULAR_ID]);
  await amb.provedor.lerEmpresa("t", "k");
  assertEquals(chamadasEmpresa, [["t", "k"]]);
  for (const op of [() => amb.provedor.criarEmpresa({} as never), () => amb.provedor.enviarCertificado("e", "k", { nome: "a.pfx", bytes: new Uint8Array() }, "s"), () => amb.provedor.lerEmpresaTitular("t")]) {
    let recusou = false;
    await op().catch(() => (recusou = true));
    assert(recusou);
  }
  // Homologação: as próprias deps.
  assert((await depsDoAmbiente(m.deps, "homologacao", {})) === m.deps);
});

Deno.test("criarSpedy (criar empresa, certificado, status, titular, settings): sempre sandbox, sem opção de produção", async () => {
  const f = fetchFalso();
  const s = criarSpedy({ fetch: f.fn, chaveTitular: "titular-k" });
  await s.lerEmpresaTitular("t-1").catch(() => {});
  await s.criarEmpresa({
    razaoSocial: "X", nomeFantasia: "X", cnpj: "11222333000181", regime: "mei", inscricaoEstadual: null, inscricaoMunicipal: null,
    email: null, cnae: null, endereco: { codigoIbge: "3503307", uf: "SP", logradouro: null, numero: null, complemento: null, bairro: null, cep: null },
  } as unknown as Parameters<typeof s.criarEmpresa>[0]).catch(() => {});
  await s.lerEmpresa("e-1", "k").catch(() => {});
  await s.atualizarConfiguracoes("e-1", "k", {}).catch(() => {});
  await s.enviarCertificado("e-1", "k", { nome: "a.pfx", bytes: new Uint8Array([1]) }, "senha").catch(() => {});
  assertEquals(f.urls.length, 5);
  assert(f.urls.every((u) => u.startsWith(`${SPEDY_SANDBOX_URL}/`)), f.urls.join(", "));
  // A opção "ambiente" nem existe no adaptador de empresa: um objeto com ela é ignorado.
  const g = fetchFalso();
  // deno-lint-ignore no-explicit-any
  const s2 = criarSpedy({ fetch: g.fn, chaveTitular: "k", ambiente: "producao" } as any);
  await s2.lerEmpresa("e-1", "k");
  assert(g.urls.every((u) => u.startsWith(`${SPEDY_SANDBOX_URL}/`)));
});

// ---------------------------------------------------------------------------
// Trava 2: lista de usuários
// ---------------------------------------------------------------------------

Deno.test("lista FISCAL_PRODUCAO_USER_IDS: vírgulas, espaços nas pontas, comparação exata", () => {
  assert(usuarioLiberadoProducao(ADMIN, ADMIN));
  assert(usuarioLiberadoProducao(` a , ${ADMIN} ,b`, ADMIN));
  assert(!usuarioLiberadoProducao("", ADMIN));
  assert(!usuarioLiberadoProducao(" , ,", ADMIN));
  assert(!usuarioLiberadoProducao(null, ADMIN));
  assert(!usuarioLiberadoProducao(ADMIN.slice(0, 20), ADMIN));
  assert(!usuarioLiberadoProducao(`${ADMIN}x`, ADMIN));
  assert(!usuarioLiberadoProducao(`${ADMIN};outro`, ADMIN));
  assert(!usuarioLiberadoProducao(ADMIN, ""));
});

Deno.test("produção: usuário fora da lista, lista vazia, secret ausente ou sem acesso de produção -> 409 producao_nao_liberada, nada chamado", async () => {
  const casos: (Partial<AcessoProducaoNfse> | null)[] = [
    { usuariosLiberados: () => "outro-user,mais-um" },
    { usuariosLiberados: () => "" },
    { usuariosLiberados: () => "   " },
    null, // dependências sem o bloco de produção (ex.: função que não pediu produção)
  ];
  for (const producao of casos) {
    const m = await montar({ producao });
    const r = await emitir(m.deps);
    const corpo = await r.json();
    assertEquals([r.status, corpo.motivo, corpo.error], [409, "producao_nao_liberada", MSG.producaoNaoLiberada]);
    nenhumaChamada(m.sandbox, m.prod);
    assertEquals(m.tabelas.notas_fiscais.length, 0);
    assert(m.tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo === "producao_nao_liberada"));
    semSegredos(m.tabelas, m.logs);
  }
});

// ---------------------------------------------------------------------------
// Trava 3: confirmação explícita
// ---------------------------------------------------------------------------

Deno.test("produção: última nota real cancelada e usuário sem liberação -> 409, nada chamado, nada gravado", async () => {
  const m = await montar({ notas: [notaLinha({ status: "cancelada" })], producao: { usuariosLiberados: () => "outro-user" } });
  const r = await emitir(m.deps);
  assertEquals([r.status, (await r.json()).motivo], [409, "producao_nao_liberada"]);
  nenhumaChamada(m.sandbox, m.prod);
  assertEquals(m.tabelas.notas_fiscais.length, 1);
});

Deno.test("produção liberada: última nota real cancelada -> nova tentativa na produção com integrationId novo", async () => {
  const m = await montar({ notas: [notaLinha({ status: "cancelada" })] });
  const r = await emitir(m.deps);
  assertEquals(r.status, 200);
  nenhumaChamada(m.sandbox);
  const corpo = m.prod.chamadas.find((c) => c.metodo === "emitir")!.args[1] as Linha;
  assertEquals(corpo.integrationId, await integrationIdNfse(OS_ID, 2));
  assertEquals([m.tabelas.notas_fiscais[1].ambiente, m.tabelas.notas_fiscais[1].tentativa], ["producao", 2]);
});

Deno.test("produção liberada sem confirmarNotaReal === true -> 409 confirmacao_nota_real, sem chamar a Spedy", async () => {
  for (const corpo of [{}, { confirmarNotaReal: false }, { confirmarNotaReal: "true" }, { confirmarNotaReal: 1 }]) {
    const m = await montar();
    const r = await emitir(m.deps, corpo);
    const j = await r.json();
    assertEquals([r.status, j.motivo, j.error], [409, "confirmacao_nota_real", MSG.confirmacaoNotaReal]);
    nenhumaChamada(m.sandbox, m.prod);
    assertEquals(m.tabelas.notas_fiscais.length, 0);
  }
});

// ---------------------------------------------------------------------------
// Secrets de produção
// ---------------------------------------------------------------------------

Deno.test("produção com SPEDY_PROD_API_KEY ou SPEDY_PROD_TITULAR_ID ausente/vazio -> 500 falha fechada, nada chamado", async () => {
  for (const producao of [{ chaveTitular: () => "" }, { titularId: () => "" }, { chaveTitular: () => "  " }, { chaveTitular: () => "", titularId: () => "" }]) {
    const m = await montar({ producao });
    const r = await emitir(m.deps);
    const j = await r.json();
    assertEquals([r.status, j.motivo, j.error], [500, "producao_nao_configurada", MSG.producaoNaoConfigurada]);
    nenhumaChamada(m.sandbox, m.prod);
    assertEquals(m.tabelas.notas_fiscais.length, 0);
  }
});

// ---------------------------------------------------------------------------
// Caminho liberado e confirmado
// ---------------------------------------------------------------------------

Deno.test("produção liberada e confirmada: URL/chave de produção (nunca as do sandbox) e nota gravada como 'producao'", async () => {
  const m = await montar();
  const r = await emitir(m.deps);
  const texto = await r.text();
  assertEquals(r.status, 200, texto);
  nenhumaChamada(m.sandbox);
  assertEquals(m.prod.chamadas.find((c) => c.metodo === "lerConfigNfse")!.args, [PROD_TITULAR_ID, CHAVE_PROD_FALSA]);
  assertEquals(m.prod.chamadas.find((c) => c.metodo === "emitir")!.args[0], CHAVE_PROD_FALSA);
  for (const c of m.prod.chamadas) assert(!c.args.includes(CHAVE_TITULAR_FALSA) && !c.args.includes(CHAVE_EMPRESA_FALSA));
  const nota = m.tabelas.notas_fiscais[0];
  assertEquals([nota.ambiente, nota.status, nota.ambiente_emissor, nota.spedy_id], ["producao", "processando", "production", "nf-spedy-1"]);
  semSegredos(m.tabelas, m.logs, texto);
});

Deno.test("produção: settings fora de production ou método diferente de annfs -> bloqueia sem emitir", async () => {
  for (const ambiente of ["development", "simulation", null]) {
    const m = await montar({ prod: { config: { ambiente, metodoEmissao: "annfs", serie: "1", proximoNumero: 1 } } });
    const r = await emitir(m.deps);
    assertEquals([r.status, (await r.json()).error], [409, MSG.ambienteEmpresaProducao]);
    assertEquals(m.prod.quantas("emitir"), 0);
    nenhumaChamada(m.sandbox);
    assertEquals(m.tabelas.notas_fiscais.length, 0);
  }
  for (const metodoEmissao of ["normal", "portal", null]) {
    const m = await montar({ prod: { config: { ambiente: "production", metodoEmissao, serie: "1", proximoNumero: 1 } } });
    const r = await emitir(m.deps);
    assertEquals(r.status, 409);
    assert(["metodo_emissao", "login_prefeitura"].includes((await r.json()).motivo));
    assertEquals(m.prod.quantas("emitir"), 0);
    nenhumaChamada(m.sandbox);
  }
});

Deno.test("produção: emissor devolve a nota em development -> erro 'ambiente inesperado', não é sucesso", async () => {
  const m = await montar({ prod: { config: configProd.config, emitir: notaEmissor({ ambiente: "development", status: "authorized" }) } });
  const r = await emitir(m.deps);
  assertEquals([r.status, (await r.json()).error], [502, MSG.ambienteInesperadoProducao]);
  assertEquals([m.tabelas.notas_fiscais[0].status, m.tabelas.notas_fiscais[0].ambiente], ["erro", "producao"]);
});

Deno.test("produção: só modo titular (chave cifrada de empresa do sandbox nunca vai à produção)", async () => {
  const m = await montar({ segredo: "v1:cifrado-qualquer" });
  const r = await emitir(m.deps);
  assertEquals([r.status, (await r.json()).motivo], [409, "producao_so_titular"]);
  nenhumaChamada(m.sandbox, m.prod);
  // Marcador com a loja ligada à titular do SANDBOX (id diferente do de produção): inconsistente.
  const outra = await montar({ companyId: TITULAR_ID_FALSO });
  assertEquals((await emitir(outra.deps)).status, 409);
  nenhumaChamada(outra.sandbox, outra.prod);
});

Deno.test("produção: OS com NFS-e de teste ativa -> 409, nunca devolve a nota de teste como real", async () => {
  const m = await montar({ notas: [notaLinha({ ambiente: "homologacao", status: "autorizada", spedy_id: "nf-sandbox-1" })] });
  const r = await emitir(m.deps);
  assertEquals([r.status, (await r.json()).motivo], [409, "nota_outro_ambiente"]);
  assertEquals(m.prod.quantas("emitir"), 0);
  nenhumaChamada(m.sandbox);
});

Deno.test("produção: tentativa anterior de teste (erro) não é consultada na produção; nova tentativa sai em produção", async () => {
  const m = await montar({ notas: [notaLinha({ ambiente: "homologacao", status: "erro", spedy_id: "nf-sandbox-1" })] });
  const r = await emitir(m.deps);
  assertEquals(r.status, 200);
  assertEquals(m.prod.quantas("consultar"), 0);
  nenhumaChamada(m.sandbox);
  const nova = m.tabelas.notas_fiscais.find((n) => n.id !== NOTA_ID)!;
  assertEquals([nova.ambiente, nova.tentativa], ["producao", 2]);
});

Deno.test("produção: tentativa real anterior autorizada no emissor (mesmo com teste depois) é reativada, nunca reenviada", async () => {
  const m = await montar({
    notas: [
      notaLinha({ status: "erro", tentativa: 1, spedy_id: "nf-prod-1" }),
      notaLinha({ id: "bbbbbbbb-0000-4000-8000-0000000000a2", ambiente: "homologacao", status: "erro", tentativa: 2, spedy_id: "nf-sandbox-2" }),
    ],
    prod: { config: configProd.config, consultar: notaProd({ status: "authorized" }) },
  });
  const r = await emitir(m.deps);
  assertEquals([r.status, (await r.json()).existente], [200, true]);
  assertEquals(m.prod.chamadas.find((c) => c.metodo === "consultar")!.args, [CHAVE_PROD_FALSA, "nf-prod-1"]);
  assertEquals(m.prod.quantas("emitir"), 0);
  nenhumaChamada(m.sandbox);
  assertEquals(m.tabelas.notas_fiscais.find((n) => n.id === NOTA_ID)!.status, "processando");
});

// ---------------------------------------------------------------------------
// Homologação intacta, mesmo com o acesso de produção presente
// ---------------------------------------------------------------------------

Deno.test("homologação com produção configurada e usuário liberado: igual a antes (sandbox, nota 'homologacao', sem confirmação)", async () => {
  const m = await montar({ ambiente: "homologacao" });
  const r = await emitir(m.deps, {});
  assertEquals(r.status, 200);
  nenhumaChamada(m.prod);
  assertEquals(m.sandbox.chamadas[0].args, [TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
  assertEquals(m.sandbox.chamadas.find((c) => c.metodo === "emitir")!.args[0], CHAVE_TITULAR_FALSA);
  assertEquals(m.tabelas.notas_fiscais[0].ambiente, "homologacao");
  // Em homologação a nota devolvida em production continua sendo "ambiente inesperado".
  const n = await montar({ ambiente: "homologacao", sandbox: { emitir: notaEmissor({ ambiente: "production" }) } });
  const r2 = await emitir(n.deps, {});
  assertEquals([r2.status, (await r2.json()).error], [502, MSG.ambienteInesperado]);
  nenhumaChamada(n.prod);
});

// ---------------------------------------------------------------------------
// Consultar: ambiente gravado na nota
// ---------------------------------------------------------------------------

Deno.test("consultar nota de produção: URL/chave de produção; XML e PDF baixados da produção", async () => {
  const m = await montar({ notas: [notaLinha()] });
  const r = await consultar(m.deps);
  const texto = await r.text();
  assertEquals(r.status, 200, texto);
  nenhumaChamada(m.sandbox);
  assertEquals(m.prod.chamadas.find((c) => c.metodo === "consultar")!.args, [CHAVE_PROD_FALSA, "nf-prod-1"]);
  assertEquals([m.prod.quantas("baixarXml"), m.prod.quantas("baixarPdf")], [1, 1]);
  const nota = m.tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.ambiente_emissor], ["autorizada", "production"]);
  semSegredos(m.tabelas, m.logs, texto);
});

Deno.test("consultar nota de homologação com a loja em homologação: sandbox (produção nunca chamada)", async () => {
  const m = await montar({ ambiente: "homologacao", notas: [notaLinha({ ambiente: "homologacao", spedy_id: "nf-sandbox-1" })] });
  assertEquals((await consultar(m.deps)).status, 200);
  nenhumaChamada(m.prod);
  assertEquals(m.sandbox.chamadas.find((c) => c.metodo === "consultar")!.args, [CHAVE_TITULAR_FALSA, "nf-sandbox-1"]);
});

Deno.test("consultar: trava de usuário vale para nota de produção (409, nada chamado)", async () => {
  for (const producao of [{ usuariosLiberados: () => "outro-user" }, { usuariosLiberados: () => "" }, null]) {
    const m = await montar({ notas: [notaLinha()], producao });
    const r = await consultar(m.deps);
    assertEquals([r.status, (await r.json()).motivo], [409, "producao_nao_liberada"]);
    nenhumaChamada(m.sandbox, m.prod);
  }
});

Deno.test("consultar: nota e loja em ambientes diferentes -> 409 sem chamar nenhum emissor", async () => {
  // Nota de produção, loja voltou para homologação.
  const a = await montar({ ambiente: "homologacao", notas: [notaLinha()] });
  const ra = await consultar(a.deps);
  assertEquals([ra.status, (await ra.json()).error], [409, MSG.consultaOutroAmbiente]);
  nenhumaChamada(a.sandbox, a.prod);
  // Nota de homologação, loja em produção.
  const b = await montar({ notas: [notaLinha({ ambiente: "homologacao" })] });
  assertEquals((await consultar(b.deps)).status, 409);
  nenhumaChamada(b.sandbox, b.prod);
  // Ambiente gravado desconhecido: nunca é tratado como produção.
  const c = await montar({ notas: [notaLinha({ ambiente: "production" })] });
  assertEquals((await consultar(c.deps)).status, 409);
  nenhumaChamada(c.sandbox, c.prod);
});

Deno.test("consultar nota de produção que volta em development: erro 'ambiente inesperado'", async () => {
  const m = await montar({ notas: [notaLinha()], prod: { consultar: notaEmissor({ ambiente: "development", status: "authorized" }) } });
  assertEquals((await consultar(m.deps)).status, 200);
  assertEquals([m.tabelas.notas_fiscais[0].status, m.tabelas.notas_fiscais[0].motivo_erro], ["erro", MSG.ambienteInesperadoProducao]);
  assertEquals(m.prod.quantas("baixarXml"), 0);
});

// ---------------------------------------------------------------------------
// Funções de empresa/configuração: nunca produção (varredura do código-fonte)
// ---------------------------------------------------------------------------

const podeLer = Deno.permissions.querySync?.({ name: "read" }).state === "granted";

Deno.test({
  name: "criar empresa, salvar config, certificado e vínculo não referenciam URL, secrets nem acesso de produção; info/status só pelo acesso de leitura",
  ignore: !podeLer,
  fn: async () => {
    const raiz = new URL("../../", import.meta.url);
    const arquivos = [
      "fiscal-empresa-criar/criarEmpresa.ts",
      "fiscal-empresa-criar/vincularTitular.ts",
      "fiscal-empresa-criar/montarDados.ts",
      "fiscal-empresa-criar/index.ts",
      "fiscal-config-salvar/salvarConfig.ts",
      "fiscal-config-salvar/validarCorpo.ts",
      "fiscal-config-salvar/index.ts",
      "fiscal-certificado-enviar/enviarCertificado.ts",
      "fiscal-certificado-enviar/index.ts",
      "_shared/fiscal/dependenciasReais.ts",
      "_shared/fiscal/acesso.ts",
    ];
    const proibidos = ["SPEDY_PROD", "SPEDY_PRODUCAO_URL", "api.spedy.com.br", "urlSpedy", "producao: true", "depsDoAmbiente", "lerMatrizNfse", ".producao"];
    for (const a of arquivos) {
      const fonte = await Deno.readTextFile(new URL(a, raiz));
      for (const p of proibidos) assert(!fonte.includes(p), `${a} contém ${p}`);
    }
    // info e status: produção só pelo caminho comum de leitura (matrizParaLeitura,
    // que exige a liberação antes de trocar as dependências); nunca URL/secret direto.
    for (const a of ["fiscal-nfse-info/infoNfse.ts", "fiscal-status-sincronizar/sincronizarStatus.ts"]) {
      const fonte = await Deno.readTextFile(new URL(a, raiz));
      assert(fonte.includes("matrizParaLeitura("), `${a} sem matrizParaLeitura`);
      for (const p of ["SPEDY_PROD", "SPEDY_PRODUCAO_URL", "api.spedy.com.br", "urlSpedy", "lerMatrizHomologacao", "deps.nfse.", "deps.provedor."]) {
        assert(!fonte.includes(p), `${a} contém ${p}`);
      }
    }
    // Funções que recebem o acesso de produção: emitir, consultar (emissão) e info, status (leitura).
    for (const [a, nome] of [["fiscal-nfse-info/index.ts", "FISCAL-NFSE-INFO"], ["fiscal-status-sincronizar/index.ts", "FISCAL-STATUS-SINCRONIZAR"], ["fiscal-nfse-cancelar/index.ts", "FISCAL-NFSE-CANCELAR"]]) {
      const fonte = await Deno.readTextFile(new URL(a, raiz));
      assert(fonte.includes(`dependenciasNfseReais("${nome}", { producao: true })`), a);
    }
    for (const a of ["fiscal-empresa-criar/index.ts", "fiscal-certificado-enviar/index.ts", "fiscal-config-salvar/index.ts"]) {
      assert(!(await Deno.readTextFile(new URL(a, raiz))).includes("producao: true"), a);
    }
    const spedy = await Deno.readTextFile(new URL("_shared/fiscal/spedy.ts", raiz));
    const corpoCriarSpedy = spedy.slice(spedy.indexOf("export function criarSpedy"));
    assert(!corpoCriarSpedy.includes("SPEDY_PRODUCAO_URL") && !corpoCriarSpedy.includes("urlSpedy"));
  },
});
