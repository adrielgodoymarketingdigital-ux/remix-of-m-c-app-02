// deno test --allow-all supabase/functions/fiscal-producao-ativar/ativar.test.ts
// Banco em memória. As funções SQL reais: scripts/testes-fiscal/ativacao-d3b-fluxo.test.ts.
import { assertEquals } from "jsr:@std/assert@1";
import type { StatusDonoFiscal } from "../_shared/fiscal/acesso.ts";
import { rodarCenarios } from "../_shared/testes/ativacaoCenarios.ts";
import { lojaEmMemoria, pedido } from "../_shared/testes/ativacaoFake.ts";
import { criarHandler } from "./ativar.ts";

rodarCenarios("memória", lojaEmMemoria);

// Plano vencido ou loja bloqueada (fiscal_acesso_dono = nao_liberado): só RENOVA empresa já ativa.
Deno.test("sem acesso ao fiscal: renova o certificado da empresa ativa, nunca ativa uma nova", async () => {
  const l = await lojaEmMemoria();
  const com = (status: StatusDonoFiscal, extra = {}) => criarHandler({ ...l.deps, acessoDono: () => Promise.resolve(status), ...extra });
  assertEquals((await com("nao_liberado")(pedido())).status, 403);
  assertEquals([l.spedy.criadas(), await l.vagas()], [0, 1]);

  assertEquals((await com("liberado")(pedido())).status, 200);
  assertEquals(await l.ambiente(), "producao");
  const r = await com("nao_liberado")(pedido());
  assertEquals([r.status, (await r.json()).renovado], [200, true]);
  assertEquals((await com("liberado", { ativacaoDesligada: () => true })(pedido())).status, 200, "fiscal desligado também renova");
  for (const s of ["funcionario", "gerente"] as const) assertEquals((await com(s)(pedido())).status, 403, s);
  assertEquals((await com("nao_liberado", { acessoDono: () => Promise.reject(new Error("fora")) })(pedido())).status, 503);
  assertEquals((await com("nao_liberado")(pedido({ token: "x" }))).status, 401);
  assertEquals(l.spedy.criadas(), 1);
});
