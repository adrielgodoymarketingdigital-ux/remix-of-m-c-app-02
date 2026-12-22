// deno test supabase/functions/_shared/fiscal/spedyNfse.test.ts
// Adaptador da Spedy para NFS-e com fetch falso (nenhuma chamada de rede).
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { SPEDY_PRODUCAO_URL, SPEDY_SANDBOX_URL } from "./spedy.ts";
import { cancelamentoEmProcessamento, configDaEmpresa, criarSpedyNfse, ErroNfse, MSG_CANCELAMENTO_RECUSADO, notaDoEmissor } from "./spedyNfse.ts";

type Chamada = { url: string; method?: string; headers: Record<string, string>; body?: string };

function fetchRoteiro(responder: (url: string, init: RequestInit) => Response | Error | Promise<Response>) {
  const chamadas: Chamada[] = [];
  const fn = (async (url: string, init: RequestInit = {}) => {
    chamadas.push({ url, method: init.method, headers: init.headers as Record<string, string>, body: init.body as string | undefined });
    const r = await responder(url, init);
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
  return { fn, chamadas };
}

const jsonResp = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

const notaJson = (extra = {}) => ({
  id: "nf-1",
  integrationId: "os-1",
  status: "authorized",
  environmentType: "development",
  number: 14,
  authorization: { protocol: "prot-9" },
  processingDetail: { status: "success", message: "ok", code: "100" },
  receiver: { name: "Não deve sair daqui", federalTaxNumber: "12345678909" },
  ...extra,
});

Deno.test("só sandbox: toda URL começa pelo host de sandbox; chave no X-Api-Key", async () => {
  const f = fetchRoteiro((url) => (url.includes("/settings") && url.includes("/companies/")
    ? jsonResp({ serviceInvoice: { environmentType: "development", issueType: "annfs", series: "1", nextNumber: 15 } })
    : jsonResp(notaJson())));
  const p = criarSpedyNfse({ fetch: f.fn });
  assertEquals(await p.lerConfigNfse("emp 1", "chave-x"), { ambiente: "development", metodoEmissao: "annfs", serie: "1", proximoNumero: 15 });
  await p.emitir("chave-x", { description: "d", total: { invoiceAmount: 1 } });
  await p.consultar("chave-x", "nf-1");
  for (const c of f.chamadas) {
    assert(c.url.startsWith(SPEDY_SANDBOX_URL), c.url);
    assert(!c.url.startsWith("https://api.spedy"));
    assertEquals(c.headers["X-Api-Key"], "chave-x");
  }
  assertEquals(f.chamadas[0].url, `${SPEDY_SANDBOX_URL}/companies/emp%201/settings`);
  assertEquals([f.chamadas[1].method, f.chamadas[1].url], ["POST", `${SPEDY_SANDBOX_URL}/service-invoices`]);
  assertEquals(JSON.parse(f.chamadas[1].body!), { description: "d", total: { invoiceAmount: 1 } });
});

Deno.test("nota: lê id, status, ambiente, número, protocolo e processingDetail (com ou sem envelope)", () => {
  const n = notaDoEmissor({ result: notaJson() });
  assertEquals(n, { id: "nf-1", status: "authorized", ambiente: "development", numero: "14", protocolo: "prot-9", codigoProcessamento: "100", mensagemProcessamento: "ok" });
  assert(!JSON.stringify(n).includes("12345678909"));
  assertEquals(configDaEmpresa({ serviceInvoice: null }), { ambiente: null, metodoEmissao: null, serie: null, proximoNumero: null });
});

Deno.test("POST: tempo esgotado e 5xx são incertos; 2xx ilegível também; 400 é recusa com detalhe só no erro", async () => {
  const lento = criarSpedyNfse({ fetch: fetchRoteiro((_u, init) => new Promise<Response>((_ok, falha) => init.signal?.addEventListener("abort", () => falha(new DOMException("abortado", "AbortError"))))).fn, tempoLimiteMs: 5 });
  const e1 = await assertRejects(() => lento.emitir("k", {}), ErroNfse);
  assertEquals([e1.motivo, e1.resultadoIncerto], ["tempo_esgotado", true]);

  const fora = criarSpedyNfse({ fetch: fetchRoteiro(() => jsonResp({ message: "erro" }, 503)).fn });
  assertEquals((await assertRejects(() => fora.emitir("k", {}), ErroNfse)).resultadoIncerto, true);

  const ilegivel = criarSpedyNfse({ fetch: fetchRoteiro(() => new Response("<html>", { status: 200 })).fn });
  const e3 = await assertRejects(() => ilegivel.emitir("k", {}), ErroNfse);
  assertEquals([e3.motivo, e3.resultadoIncerto], ["resposta_invalida", true]);

  const recusa = criarSpedyNfse({ fetch: fetchRoteiro(() => jsonResp({ errors: ["nationalTaxationCode invalido"] }, 400)).fn });
  const e4 = await assertRejects(() => recusa.emitir("k", {}), ErroNfse);
  assertEquals([e4.motivo, e4.resultadoIncerto, e4.detalhe], ["validacao", false, "nationalTaxationCode invalido"]);
  assert(!e4.message.includes("invalido"));

  const chave = criarSpedyNfse({ fetch: fetchRoteiro(() => jsonResp({}, 403)).fn });
  assertEquals((await assertRejects(() => chave.emitir("k", {}), ErroNfse)).motivo, "chave_invalida");
  await assertRejects(() => chave.emitir("", {}), ErroNfse);
});

Deno.test("busca por integrationId: filtra pelo valor exato; nenhuma = null; duas = erro", async () => {
  const f = fetchRoteiro(() => jsonResp({ items: [notaJson({ integrationId: "os-1" }), notaJson({ id: "outra", integrationId: "os-10" })] }));
  const p = criarSpedyNfse({ fetch: f.fn });
  assertEquals((await p.buscarPorIntegracao("k", "os-1"))?.id, "nf-1");
  assert(f.chamadas[0].url.includes("integrationId=os-1"));
  assertEquals(await p.buscarPorIntegracao("k", "os-2"), null);
  const dup = criarSpedyNfse({ fetch: fetchRoteiro(() => jsonResp({ items: [notaJson(), notaJson({ id: "nf-2" })] })).fn });
  await assertRejects(() => dup.buscarPorIntegracao("k", "os-1"), ErroNfse);
});

Deno.test("XML/PDF: devolve os bytes como vieram; município 404 = null e sem chave", async () => {
  const f = fetchRoteiro((url) => {
    if (url.endsWith("/pdf")) return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), { status: 200 });
    if (url.endsWith("/xml")) return new Response("<NFSe/>", { status: 200 });
    return new Response("", { status: 404 });
  });
  const p = criarSpedyNfse({ fetch: f.fn });
  assertEquals(new TextDecoder().decode((await p.baixarPdf("k", "nf-1")).bytes), "%PDF");
  assertEquals(new TextDecoder().decode((await p.baixarXml("k", "nf-1")).bytes), "<NFSe/>");
  assertEquals(await p.lerMunicipio("9999999"), null);
  const mun = f.chamadas.at(-1)!;
  assertEquals(mun.url, `${SPEDY_SANDBOX_URL}/service-invoices/cities/9999999/settings`);
  assertEquals("X-Api-Key" in mun.headers, false);
});

Deno.test("município: provedores com regimes, método e autenticação", async () => {
  const f = fetchRoteiro(() => jsonResp({
    code: 3503307, name: "Araras", state: "SP",
    providers: [{ code: "sigissWeb", name: "Sigiss Web", taxRegimes: ["regimeNormal"], issueType: "normal", options: { authentication: "userName" } }],
  }));
  const m = await criarSpedyNfse({ fetch: f.fn }).lerMunicipio("3503307");
  assertEquals(m, {
    codigoIbge: "3503307", nome: "Araras", uf: "SP",
    provedores: [{ codigo: "sigissWeb", nome: "Sigiss Web", regimes: ["regimeNormal"], metodoEmissao: "normal", autenticacao: "userName" }],
  });
});

Deno.test("município em produção com chave: URL de produção e chave no X-Api-Key; sem chave continua sem header", async () => {
  const f = fetchRoteiro(() => jsonResp({ name: "Araras", state: "SP", providers: [] }));
  const p = criarSpedyNfse({ fetch: f.fn, ambiente: "producao" });
  await p.lerMunicipio("3503307", "chave-prod-falsa");
  assertEquals(f.chamadas[0].url, `${SPEDY_PRODUCAO_URL}/service-invoices/cities/3503307/settings`);
  assertEquals(f.chamadas[0].headers["X-Api-Key"], "chave-prod-falsa");
  await p.lerMunicipio("3503307");
  assertEquals("X-Api-Key" in f.chamadas[1].headers, false);
});

Deno.test("cancelar: DELETE /service-invoices/{id} com { reason } no corpo, chave da empresa, URL do ambiente", async () => {
  const f = fetchRoteiro(() => jsonResp(notaJson({ status: "authorized" })));
  const nota = await criarSpedyNfse({ fetch: f.fn }).cancelar("chave-x", "nf 1", "Serviço não realizado pelo cliente");
  assertEquals(nota.status, "authorized");
  const c = f.chamadas[0];
  assertEquals([c.method, c.url], ["DELETE", `${SPEDY_SANDBOX_URL}/service-invoices/nf%201`]);
  assertEquals(JSON.parse(c.body!), { reason: "Serviço não realizado pelo cliente" });
  assertEquals([c.headers["X-Api-Key"], c.headers["Content-Type"]], ["chave-x", "application/json"]);

  const prod = fetchRoteiro(() => jsonResp({ result: notaJson({ status: "canceled", environmentType: "production" }) }));
  const cancelada = await criarSpedyNfse({ fetch: prod.fn, ambiente: "producao" }).cancelar("chave-p", "nf-2", "Motivo de teste bem longo");
  assertEquals(cancelada.status, "canceled");
  assert(prod.chamadas[0].url.startsWith(SPEDY_PRODUCAO_URL));
});

Deno.test("cancelar: 400 vira mensagem de cancelamento em português; texto bruto só em detalhe; SPD002 reconhecido", async () => {
  const f = fetchRoteiro(() => jsonResp({ errors: [{ code: "SPD002", message: "Cancelamento em processamento." }] }, 400));
  const err = await assertRejects(() => criarSpedyNfse({ fetch: f.fn }).cancelar("k", "nf-1", "Motivo de teste bem longo"), ErroNfse);
  assertEquals([err.motivo, err.message, err.status, err.resultadoIncerto], ["validacao", MSG_CANCELAMENTO_RECUSADO, 400, false]);
  assert(!err.message.includes("SPD002"));
  assert(err.detalhe?.includes("Cancelamento em processamento"));
  assert(cancelamentoEmProcessamento(err));

  const fora = fetchRoteiro(() => jsonResp({ message: "Prazo expirado" }, 400));
  const e2 = await assertRejects(() => criarSpedyNfse({ fetch: fora.fn }).cancelar("k", "nf-1", "Motivo de teste bem longo"), ErroNfse);
  assert(!cancelamentoEmProcessamento(e2));
});

Deno.test("cancelar: 403, 429 e 5xx seguem as mensagens gerais; 5xx e rede são incertos", async () => {
  for (const [status, motivo, incerto] of [[403, "chave_invalida", false], [429, "limite", false], [503, "indisponivel", true]] as const) {
    const f = fetchRoteiro(() => jsonResp({}, status));
    const e = await assertRejects(() => criarSpedyNfse({ fetch: f.fn }).cancelar("k", "nf-1", "Motivo de teste bem longo"), ErroNfse);
    assertEquals([e.motivo, e.resultadoIncerto], [motivo, incerto]);
  }
  const rede = fetchRoteiro(() => new TypeError("falha"));
  const e = await assertRejects(() => criarSpedyNfse({ fetch: rede.fn }).cancelar("k", "nf-1", "Motivo de teste bem longo"), ErroNfse);
  assertEquals([e.motivo, e.resultadoIncerto], ["rede", true]);
});
