// deno test supabase/functions/_shared/fiscal/configurarNfse.test.ts
// NFS-e automática do SANDBOX: só dono, nunca titular/admin, nunca "production".
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { blocoNfseSandbox, configurarNfseSandbox } from "./configurarNfse.ts";
import { ErroProvedor } from "./provedor.ts";
import { SPEDY_SANDBOX_URL } from "./spedy.ts";
import { configMatriz, DONO_LIBERADO, lojaMatriz, montarDeps, postJson, provedorFake } from "../testes/fiscalFake.ts";
import { criarHandler, type Dependencias } from "../../fiscal-empresa-criar/criarEmpresa.ts";

const NASCE = { environmentType: "simulation", issueType: "normal", series: null, nextNumber: null, userName: null, sendCityTaxNumber: "no", inbound: { enabled: false } };

function rede(settings: unknown, statusPut = 200) {
  const chamadas: { metodo?: string; url: string; chave: string | null; corpo: unknown }[] = [];
  const fn = ((url: string, init?: RequestInit) => {
    chamadas.push({ metodo: init?.method, url, chave: new Headers(init?.headers).get("X-Api-Key"), corpo: init?.body ? JSON.parse(String(init.body)) : null });
    return Promise.resolve(new Response(JSON.stringify(settings), { status: init?.method === "PUT" ? statusPut : 200 }));
  }) as typeof fetch;
  return { fn, chamadas };
}
const op = (fn: typeof fetch) => ({ fetch: fn, chaveTitular: "titular-sandbox-falsa", titularId: "tit-1" });

Deno.test("empresa nova (simulation): GET e PUT no SANDBOX com a chave titular; só o bloco da NFS-e, sem perder campos", async () => {
  for (const settings of [{ serviceInvoice: NASCE, productInvoice: { series: "9" } }, { result: { serviceInvoice: NASCE } }]) {
    const r = rede(settings);
    assertEquals(await configurarNfseSandbox(op(r.fn), "emp-1"), "configurada");
    const url = `${SPEDY_SANDBOX_URL}/companies/emp-1/settings`;
    assertEquals(r.chamadas, [
      { metodo: "GET", url, chave: "titular-sandbox-falsa", corpo: null },
      { metodo: "PUT", url, chave: "titular-sandbox-falsa", corpo: { serviceInvoice: { ...NASCE, environmentType: "development", issueType: "annfs", series: "1", nextNumber: 1 } } },
    ]);
  }
});

Deno.test("série e número já preenchidos ficam; tudo certo não grava; 'production' no sandbox é corrigido, nunca mantido", async () => {
  assertEquals(blocoNfseSandbox({ environmentType: "simulation", issueType: "annfs", series: "7", nextNumber: 42 }),
    { environmentType: "development", issueType: "annfs", series: "7", nextNumber: 42 });
  assertEquals(blocoNfseSandbox({ environmentType: "production", issueType: "annfs", series: "1", nextNumber: 1 })!.environmentType, "development");
  assertEquals(blocoNfseSandbox(null), { environmentType: "development", issueType: "annfs", series: "1", nextNumber: 1 });
  const r = rede({ serviceInvoice: { environmentType: "development", issueType: "annfs", series: "1", nextNumber: 15 } });
  assertEquals(await configurarNfseSandbox(op(r.fn), "emp-1"), "ja_configurada");
  assertEquals(r.chamadas.map((c) => c.metodo), ["GET"]);
});

Deno.test("titular, sem id da titular, sem chave ou resposta estranha: recusa sem gravar", async () => {
  const r = rede({});
  await assertRejects(() => configurarNfseSandbox(op(r.fn), "tit-1"), ErroProvedor);
  await assertRejects(() => configurarNfseSandbox({ ...op(r.fn), titularId: " " }, "emp-1"), ErroProvedor);
  await assertRejects(() => configurarNfseSandbox({ ...op(r.fn), chaveTitular: "" }, "emp-1"), ErroProvedor);
  assertEquals(r.chamadas.length, 0);
  const e = rede([]);
  await assertRejects(() => configurarNfseSandbox(op(e.fn), "emp-1"), ErroProvedor);
  assertEquals(e.chamadas.length, 1);
});

function conectar(dono: boolean, configurarNfse: Dependencias["configurarNfse"], cfg = {}) {
  const uid = dono ? { user_id: DONO_LIBERADO } : {};
  const tabelas = { fiscal_config: [configMatriz({ ...uid, ...cfg })], configuracoes_loja: [lojaMatriz(uid)], fiscal_segredos: [] };
  const { deps, logs } = montarDeps(tabelas, provedorFake().provedor);
  return { r: criarHandler({ ...deps, configurarNfse })(postJson(dono ? "token-dono" : "token-admin")), tabelas, logs };
}

Deno.test("conectar: dono configura a empresa DELE depois de gravar o vínculo; de novo (já conectada) tenta outra vez", async () => {
  const ids: string[] = [];
  let vinculo: unknown;
  const c = conectar(true, (id) => (ids.push(id), (vinculo = c.tabelas.fiscal_config[0].spedy_company_id), Promise.resolve()));
  const corpo = await (await c.r).json();
  assertEquals([ids, vinculo, corpo.nfseConfigurada], [["emp-falsa-1"], "emp-falsa-1", true]);
  const d = conectar(true, (id) => (ids.push(id), Promise.resolve()), { spedy_company_id: "emp-ja" });
  assertEquals((await (await d.r).json()).jaConectada, true);
  assertEquals(ids, ["emp-falsa-1", "emp-ja"]);
});

Deno.test("conectar: falha na configuração não derruba a conexão; log sem detalhe do erro", async () => {
  const c = conectar(true, () => Promise.reject(new Error("detalhe-interno")));
  const r = await c.r;
  assertEquals([r.status, (await r.json()).nfseConfigurada], [200, false]);
  assertEquals(c.tabelas.fiscal_config[0].spedy_company_id, "emp-falsa-1");
  assert(!c.logs.join().includes("detalhe-interno"));
});

Deno.test("admin/titular: NUNCA configura, e a resposta não ganha campo novo", async () => {
  for (const cfg of [{}, { spedy_company_id: "emp-ja" }]) {
    const c = conectar(false, () => { throw new Error("não era para chamar"); }, cfg);
    const corpo = await (await c.r).json();
    assert(!("nfseConfigurada" in corpo));
  }
});
