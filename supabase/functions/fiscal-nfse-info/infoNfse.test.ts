// deno test supabase/functions/fiscal-nfse-info/
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ADMIN,
  CHAVE_EMPRESA_FALSA,
  CHAVE_TITULAR_FALSA,
  CONFIG_ID,
  postJson,
  TITULAR_ID_FALSO,
} from "../_shared/testes/fiscalFake.ts";
import { MARCADOR_TITULAR, MSG as MSG_ACESSO } from "../_shared/fiscal/acesso.ts";
import { type AcessoProducaoNfse, MSG_NFSE_FLUXO } from "../_shared/fiscal/nfseAcesso.ts";
import { montarDepsNfse, provedorNfseFake, tabelasNfse } from "../_shared/testes/nfseFake.ts";
import { ErroNfse, MSG_NFSE } from "../_shared/fiscal/spedyNfse.ts";
import { criarHandler, MSG_MUNICIPIO_NAO_INTEGRADO } from "./infoNfse.ts";

async function montar(
  config = {},
  roteiro: Parameters<typeof provedorNfseFake>[0] = {},
  extra: Parameters<typeof montarDepsNfse>[2] = {},
) {
  const tabelas = await tabelasNfse({ config });
  const p = provedorNfseFake(roteiro);
  const { deps } = montarDepsNfse(tabelas, p.provedor, extra);
  return { handler: criarHandler(deps), tabelas, p };
}

Deno.test("devolve série, próximo número, ambiente e município; só leitura, chave não vaza", async () => {
  const { handler, tabelas, p } = await montar();
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  const texto = await r.text();
  assert(!texto.includes(CHAVE_EMPRESA_FALSA));
  assert(!texto.includes(CHAVE_TITULAR_FALSA));
  const corpo = JSON.parse(texto);
  assertEquals(corpo.empresa, { ambiente: "development", metodoEmissao: "annfs", serie: "1", proximoNumero: 15 });
  assertEquals(corpo.municipio.provedores[0].codigo, "nacional");
  assertEquals(p.chamadas.map((c) => c.metodo), ["lerConfigNfse", "lerMunicipio"]);
  // Settings da empresa: sempre com a chave TITULAR (a da empresa leva 403 em /companies).
  assertEquals(p.chamadas[0].args, ["emp-falsa-1", CHAVE_TITULAR_FALSA]);
  assertEquals(tabelas.notas_fiscais.length, 0);
});

Deno.test("sem o secret da chave titular: 500 sem chamar o emissor", async () => {
  for (const vazio of ["", "   "]) {
    const { handler, p } = await montar({}, {}, { chaveTitular: () => vazio });
    const r = await handler(postJson("token-admin"));
    assertEquals([r.status, (await r.json()).error], [500, MSG_ACESSO.titularNaoConfigurada]);
    assertEquals(p.quantas("lerConfigNfse"), 0);
  }
});

Deno.test("não conectada não chama o emissor para a empresa; falhas viram aviso, não erro", async () => {
  const semConexao = await montar({ spedy_company_id: null });
  const c1 = await (await semConexao.handler(postJson("token-admin"))).json();
  assertEquals(c1.empresa, null);
  assertEquals(semConexao.p.quantas("lerConfigNfse"), 0);

  const falhas = await montar({}, { config: new ErroNfse("chave_invalida", MSG_NFSE.chave_invalida, false, 403), municipio: null });
  const r = await falhas.handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  const c2 = await r.json();
  assertEquals([c2.erros.empresa, c2.erros.municipio], [MSG_NFSE.chave_invalida, MSG_MUNICIPIO_NAO_INTEGRADO]);
});

Deno.test("não admin: recusado sem chamar o emissor", async () => {
  const { handler, p } = await montar();
  assertEquals((await handler(postJson("token-lojista"))).status, 403);
  assertEquals(p.chamadas.length, 0);
});

// ---------------------------------------------------------------------------
// Config da matriz em PRODUÇÃO (só leitura no emissor)
// ---------------------------------------------------------------------------

const CHAVE_PROD_FALSA = "chave-prod-falsa-7777";
const PROD_TITULAR_ID = "titular-prod-falsa-1";

async function montarProducao(op: {
  ambiente?: "homologacao" | "producao";
  companyId?: string | null;
  segredo?: string;
  producao?: Partial<AcessoProducaoNfse> | null;
  prod?: Parameters<typeof provedorNfseFake>[0];
} = {}) {
  const ambiente = op.ambiente ?? "producao";
  const tabelas = await tabelasNfse({
    config: {
      ambiente,
      spedy_company_id: op.companyId === undefined ? (ambiente === "producao" ? PROD_TITULAR_ID : TITULAR_ID_FALSO) : op.companyId,
    },
  });
  tabelas.fiscal_segredos = [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: op.segredo ?? MARCADOR_TITULAR }];
  const sandbox = provedorNfseFake();
  const prod = provedorNfseFake(op.prod ?? { config: { ambiente: "production", metodoEmissao: "annfs", serie: "1", proximoNumero: 7 } });
  const producao: AcessoProducaoNfse | undefined = op.producao === null ? undefined : {
    nfse: prod.provedor,
    chaveTitular: () => CHAVE_PROD_FALSA,
    titularId: () => PROD_TITULAR_ID,
    usuariosLiberados: () => `outro-user, ${ADMIN}`,
    ...op.producao,
  };
  const { deps, logs } = montarDepsNfse(tabelas, sandbox.provedor, { producao });
  return { handler: criarHandler(deps), tabelas, sandbox, prod, logs };
}

Deno.test("produção liberada: lê settings e município na PRODUÇÃO com a chave/id da titular de produção; sandbox nunca chamado", async () => {
  const m = await montarProducao();
  const r = await m.handler(postJson("token-admin"));
  const texto = await r.text();
  assertEquals(r.status, 200, texto);
  for (const segredo of [CHAVE_PROD_FALSA, CHAVE_TITULAR_FALSA, CHAVE_EMPRESA_FALSA]) {
    assert(!texto.includes(segredo));
    assert(!m.logs.join("\n").includes(segredo));
  }
  const corpo = JSON.parse(texto);
  assertEquals(corpo.empresa, { ambiente: "production", metodoEmissao: "annfs", serie: "1", proximoNumero: 7 });
  assertEquals(m.sandbox.chamadas.length, 0);
  assertEquals(m.prod.chamadas.map((c) => c.metodo), ["lerConfigNfse", "lerMunicipio"]);
  assertEquals(m.prod.chamadas[0].args, [PROD_TITULAR_ID, CHAVE_PROD_FALSA]);
  // Só leitura: nada gravado em notas nem eventos.
  assertEquals([m.tabelas.notas_fiscais.length, m.tabelas.notas_fiscais_eventos.length], [0, 0]);
});

Deno.test("produção sem liberação (fora da lista, lista vazia, sem acesso de produção): 409 producao_nao_liberada, nada chamado", async () => {
  for (const producao of [{ usuariosLiberados: () => "outro-user" }, { usuariosLiberados: () => "" }, null]) {
    const m = await montarProducao({ producao });
    const r = await m.handler(postJson("token-admin"));
    const corpo = await r.json();
    assertEquals([r.status, corpo.motivo, corpo.error], [409, "producao_nao_liberada", MSG_NFSE_FLUXO.producaoNaoLiberada]);
    assertEquals([m.sandbox.chamadas.length, m.prod.chamadas.length], [0, 0]);
  }
});

Deno.test("produção liberada sem secrets de produção: 500 producao_nao_configurada, nada chamado", async () => {
  for (const producao of [{ chaveTitular: () => "" }, { titularId: () => " " }]) {
    const m = await montarProducao({ producao });
    const r = await m.handler(postJson("token-admin"));
    assertEquals([r.status, (await r.json()).motivo], [500, "producao_nao_configurada"]);
    assertEquals([m.sandbox.chamadas.length, m.prod.chamadas.length], [0, 0]);
  }
});

Deno.test("produção: só modo titular de produção (chave cifrada do sandbox ou titular do sandbox: 409, nada chamado)", async () => {
  const cifrada = await montarProducao({ segredo: "v1:cifrado-qualquer" });
  const r1 = await cifrada.handler(postJson("token-admin"));
  assertEquals([r1.status, (await r1.json()).motivo], [409, "producao_so_titular"]);
  assertEquals([cifrada.sandbox.chamadas.length, cifrada.prod.chamadas.length], [0, 0]);
  const titularSandbox = await montarProducao({ companyId: TITULAR_ID_FALSO });
  assertEquals((await titularSandbox.handler(postJson("token-admin"))).status, 409);
  assertEquals([titularSandbox.sandbox.chamadas.length, titularSandbox.prod.chamadas.length], [0, 0]);
});

Deno.test("produção não conectada: liberação exigida; sem empresa, só o município (na produção)", async () => {
  const m = await montarProducao({ companyId: null });
  const r = await m.handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).empresa, null);
  assertEquals(m.prod.chamadas.map((c) => c.metodo), ["lerMunicipio"]);
  assertEquals(m.sandbox.chamadas.length, 0);
});

Deno.test("homologação com acesso de produção presente e usuário liberado: igual a antes (só sandbox)", async () => {
  const m = await montarProducao({ ambiente: "homologacao" });
  const r = await m.handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  assertEquals(m.prod.chamadas.length, 0);
  assertEquals(m.sandbox.chamadas[0].args, [TITULAR_ID_FALSO, CHAVE_TITULAR_FALSA]);
});

Deno.test("ambiente desconhecido na config: recusado sem chamar nenhum emissor", async () => {
  const m = await montarProducao({ ambiente: "production" as "producao" });
  assertEquals((await m.handler(postJson("token-admin"))).status, 403);
  assertEquals([m.sandbox.chamadas.length, m.prod.chamadas.length], [0, 0]);
});
