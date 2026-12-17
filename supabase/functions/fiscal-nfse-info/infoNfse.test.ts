// deno test supabase/functions/fiscal-nfse-info/
import { assert, assertEquals } from "jsr:@std/assert@1";
import { CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, postJson } from "../_shared/testes/fiscalFake.ts";
import { MSG as MSG_ACESSO } from "../_shared/fiscal/acesso.ts";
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

Deno.test("não admin e produção: recusados", async () => {
  const { handler } = await montar();
  assertEquals((await handler(postJson("token-lojista"))).status, 403);
  const prod = await montar({ ambiente: "producao" });
  assertEquals((await prod.handler(postJson("token-admin"))).status, 403);
});
