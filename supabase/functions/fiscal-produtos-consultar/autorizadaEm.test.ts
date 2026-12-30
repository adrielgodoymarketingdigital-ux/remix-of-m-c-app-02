// deno test supabase/functions/fiscal-produtos-consultar/autorizadaEm.test.ts
// Nota de produtos: authorization.date -> autorizada_em, pelo adaptador REAL e a Spedy em memória.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { postJson } from "../_shared/testes/fiscalFake.ts";
import { loja5c, OS } from "../_shared/testes/produtosFake.ts";
import { criarHandler as emitirHandler } from "../fiscal-produtos-emitir/emitirProdutos.ts";
import { criarHandler } from "./consultarProdutos.ts";

async function consultar(date: string | undefined, coluna = true) {
  const l = await loja5c();
  await emitirHandler(l.deps)(postJson("token-dono", { ordem_servico_id: OS }));
  const nota = l.tabelas.notas_fiscais[0];
  if (coluna) nota.autorizada_em = null;
  l.spedy.autorizar({ authorization: { protocol: "p", date } });
  const r = await criarHandler(l.deps)(postJson("token-dono", { nota_id: nota.id }));
  assertEquals([r.status, nota.status, nota.emitida_em], [200, "autorizada", "2027-01-04T15:00:00.000Z"]);
  return nota;
}

Deno.test("com fuso grava a hora real; sem fuso ou sem data fica NULL; emitida_em não muda", async () => {
  assertEquals((await consultar("2027-01-04T11:40:00-03:00")).autorizada_em, "2027-01-04T14:40:00.000Z");
  assertEquals((await consultar("2027-01-04T14:40:00Z")).autorizada_em, "2027-01-04T14:40:00.000Z");
  assertEquals((await consultar("2027-01-04T11:40:00")).autorizada_em, null);
  assertEquals((await consultar(undefined)).autorizada_em, null);
});

Deno.test("sem a coluna (SQL ainda não aplicado): autoriza igual a antes, sem gravar nela", async () => {
  assert(!("autorizada_em" in await consultar("2027-01-04T11:40:00-03:00", false)));
});
