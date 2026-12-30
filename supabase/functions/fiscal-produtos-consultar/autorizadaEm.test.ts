// deno test supabase/functions/fiscal-produtos-consultar/autorizadaEm.test.ts
// Nota de produtos: authorization.date -> autorizada_em, pelo adaptador REAL e a Spedy em memória.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { DONO_LIBERADO, postJson } from "../_shared/testes/fiscalFake.ts";
import { loja5c, OS } from "../_shared/testes/produtosFake.ts";
import { lojaProdutosReal } from "../_shared/testes/produtosProducaoFake.ts";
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

Deno.test("com fuso ou sem fuso (Brasília) grava a hora real; inválida, futura ou sem data fica NULL; emitida_em não muda", async () => {
  assertEquals((await consultar("2027-01-04T11:40:00-03:00")).autorizada_em, "2027-01-04T14:40:00.000Z");
  assertEquals((await consultar("2027-01-04T14:40:00Z")).autorizada_em, "2027-01-04T14:40:00.000Z");
  assertEquals((await consultar("2027-01-04T11:40:00")).autorizada_em, "2027-01-04T14:40:00.000Z");
  assertEquals((await consultar("2027-01-03T23:50:00")).autorizada_em, "2027-01-04T02:50:00.000Z");
  for (const v of ["2027-02-31T11:40:00", "ontem", "2027-01-04T12:00:01", "2027-01-05T11:40:00-03:00"]) {
    assertEquals((await consultar(v)).autorizada_em, null, v);
  }
  assertEquals((await consultar(undefined)).autorizada_em, null);
});

Deno.test("sem a coluna (SQL ainda não aplicado): autoriza igual a antes, sem gravar nela", async () => {
  assert(!("autorizada_em" in await consultar("2027-01-04T11:40:00-03:00", false)));
});

/** Nota já autorizada e com XML/PDF, de antes desta regra: autorizada_em NULL. */
const antiga = (tipo: string, ambiente: string) => ({
  id: "eeeeeeee-0000-4000-8000-0000000000f1", user_id: DONO_LIBERADO, origem: "os", origem_id: OS, tipo, ambiente, status: "autorizada", spedy_id: "n-antiga",
  numero: "41", xml_url: "u/n.xml", pdf_url: "u/n.pdf", emitida_em: "2027-01-02T12:00:00.000Z", autorizada_em: null, motivo_cancelamento: null, created_at: "2027-01-02T12:00:00Z",
});
const noEmissor = (tipo: string, environmentType: string) => ({
  id: "n-antiga", recurso: tipo === "nfe" ? "product-invoices" : "consumer-invoices", status: "authorized", environmentType, number: 41, authorization: { protocol: "p", date: "2027-01-02T08:59:00" },
});

Deno.test("nota real antiga com NULL: a primeira reconsulta preenche, e a seguinte não troca (NFC-e e NF-e)", async () => {
  for (const tipo of ["nfce", "nfe"]) {
    const l = await lojaProdutosReal({ notas: [antiga(tipo, "producao")] });
    const real = noEmissor(tipo, "production");
    l.real.notas.push(real);
    const pedir = () => criarHandler(l.deps)(postJson("token-dono", { nota_id: antiga(tipo, "producao").id }));
    const nota = l.tabelas.notas_fiscais[0];
    assertEquals([(await pedir()).status, nota.autorizada_em, nota.emitida_em], [200, "2027-01-02T11:59:00.000Z", "2027-01-02T12:00:00.000Z"], tipo);
    real.authorization.date = "2027-01-02T09:30:00";
    await pedir();
    assertEquals(nota.autorizada_em, "2027-01-02T11:59:00.000Z", tipo);
  }
});

Deno.test("nota de teste antiga e completa: não é reconsultada, segue NULL", async () => {
  const l = await loja5c({ notas: [antiga("nfce", "homologacao")] });
  l.spedy.notas.push(noEmissor("nfce", "development"));
  const r = await criarHandler(l.deps)(postJson("token-dono", { nota_id: antiga("nfce", "homologacao").id }));
  assertEquals([r.status, l.tabelas.notas_fiscais[0].autorizada_em], [200, null]);
});
