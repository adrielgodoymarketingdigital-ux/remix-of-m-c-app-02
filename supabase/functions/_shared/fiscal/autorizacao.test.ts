// deno test supabase/functions/_shared/fiscal/autorizacao.test.ts
// Hora real da autorização e recusa do cancelamento por prazo. Nenhuma chamada de rede.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { campoAutorizadaEm, dataComFuso } from "./autorizacao.ts";
import { MSG_PRAZO_ENCERRADO_SEFAZ, recusaDeCancelamento, traduzirRecusaCancelamento } from "./produtos.ts";
import {
  criarSpedyNfse,
  ErroNfse,
  MSG_CANCELAMENTO_RECUSADO,
  MSG_PRAZO_ENCERRADO_MUNICIPIO,
  notaDoEmissor,
  recusaDeCancelamentoNfse,
} from "./spedyNfse.ts";
import { criarSpedyProdutos } from "./spedyProdutos.ts";

Deno.test("dataComFuso: só aceita fuso explícito e devolve UTC", () => {
  for (const [v, esperado] of [
    ["2027-01-04T12:00:00-03:00", "2027-01-04T15:00:00.000Z"],
    ["2027-01-04T12:00:00-0300", "2027-01-04T15:00:00.000Z"],
    ["2027-01-04T15:00:00Z", "2027-01-04T15:00:00.000Z"],
    ["2027-01-04T15:00:00.1234567Z", "2027-01-04T15:00:00.123Z"],
    // Virada do dia: 23:50 em Brasília já é o dia seguinte em UTC.
    ["2027-01-04T23:50:00-03:00", "2027-01-05T02:50:00.000Z"],
    ["2027-01-04T11:00:00-04:00", "2027-01-04T15:00:00.000Z"],
  ]) assertEquals(dataComFuso(v), esperado, v);
  for (const v of ["2027-01-04T12:00:00", "2027-01-04 12:00:00", "2027-01-04", "04/01/2027 12:00", "2027-02-31T12:00:00Z", "2027-01-04T25:00:00Z", "", "x", null, undefined, 1767538800000]) {
    assertEquals(dataComFuso(v), null, String(v));
  }
});

Deno.test("nota do emissor: autorizadaEm só com fuso; sem ele o campo nem aparece", () => {
  const nota = (date?: string) => notaDoEmissor({ id: "1", status: "authorized", authorization: { protocol: "p", date } });
  assertEquals(nota("2027-01-04T12:00:00-03:00").autorizadaEm, "2027-01-04T15:00:00.000Z");
  assert(!("autorizadaEm" in nota("2027-01-04T12:00:00")) && !("autorizadaEm" in nota()));
});

Deno.test("campoAutorizadaEm: sem a coluna, sem hora ou já gravada não grava nada", () => {
  const autorizadaEm = "2027-01-04T15:00:00.000Z";
  assertEquals(campoAutorizadaEm({ autorizada_em: null }, { autorizadaEm }), { autorizada_em: autorizadaEm });
  assertEquals(campoAutorizadaEm({}, { autorizadaEm }), {});
  assertEquals(campoAutorizadaEm({ autorizada_em: null }, {}), {});
  assertEquals(campoAutorizadaEm({ autorizada_em: "2027-01-01T00:00:00Z" }, { autorizadaEm }), {});
});

Deno.test("recusa por prazo: pelo código 501/220, mesmo sem a palavra prazo; outros números não enganam", () => {
  for (const [texto, codigos] of [
    ["Pedido recusado", ["501"]], ["Pedido recusado", ["220"]], [null, ["501"]],
    ["Rejeição 501: pedido fora da regra", []], ["cStat=501", []], ["501 - Pedido recusado", []], ["erro | 501 | recusado", []],
    ["Prazo de cancelamento superior ao previsto na Legislacao", []], ["Pedido de cancelamento intempestivo", ["999"]],
  ] as [string | null, string[]][]) assertEquals(traduzirRecusaCancelamento(texto, codigos), MSG_PRAZO_ENCERRADO_SEFAZ, `${texto} ${codigos}`);
  for (const [texto, codigos] of [["Nota numero 501 recusada", []], ["Rejeição 5010: outra", []], ["Outra coisa", ["400"]]] as [string, string[]][]) {
    assert(traduzirRecusaCancelamento(texto, codigos) !== MSG_PRAZO_ENCERRADO_SEFAZ, texto);
  }
  assert(MSG_PRAZO_ENCERRADO_SEFAZ.startsWith("Prazo de cancelamento encerrado."));
});

Deno.test("recusa que chega na consulta: código 501 basta; SPD002 e autorização normal não são recusa", () => {
  const r = (codigoProcessamento: string | null, mensagemProcessamento: string | null) => recusaDeCancelamento({ codigoProcessamento, mensagemProcessamento });
  assertEquals(r("501", null), MSG_PRAZO_ENCERRADO_SEFAZ);
  assertEquals(r("SPD002", "Cancelamento em processamento, prazo de 10 min"), null);
  assertEquals(r("100", "Autorizado o uso da NF-e"), null);
});

Deno.test("DELETE recusado: o código vem do corpo do erro, texto ou número, em qualquer nível", async () => {
  const corpos = [{ code: 501, message: "Pedido recusado" }, { errors: [{ code: "501", message: "Pedido recusado" }] }, { result: { cStat: 501 } }, { message: "Rejeição 501: recusado" }];
  for (const corpo of corpos) {
    const fetch = (() => Promise.resolve(new Response(JSON.stringify(corpo), { status: 400 }))) as typeof globalThis.fetch;
    const e = await assertRejects(() => criarSpedyProdutos({ fetch }).cancelar("nfce", "k", "n", "Motivo de teste bem longo"), ErroNfse);
    assertEquals(e.message, MSG_PRAZO_ENCERRADO_SEFAZ, JSON.stringify(corpo));
    // NFS-e: o 501 não é código do município.
    const s = await assertRejects(() => criarSpedyNfse({ fetch }).cancelar("k", "n", "Motivo de teste bem longo"), ErroNfse);
    assertEquals(s.message, MSG_CANCELAMENTO_RECUSADO);
  }
});

Deno.test("NFS-e: recusa do município reconhecida pelo texto; sem recusa continua aguardando", () => {
  const r = (mensagemProcessamento: string | null, codigoProcessamento: string | null = null) => recusaDeCancelamentoNfse({ codigoProcessamento, mensagemProcessamento });
  assertEquals(r("Cancelamento não permitido: prazo expirado"), MSG_PRAZO_ENCERRADO_MUNICIPIO);
  for (const m of ["Cancelamento rejeitado pelo município", "Não foi possível cancelar a NFS-e", "A nota não pode ser cancelada", "Pedido de cancelamento indeferido"]) {
    assertEquals(r(m), MSG_CANCELAMENTO_RECUSADO, m);
  }
  for (const m of [null, "NFS-e autorizada", "Cancelamento em processamento", "Cancelamento recebido"]) assertEquals(r(m), null, String(m));
  assertEquals(r("Cancelamento rejeitado", "SPD002"), null);
});
