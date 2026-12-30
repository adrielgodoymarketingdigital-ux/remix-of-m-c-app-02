// deno test -A --no-lock scripts/testes-fiscal/prazoCancelamento.test.ts
// Regras puras do prazo de cancelamento na tela. Sem banco e sem rede.
import { assertEquals } from "jsr:@std/assert@1";
import { situacaoPrazo, textoDaRecusa } from "../../src/lib/fiscal/prazoCancelamento.ts";
import { estadoCancelamentoNfse, type NotaNfseOS } from "../../src/lib/fiscal/nfse.ts";
import { MSG_PRAZO_ENCERRADO_SEFAZ } from "../../supabase/functions/_shared/fiscal/produtos.ts";
import { MSG_PRAZO_ENCERRADO_MUNICIPIO } from "../../supabase/functions/_shared/fiscal/spedyNfse.ts";
import pt from "../../src/locales/pt-BR/configuracoes.ts";
import es from "../../src/locales/es/configuracoes.ts";

const p = (autorizada_em: string | null, agora: string, minutos: number | null) => situacaoPrazo({ autorizada_em, agora, minutos });
const A = "2027-01-04T15:00:00+00:00";

Deno.test("NFC-e, 30 minutos: dentro, último instante, no limite e fora", () => {
  assertEquals(p(A, "2027-01-04T15:00:00Z", 30), { tipo: "minutos", valor: 30 });
  assertEquals(p(A, "2027-01-04T15:10:30Z", 30), { tipo: "minutos", valor: 19 });
  assertEquals(p(A, "2027-01-04T15:29:59Z", 30), { tipo: "minutos", valor: 1 });
  assertEquals(p(A, "2027-01-04T15:30:00Z", 30), { tipo: "encerrado" });
  assertEquals(p(A, "2027-01-09T15:30:00Z", 30), { tipo: "encerrado" });
});

Deno.test("NF-e, 24 horas: horas para baixo, minutos abaixo de 2 horas, atravessando o dia e o mês", () => {
  assertEquals(p(A, "2027-01-04T15:00:01Z", 1440), { tipo: "horas", valor: 23 });
  assertEquals(p(A, "2027-01-05T13:00:00Z", 1440), { tipo: "horas", valor: 2 });
  assertEquals(p(A, "2027-01-05T13:00:01Z", 1440), { tipo: "minutos", valor: 119 });
  assertEquals(p("2027-01-31T23:50:00-03:00", "2027-02-01T12:50:00-03:00", 1440), { tipo: "horas", valor: 11 });
  assertEquals(p("2027-01-04T23:50:00-03:00", "2027-01-05T00:05:00-03:00", 30), { tipo: "minutos", valor: 15 });
});

Deno.test("sem hora confiável, NFS-e ou sem SQL: nenhum tempo", () => {
  assertEquals(p(null, A, 30), null);
  assertEquals(p("x", A, 30), null);
  assertEquals(p(A, A, null), null);
  assertEquals(situacaoPrazo(null), null);
  assertEquals(situacaoPrazo(undefined), null);
  // Relógios com até 5 minutos de diferença passam; autorização "no futuro" não.
  assertEquals(p(A, "2027-01-04T14:58:00Z", 30), { tipo: "minutos", valor: 30 });
  assertEquals(p(A, "2027-01-04T12:00:00Z", 30), null);
});

Deno.test("recusa por prazo: textos do servidor são os mesmos daqui, traduzidos em pt-BR e es; o resto passa igual", () => {
  const t = (l: typeof pt) => (chave: string) => chave.split(".").reduce((o, k) => (o as Record<string, unknown>)[k], l as unknown) as string;
  assertEquals(textoDaRecusa(MSG_PRAZO_ENCERRADO_SEFAZ, t(pt)), MSG_PRAZO_ENCERRADO_SEFAZ);
  assertEquals(textoDaRecusa(MSG_PRAZO_ENCERRADO_MUNICIPIO, t(pt)), MSG_PRAZO_ENCERRADO_MUNICIPIO);
  for (const m of [MSG_PRAZO_ENCERRADO_SEFAZ, MSG_PRAZO_ENCERRADO_MUNICIPIO]) {
    assertEquals(textoDaRecusa(m, t(es as unknown as typeof pt)).startsWith("Plazo de cancelación vencido."), true);
  }
  assertEquals(textoDaRecusa("Outro texto", t(es as unknown as typeof pt)), "Outro texto");
});

Deno.test("NFS-e recusada pelo município sai do aguardando", () => {
  const n = { status: "autorizada", motivo_cancelamento: "x" } as NotaNfseOS;
  assertEquals(estadoCancelamentoNfse(n), "aguardando");
  assertEquals(estadoCancelamentoNfse({ ...n, cancelamento_recusado_em: A }), "recusado");
  assertEquals(estadoCancelamentoNfse({ ...n, status: "cancelada", cancelamento_recusado_em: A }), "cancelada");
});
