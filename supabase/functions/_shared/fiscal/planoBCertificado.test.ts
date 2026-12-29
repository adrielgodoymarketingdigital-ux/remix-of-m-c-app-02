// deno test supabase/functions/_shared/fiscal/planoBCertificado.test.ts
// Fiscal 7 (C): 403 no certificado com a chave da empresa -> UMA repetição com a da
// titular. Adaptadores REAIS, só a rede é falsa. Valores FALSOS.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { criarHandler as hEnviar } from "../../fiscal-certificado-enviar/enviarCertificado.ts";
import { criarHandler as hStatus } from "../../fiscal-status-sincronizar/sincronizarStatus.ts";
import { CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, CONFIG_ID, type Linha, montarDeps, postJson, segredoCifrado } from "../testes/fiscalFake.ts";
import { configNfse } from "../testes/nfseFake.ts";
import { CHAVE_REAL, CHAVE_TITULAR_PROD, lojaEmProducao } from "../testes/producaoFake.ts";
import { LOG_PLANO_B } from "./chaveCertificado.ts";
import { ErroProvedor } from "./provedor.ts";
import { criarSpedy } from "./spedy.ts";
import { criarSpedyEmpresaProducao } from "./spedyEmpresaProducao.ts";
import { criarSpedyLeituraEmpresa } from "./spedyNfse.ts";

const EMPRESA = "chave-empresa-plano-b";
const TITULAR = "chave-titular-plano-b";
const PFX = { nome: "certificado.pfx", bytes: new Uint8Array([1, 2, 3]) };
const LISTA = [{ kind: "own", isDefault: true, isActive: true, expirationAt: "2028-01-01T12:00:00Z", holderFederalTaxNumber: "98765432000198" }];

/** Cada chave responde com o status pedido; 200 devolve a lista de certificados. */
function rede(status: Record<string, number>) {
  const chamadas: { metodo: string; url: string; chave: string; senha: unknown; tamanho: number }[] = [];
  const fn = ((url: string, init: RequestInit = {}) => {
    const chave = new Headers(init.headers).get("X-Api-Key") ?? "";
    const form = init.body instanceof FormData ? init.body : null;
    chamadas.push({ metodo: init.method ?? "GET", url: new URL(url).pathname, chave, senha: form?.get("password") ?? null, tamanho: (form?.get("certificateFile") as File | null)?.size ?? 0 });
    const s = status[chave] ?? 200;
    return Promise.resolve(new Response(JSON.stringify(s === 200 ? LISTA : { message: "senha inválida" }), { status: s }));
  }) as typeof fetch;
  return { fn, chamadas };
}

for (const [nome, criar] of [["sandbox", criarSpedy], ["produção", criarSpedyEmpresaProducao]] as const) {
  Deno.test(`${nome}: 403 com a chave da empresa -> repete uma vez com a titular, mesmo arquivo e mesma empresa`, async () => {
    const r = rede({ [EMPRESA]: 403 });
    const logs: string[] = [];
    const s = criar({ fetch: r.fn, chaveTitular: TITULAR, log: (p) => logs.push(p) });
    await s.enviarCertificado("emp-1", EMPRESA, PFX, "senha-falsa");
    const envio = { metodo: "POST", url: "/v1/companies/emp-1/certificates", senha: "senha-falsa", tamanho: 3 };
    assertEquals(r.chamadas, [{ ...envio, chave: EMPRESA }, { ...envio, chave: TITULAR }]);
    assertEquals(logs, [LOG_PLANO_B]);
    assertEquals(LOG_PLANO_B, "certificado: 403 com chave da empresa, repetido com chave do titular");
    // A leitura do certificado, sem a qual a ativação não termina, segue a mesma regra.
    assertEquals((await s.lerEmpresa("emp-1", EMPRESA)).certificado?.validade, "2028-01-01");
    assertEquals(r.chamadas.slice(2).map((c) => [c.metodo, c.chave]), [["GET", EMPRESA], ["GET", TITULAR]]);
  });

  Deno.test(`${nome}: 403 duas vezes -> erro normal, sem terceira tentativa`, async () => {
    const r = rede({ [EMPRESA]: 403, [TITULAR]: 403 });
    const e = await assertRejects(() => criar({ fetch: r.fn, chaveTitular: TITULAR }).enviarCertificado("emp-1", EMPRESA, PFX, "x"), ErroProvedor);
    assertEquals([e.motivo, e.status, r.chamadas.length], ["chave_invalida", 403, 2]);
  });

  Deno.test(`${nome}: 400, 401, 404, 429 e 500 -> sem repetição; sucesso -> uma chamada só`, async () => {
    for (const s of [400, 401, 404, 429, 500]) {
      const r = rede({ [EMPRESA]: s });
      const logs: string[] = [];
      await assertRejects(() => criar({ fetch: r.fn, chaveTitular: TITULAR, log: (p) => logs.push(p) }).enviarCertificado("emp-1", EMPRESA, PFX, "x"), ErroProvedor);
      assertEquals([s, r.chamadas.length, logs.length], [s, 1, 0]);
    }
    const ok = rede({});
    await criar({ fetch: ok.fn, chaveTitular: TITULAR }).enviarCertificado("emp-1", EMPRESA, PFX, "x");
    assertEquals(ok.chamadas.map((c) => c.chave), [EMPRESA]);
  });

  Deno.test(`${nome}: rede fora, titular ausente ou a própria titular -> sem repetição`, async () => {
    let n = 0;
    const cai = (() => (n++, Promise.reject(new TypeError("rede")))) as unknown as typeof fetch;
    await assertRejects(() => criar({ fetch: cai, chaveTitular: TITULAR }).enviarCertificado("emp-1", EMPRESA, PFX, "x"), ErroProvedor);
    assertEquals(n, 1);
    for (const [chaveTitular, chave] of [["", EMPRESA], [TITULAR, TITULAR]]) {
      const r = rede({ [chave]: 403 });
      await assertRejects(() => criar({ fetch: r.fn, chaveTitular }).enviarCertificado("emp-1", chave, PFX, "x"), ErroProvedor);
      assertEquals(r.chamadas.length, 1);
    }
  });
}

Deno.test("fiscal-certificado-enviar: 403 e depois sucesso; a resposta não diz qual chave valeu e nada vaza", async () => {
  const montar = async (status: Record<string, number>) => {
    const tabelas: Record<string, Linha[]> = {
      fiscal_config: [configNfse({ certificado_status: "nao_enviado", certificado_validade: null })],
      fiscal_segredos: [{ id: "s1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() }],
    };
    const r = rede(status);
    const logs: string[] = [];
    const log = (p: string, d?: unknown) => void logs.push(p + JSON.stringify(d ?? ""));
    const { deps } = montarDeps(tabelas, criarSpedy({ fetch: r.fn, chaveTitular: CHAVE_TITULAR_FALSA, log }), { log });
    const form = new FormData();
    form.append("certificado", new File([new Uint8Array([1, 2])], "loja.pfx"));
    form.append("senha", "senha-secreta-x");
    const resp = await hEnviar(deps)(new Request("http://local", { method: "POST", headers: { Authorization: "Bearer token-admin" }, body: form }));
    return { status: resp.status, texto: await resp.text(), r, logs };
  };
  const b = await montar({ [CHAVE_EMPRESA_FALSA]: 403 });
  const normal = await montar({});
  assertEquals(b.status, 200);
  assertEquals(b.texto, normal.texto);
  assertEquals([b.r.chamadas.length, normal.r.chamadas.length], [4, 2]);
  assert(b.logs.some((l) => l.startsWith(LOG_PLANO_B)));
  assert(!normal.logs.some((l) => l.startsWith(LOG_PLANO_B)));
  for (const s of [CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, "senha-secreta-x", "98765432000198"]) assert(!(b.logs.join() + b.texto).includes(s), "vazou");
  const nada = await montar({ [CHAVE_EMPRESA_FALSA]: 403, [CHAVE_TITULAR_FALSA]: 403 });
  assertEquals([nada.status, nada.r.chamadas.length], [502, 2]);
});

Deno.test("fiscal-status-sincronizar em produção: loja repete no 403; 500 não repete", async () => {
  for (const [status, esperado, chaves] of [[403, 200, [CHAVE_REAL, CHAVE_TITULAR_PROD]], [500, 502, [CHAVE_REAL]]] as const) {
    const l = await lojaEmProducao();
    const r = rede({ [CHAVE_REAL]: status });
    l.deps.producao!.empresa = criarSpedyLeituraEmpresa({ fetch: r.fn, ambiente: "producao" });
    assertEquals((await hStatus(l.deps)(postJson("token-dono"))).status, esperado);
    assertEquals(r.chamadas.map((c) => c.chave), [...chaves]);
    if (status === 403) assertEquals(l.tabelas.fiscal_empresas_producao[0].certificado_validade, "2028-01-01");
  }
});
