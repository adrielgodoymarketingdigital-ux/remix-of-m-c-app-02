// deno test supabase/functions/_shared/fiscal/nfseTitular.test.ts
// NFS-e (fase 4.1) com a loja vinculada à empresa TITULAR do emissor (marcador
// "titular:v1" em fiscal_segredos): emitir, consultar e info. Sem rede; valores FALSOS.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { MARCADOR_TITULAR, MSG } from "./acesso.ts";
import {
  ADMIN,
  CHAVE_EMPRESA_FALSA,
  CHAVE_TITULAR_FALSA,
  CONFIG_ID,
  type Linha,
  postJson,
  TITULAR_ID_FALSO,
} from "../testes/fiscalFake.ts";
import { montarDepsNfse, OS_ID, provedorNfseFake, tabelasNfse } from "../testes/nfseFake.ts";
import { criarHandler as handlerEmitir } from "../../fiscal-nfse-emitir/emitirNfse.ts";
import { criarHandler as handlerConsultar } from "../../fiscal-nfse-consultar/consultarNfse.ts";
import { criarHandler as handlerInfo } from "../../fiscal-nfse-info/infoNfse.ts";

const NOTA_ID = "bbbbbbbb-0000-4000-8000-000000000009";

type Extra = NonNullable<Parameters<typeof montarDepsNfse>[2]>;

/** Loja com o marcador da titular; spedy_company_id = id da titular, salvo se `companyId` vier. */
async function montar(companyId = TITULAR_ID_FALSO, extra: Extra = {}) {
  const tabelas = await tabelasNfse({
    config: { spedy_company_id: companyId },
    notas: [{
      id: NOTA_ID,
      user_id: ADMIN,
      tipo: "nfse",
      origem: "os",
      origem_id: OS_ID,
      status: "processando",
      tentativa: 1,
      spedy_id: "nf-spedy-1",
      payload_enviado: { receiver: { tipoDocumento: "cpf" } },
      xml_url: null,
      pdf_url: null,
      emitida_em: null,
      created_at: "2026-12-16T14:59:00.000Z",
    }],
  });
  tabelas.fiscal_segredos = [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR }];
  const p = provedorNfseFake();
  const { deps, logs } = montarDepsNfse(tabelas, p.provedor, extra);
  return { tabelas, p, logs, deps };
}

const chamar = {
  emitir: (deps: Awaited<ReturnType<typeof montar>>["deps"]) => handlerEmitir(deps)(postJson("token-admin", { ordem_servico_id: OS_ID })),
  consultar: (deps: Awaited<ReturnType<typeof montar>>["deps"]) => handlerConsultar(deps)(postJson("token-admin", { nota_id: NOTA_ID })),
  info: (deps: Awaited<ReturnType<typeof montar>>["deps"]) => handlerInfo(deps)(postJson("token-admin")),
};

/** Nenhuma chave (titular ou de empresa) no banco, no log nem na resposta. */
function semChave(tabelas: Record<string, Linha[]>, logs: string[], resposta: string) {
  const tudo = JSON.stringify(tabelas) + logs.join("\n") + resposta;
  for (const chave of [CHAVE_TITULAR_FALSA, CHAVE_EMPRESA_FALSA]) assert(!tudo.includes(chave), `vazou: ${chave}`);
}

Deno.test("titular: emitir lê settings e envia a nota com a chave do secret da titular", async () => {
  const { tabelas, p, logs, deps } = await montar();
  tabelas.notas_fiscais = [];
  const r = await chamar.emitir(deps);
  const texto = await r.text();
  assertEquals(r.status, 200, texto);
  assertEquals(p.chamadas.find((c) => c.metodo === "lerConfigNfse")!.args, [TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
  assertEquals(p.chamadas.find((c) => c.metodo === "emitir")!.args[0], CHAVE_TITULAR_FALSA);
  assertEquals(tabelas.notas_fiscais.length, 1);
  semChave(tabelas, logs, texto);
});

Deno.test("titular: consultar usa a chave do secret da titular e guarda XML/PDF", async () => {
  const { tabelas, p, logs, deps } = await montar();
  const r = await chamar.consultar(deps);
  const texto = await r.text();
  assertEquals(r.status, 200, texto);
  assertEquals(p.chamadas.find((c) => c.metodo === "consultar")!.args, [CHAVE_TITULAR_FALSA, "nf-spedy-1"]);
  assertEquals(tabelas.notas_fiscais[0].status, "autorizada");
  semChave(tabelas, logs, texto);
});

Deno.test("titular: info devolve série e número lidos com a chave do secret da titular", async () => {
  const { tabelas, p, logs, deps } = await montar();
  const r = await chamar.info(deps);
  const texto = await r.text();
  assertEquals(r.status, 200, texto);
  assertEquals(JSON.parse(texto).empresa, { ambiente: "development", metodoEmissao: "annfs", serie: "1", proximoNumero: 15 });
  assertEquals(p.chamadas.find((c) => c.metodo === "lerConfigNfse")!.args, [TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
  semChave(tabelas, logs, texto);
});

Deno.test("titular: marcador em loja que não é a titular -> 409 nas três, sem chamar o emissor com chave", async () => {
  for (const [nome, fn] of Object.entries(chamar)) {
    const { tabelas, p, logs, deps } = await montar("emp-falsa-1");
    const notasAntes = JSON.stringify(tabelas.notas_fiscais);
    const r = await fn(deps);
    const texto = await r.text();
    assertEquals([r.status, JSON.parse(texto).error], [409, MSG.titularInconsistente], nome);
    for (const m of ["lerConfigNfse", "emitir", "consultar", "buscarPorIntegracao", "baixarXml", "baixarPdf"]) {
      assertEquals(p.quantas(m), 0, `${nome}: ${m}`);
    }
    assertEquals(JSON.stringify(tabelas.notas_fiscais), notasAntes, nome);
    semChave(tabelas, logs, texto);
  }
});

Deno.test("titular: sem o secret da titular (chave ou id) -> 500 nas três, sem chamar o emissor com chave", async () => {
  const faltas: Extra[] = [{ chaveTitular: () => "" }, { titularId: () => "" }, { chaveTitular: () => "  " }];
  for (const extra of faltas) {
    for (const [nome, fn] of Object.entries(chamar)) {
      const { tabelas, p, deps } = await montar(TITULAR_ID_FALSO, extra);
      const notasAntes = JSON.stringify(tabelas.notas_fiscais);
      const r = await fn(deps);
      assertEquals([r.status, (await r.json()).error], [500, MSG.titularNaoConfigurada], `${nome} ${JSON.stringify(Object.keys(extra))}`);
      for (const m of ["lerConfigNfse", "emitir", "consultar", "buscarPorIntegracao"]) assertEquals(p.quantas(m), 0, `${nome}: ${m}`);
      assertEquals(JSON.stringify(tabelas.notas_fiscais), notasAntes, nome);
    }
  }
});
