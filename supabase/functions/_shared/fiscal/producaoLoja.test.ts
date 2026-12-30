// deno test supabase/functions/_shared/fiscal/producaoLoja.test.ts
// D3: dono de loja em PRODUÇÃO. Ordem das travas, falha fechada, freio, chave por
// ambiente e a exceção de consultar/cancelar. Sem rede; valores FALSOS.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { MARCADOR_TITULAR } from "./acesso.ts";
import { cifrar, importarChaveMestra } from "./cifra.ts";
import { freioProducaoLigado } from "./producaoLoja.ts";
import {
  CFG_LOJA, CHAVE_REAL, CHAVE_TESTE, CHAVE_TITULAR_PROD, EMPRESA_REAL, EMPRESA_TESTE, lojaEmProducao, NOTA_REAL, NOTA_TESTE, notaReal,
  notaTeste, NOTAS_TITULAR, OS_LOJA, TITULAR_PROD,
} from "../testes/producaoFake.ts";
import { ADMIN, CHAVE_MESTRA_TESTE, DONO_LIBERADO, postJson } from "../testes/fiscalFake.ts";
import { criarHandler as hEmitir } from "../../fiscal-nfse-emitir/emitirNfse.ts";
import { criarHandler as hConsultar } from "../../fiscal-nfse-consultar/consultarNfse.ts";
import { criarHandler as hCancelar } from "../../fiscal-nfse-cancelar/cancelarNfse.ts";
import { criarHandler as hInfo } from "../../fiscal-nfse-info/infoNfse.ts";
import { criarHandler as hStatus } from "../../fiscal-status-sincronizar/sincronizarStatus.ts";

type L = Awaited<ReturnType<typeof lojaEmProducao>>;
const emitir = (l: L, corpo: Record<string, unknown> = {}, token = "token-dono") =>
  hEmitir(l.deps)(postJson(token, { ordem_servico_id: OS_LOJA, confirmarNotaReal: true, ...corpo }));
const consultar = (l: L, id: string, token = "token-dono") => hConsultar(l.deps)(postJson(token, { nota_id: id }));
const cancelar = (l: L, id: string, token = "token-dono") =>
  hCancelar(l.deps)(postJson(token, { nota_id: id, motivo: "Serviço lançado em duplicidade", confirmarCancelamento: true }));
const chavesUsadas = (p: L["prod"]) => [...new Set(p.chamadas.filter((c) => c.metodo !== "lerConfigNfse" && c.metodo !== "lerMunicipio").map((c) => c.args[0]))];

Deno.test("freio: vazio e 0 não ligam; QUALQUER outro valor liga", () => {
  for (const v of [undefined, null, "", "  ", "0", " 0 "]) assertEquals(freioProducaoLigado(v), false, String(v));
  for (const v of ["1", "true", "false", "não", "off", "00", "x"]) assertEquals(freioProducaoLigado(v), true, v);
});

Deno.test("caminho feliz: dono emite nota REAL com a chave da empresa DELE, nunca a da titular nem a de teste", async () => {
  const l = await lojaEmProducao();
  const titular = l.titular();
  const r = await emitir(l);
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals(chavesUsadas(l.prod), [CHAVE_REAL]);
  // Settings: rota /companies (chave da titular), mas com o id da empresa da loja.
  assertEquals(l.prod.chamadas.find((c) => c.metodo === "lerConfigNfse")!.args, [EMPRESA_REAL, CHAVE_TITULAR_PROD]);
  assertEquals(l.sandbox.chamadas.length, 0);
  const n = l.tabelas.notas_fiscais.find((x) => x.origem_id === OS_LOJA)!;
  assertEquals([n.user_id, n.ambiente, n.ambiente_emissor], [DONO_LIBERADO, "producao", "production"]);
  assertEquals(l.titular(), titular, "titular e notas nº 1 e 2 intactas");
  assertEquals([l.tabelas.fiscal_config[1].spedy_company_id, l.tabelas.fiscal_config[1].certificado_status], [EMPRESA_TESTE, "vencido"], "empresa de teste não muda");
});

Deno.test("ORDEM das travas: freio, liberação, termos, empresa/certificado, CNPJ, confirmação, limite", async () => {
  const l = await lojaEmProducao();
  await emitir(l);
  const travas = ["freio", "situacao", "fiscal_aceites", "fiscal_empresas_producao", "configuracoes_loja", "limite"];
  assertEquals(l.ordem.filter((x) => travas.includes(x)).slice(0, 6), travas);
});

// Cada trava quebrada, na ordem. Com TODAS as seguintes quebradas também, quem responde é a primeira.
const QUEBRAS: { motivo: string; status: number; quebrar: (l: L) => void }[] = [
  { motivo: "producao_desligada", status: 503, quebrar: (l) => (l.deps.producao!.loja!.freioLigado = () => true) },
  { motivo: "producao_nao_liberada", status: 409, quebrar: (l) => (l.deps.producao!.loja!.situacao = () => Promise.resolve("nao_liberada")) },
  { motivo: "termos_pendentes", status: 409, quebrar: (l) => (l.tabelas.fiscal_aceites[0].hash_sha256 = "f".repeat(64)) },
  { motivo: "producao_sem_empresa", status: 409, quebrar: (l) => (l.tabelas.fiscal_empresas_producao = []) },
  { motivo: "producao_certificado", status: 409, quebrar: (l) => l.tabelas.fiscal_empresas_producao.forEach((e) => (e.certificado_status = "vencido")) },
  { motivo: "producao_cnpj_mudou", status: 409, quebrar: (l) => (l.tabelas.configuracoes_loja[1].cnpj = "11.222.333/0001-81") },
  { motivo: "confirmacao_nota_real", status: 409, quebrar: () => {} },
  { motivo: "limite_notas", status: 429, quebrar: (l) => (l.deps.usoNotasMes = () => Promise.resolve({ usadas: 50, limite: 50 })) },
];

Deno.test("cada trava sozinha recusa; com as seguintes quebradas junto, responde a PRIMEIRA; nada chamado nem emitido", async () => {
  for (let i = 0; i < QUEBRAS.length; i++) {
    for (const juntas of [[QUEBRAS[i]], QUEBRAS.slice(i)]) {
      const l = await lojaEmProducao();
      const notas = JSON.stringify(l.tabelas.notas_fiscais);
      juntas.forEach((q) => q.quebrar(l));
      const semConfirmar = juntas.some((q) => q.motivo === "confirmacao_nota_real");
      const r = await emitir(l, semConfirmar ? { confirmarNotaReal: "true" } : {});
      assertEquals([r.status, (await r.json()).motivo], [QUEBRAS[i].status, QUEBRAS[i].motivo], `${QUEBRAS[i].motivo} (${juntas.length})`);
      assertEquals(l.chamadas(), 0, QUEBRAS[i].motivo);
      assertEquals(JSON.stringify(l.tabelas.notas_fiscais), notas);
      assertEquals(l.eventos(), [QUEBRAS[i].motivo]);
    }
  }
});

Deno.test("liberação: bloqueada recusa; falta teste explica; automática com teste emite", async () => {
  for (const [s, status, motivo] of [["bloqueada", 409, "producao_nao_liberada"], ["aguardando_teste", 409, "producao_falta_teste"]] as const) {
    const l = await lojaEmProducao({ situacao: s });
    const r = await emitir(l);
    assertEquals([r.status, (await r.json()).motivo, l.chamadas()], [status, motivo, 0]);
  }
  assertEquals((await emitir(await lojaEmProducao({ situacao: "liberada_automatica" }))).status, 200);
});

Deno.test("QUALQUER erro de leitura ou resposta estranha recusa (503), nada chamado", async () => {
  const casos: Record<string, (l: L) => void> = {
    "freio ilegível": (l) => (l.deps.producao!.loja!.freioLigado = () => { throw new Error("x"); }),
    "freio estranho": (l) => (l.deps.producao!.loja!.freioLigado = () => undefined as unknown as boolean),
    "liberação fora": (l) => (l.deps.producao!.loja!.situacao = () => Promise.reject(new Error("rpc"))),
    "liberação estranha": (l) => (l.deps.producao!.loja!.situacao = () => Promise.resolve("LIBERADA")),
    "liberação nula": (l) => (l.deps.producao!.loja!.situacao = () => Promise.resolve(null as unknown as string)),
    "aceites fora": (l) => l.foraDoAr.add("fiscal_aceites"),
    "empresa fora": (l) => l.foraDoAr.add("fiscal_empresas_producao"),
    "cadastro fora": (l) => l.foraDoAr.add("configuracoes_loja"),
    "empresa sem id": (l) => (l.tabelas.fiscal_empresas_producao[0].spedy_company_id = null),
    "empresa sem chave": (l) => (l.tabelas.fiscal_empresas_producao[0].api_key_cifrada = null),
    "uso do mês fora": (l) => (l.deps.usoNotasMes = () => Promise.reject(new Error("rpc"))),
  };
  for (const [nome, quebrar] of Object.entries(casos)) {
    const l = await lojaEmProducao();
    quebrar(l);
    const r = await emitir(l);
    // O freio que não responde um "não" claro conta como ligado: também 503.
    assertEquals(r.status, 503, `${nome}: ${await r.clone().text()}`);
    assertEquals(l.chamadas(), 0, nome);
  }
});

Deno.test("sem limite em PRODUÇÃO: emite com uso alto; com o uso fora do ar, só se a consulta leve confirmar; as outras travas continuam", async () => {
  assertEquals((await emitir(await lojaEmProducao({ uso: { usadas: 5000, limite: null, semLimite: true } }))).status, 200);
  assertEquals((await emitir(await lojaEmProducao({ uso: new Error("rpc"), semLimite: true }))).status, 200);
  assertEquals((await emitir(await lojaEmProducao({ uso: new Error("rpc"), semLimite: new Error("rpc") }))).status, 503);
  const l = await lojaEmProducao({ uso: { usadas: 0, limite: null, semLimite: true }, freio: true });
  assertEquals([(await (await emitir(l)).json()).motivo, l.chamadas()], ["producao_desligada", 0]);
});

Deno.test("LIMITE em PRODUÇÃO: 99% emite; 100%, acima e zero -> 429; a consulta leve não fura; uso estranho -> 503; nada chamado nem gravado", async () => {
  assertEquals((await emitir(await lojaEmProducao({ uso: { usadas: 49, limite: 50 } }))).status, 200);
  for (const uso of [{ usadas: 50, limite: 50 }, { usadas: 73, limite: 50 }, { usadas: 0, limite: 0 }]) {
    const l = await lojaEmProducao({ uso, semLimite: true });
    const notas = l.tabelas.notas_fiscais.length;
    const r = await emitir(l);
    assertEquals([r.status, await r.json()], [429, { error: `Sua loja atingiu o limite de ${uso.limite} notas deste mês. Fale com o suporte.`, motivo: "limite_notas" }]);
    assertEquals([l.chamadas(), l.tabelas.notas_fiscais.length], [0, notas]);
  }
  const p = await lojaEmProducao({ uso: { usadas: 100, limite: 100 } });
  p.deps.origemLimite = () => Promise.resolve("profissional");
  assert((await (await emitir(p)).json()).error.includes("No plano Ultra não há limite"));
  for (const uso of [{ usadas: Number.NaN, limite: 50 }, { usadas: 1, limite: -1 }, { usadas: 1.5, limite: 50 }]) {
    const l = await lojaEmProducao({ uso });
    const r = await emitir(l);
    assertEquals([r.status, (await r.json()).motivo, l.chamadas()], [503, "limite_indisponivel", 0]);
  }
});

Deno.test("certificado: vencido hoje-1, sem validade ou status diferente recusam; vence hoje ainda vale", async () => {
  for (const [validade, status, ok] of [["2026-12-15", "valido", false], [null, "valido", false], ["2027-01-01", "inativo", false], ["2026-12-16", "valido", true]] as const) {
    const l = await lojaEmProducao();
    Object.assign(l.tabelas.fiscal_empresas_producao[0], { certificado_validade: validade, certificado_status: status });
    assertEquals((await emitir(l)).status, ok ? 200 : 409, `${validade} ${status}`);
  }
});

Deno.test("cadastro virou CPF depois da ativação: recusa (CNPJ não confere)", async () => {
  const l = await lojaEmProducao();
  l.tabelas.configuracoes_loja[1].tipo_documento = "cpf";
  assertEquals((await (await emitir(l)).json()).motivo, "producao_cnpj_mudou");
});

Deno.test("chave: v1 com rótulo trocado, marcador da titular, chave de outra loja ou empresa = titular -> nunca emite", async () => {
  const mestra = await importarChaveMestra(CHAVE_MESTRA_TESTE);
  const v1 = await cifrar(CHAVE_TESTE, mestra, CFG_LOJA);
  for (const [nome, campos, status] of [
    ["marcador", { api_key_cifrada: MARCADOR_TITULAR }, 500],
    ["v1", { api_key_cifrada: v1 }, 500],
    ["v1 com rótulo v2", { api_key_cifrada: v1.replace("v1:", "v2:producao:") }, 500],
    ["outra empresa", { spedy_company_id: "emp-de-outra-loja" }, 500],
    ["empresa titular", { spedy_company_id: TITULAR_PROD }, 409],
  ] as const) {
    const l = await lojaEmProducao();
    Object.assign(l.tabelas.fiscal_empresas_producao[0], campos);
    const r = await emitir(l);
    assertEquals(r.status, status, nome);
    assertEquals(l.chamadas(), 0, nome);
  }
});

Deno.test("dono só alcança a empresa da PRÓPRIA loja; id de empresa no corpo é ignorado", async () => {
  const l = await lojaEmProducao();
  l.tabelas.fiscal_empresas_producao[0].user_id = "outro-dono";
  assertEquals((await (await emitir(l, { spedy_company_id: EMPRESA_REAL, user_id: "outro-dono", empresa_id: EMPRESA_REAL })).json()).motivo, "producao_sem_empresa");
  assertEquals(l.chamadas(), 0);
});

Deno.test("freio ligado, loja bloqueada, termos velhos ou certificado vencido: consultar, cancelar, info e status CONTINUAM", async () => {
  for (const op of [{ freio: true }, { situacao: "bloqueada" }, { situacao: new Error("rpc") }]) {
    const base = () => lojaEmProducao({ ...op, notas: [notaReal(), notaTeste()] });
    let l = await base();
    l.tabelas.fiscal_aceites = [];
    l.tabelas.fiscal_empresas_producao[0].certificado_status = "vencido";
    const r = await cancelar(l, NOTA_REAL);
    assertEquals([r.status, (await r.json()).cancelamento], [200, "aguardando"]);
    assertEquals(chavesUsadas(l.prod), [CHAVE_REAL]);
    l = await base();
    Object.assign(l.tabelas.notas_fiscais.find((n) => n.id === NOTA_REAL)!, { status: "processando" });
    assertEquals((await consultar(l, NOTA_REAL)).status, 200);
    assertEquals(chavesUsadas(l.prod), [CHAVE_REAL]);
    assertEquals((await hInfo(l.deps)(postJson("token-dono"))).status, 200);
    assertEquals((await hStatus(l.deps)(postJson("token-dono"))).status, 200);
    assertEquals(l.leitura.chamadas.map((c) => c.args), [[EMPRESA_REAL, CHAVE_REAL]]);
    // Status grava na empresa REAL; fiscal_config (teste) não muda.
    assertEquals(l.tabelas.fiscal_empresas_producao[0].certificado_validade, "2028-01-01");
    assertEquals(l.tabelas.fiscal_config[1].certificado_validade, "2020-01-01");
    assert((await emitir(l)).status >= 409, "emitir continua barrado");
    assertEquals(l.prod.quantas("emitir"), 0);
  }
});

Deno.test("fiscal desligado ou loja não liberada: consulta e cancela a nota REAL própria; emitir, info e nota de teste recusados", async () => {
  for (const op of [{ desligada: true }, { statusDono: "nao_liberado" }]) {
    const novo = () => lojaEmProducao({ ...op, notas: [notaReal(), notaTeste()] });
    let l = await novo();
    assertEquals((await consultar(l, NOTA_REAL)).status, 200);
    assertEquals((await cancelar(l, NOTA_REAL)).status, 200);
    assertEquals(l.prod.quantas("cancelar"), 1);
    l = await novo();
    for (const r of [await emitir(l), await hInfo(l.deps)(postJson("token-dono")), await consultar(l, NOTA_TESTE), await cancelar(l, NOTA_TESTE), await consultar(l, NOTAS_TITULAR[0]), await cancelar(l, NOTAS_TITULAR[1])]) {
      assertEquals(r.status, 403);
    }
    assertEquals(l.chamadas(), 0);
  }
});

Deno.test("exceção de consultar/cancelar NÃO abre para funcionário, gerente, liberação ilegível, outro dono nem sem token", async () => {
  for (const [op, token, status] of [
    [{ desligada: true, statusDono: "funcionario" }, "token-dono", 403],
    [{ desligada: true, statusDono: "gerente" }, "token-dono", 403],
    [{ desligada: true, statusDono: new Error("rpc") }, "token-dono", 403],
    [{ statusDono: new Error("rpc") }, "token-dono", 503],
    [{ desligada: true }, "token-lojista", 403],
    [{}, "token-funcionario", 403],
    [{}, "token-gerente", 403],
    [{ desligada: true }, "token-falso", 401],
  ] as const) {
    for (const f of [consultar, cancelar]) {
      const l = await lojaEmProducao({ ...op, notas: [notaReal()] });
      assertEquals((await f(l, NOTA_REAL, token)).status, status, `${JSON.stringify(op)} ${token}`);
      assertEquals(l.chamadas(), 0);
    }
  }
});

Deno.test("loja em produção ainda consulta e cancela a nota de TESTE antiga: sandbox, chave de teste", async () => {
  const l = await lojaEmProducao({ notas: [notaTeste()] });
  const r = await cancelar(l, NOTA_TESTE);
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals(l.sandbox.chamadas.map((c) => c.args[0]), [CHAVE_TESTE]);
  assertEquals(l.prod.chamadas.length, 0);
});

Deno.test("admin/titular: freio ligado, sem termos e sem empresa na tabela nova -> emite como sempre e não lê nada da D3", async () => {
  const l = await lojaEmProducao({ freio: true, situacao: "bloqueada", uso: new Error("nem deveria ler") });
  l.tabelas.ordens_servico[0].user_id = ADMIN;
  const r = await hEmitir(l.deps)(postJson("token-admin", { ordem_servico_id: l.tabelas.ordens_servico[0].id, confirmarNotaReal: true }));
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals(chavesUsadas(l.prod), [CHAVE_TITULAR_PROD]);
  for (const t of ["freio", "situacao", "limite", "fiscal_aceites", "fiscal_empresas_producao", "fiscal_certificado_tentativas"]) {
    assert(!l.ordem.includes(t), `titular leu ${t}`);
  }
});
