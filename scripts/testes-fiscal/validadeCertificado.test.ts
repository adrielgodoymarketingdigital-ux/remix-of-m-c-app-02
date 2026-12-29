// deno test scripts/testes-fiscal/validadeCertificado.test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { diasValidadeCertificado, situacaoValidadeCertificado } from "../../src/lib/fiscal/validadeCertificado.ts";

const HOJE = "2026-12-29";
const em = (dias: number) => new Date(Date.UTC(2026, 11, 29 + dias)).toISOString().slice(0, 10);

Deno.test("fronteiras: 31, 30, 8, 7, 0 dias e ontem", () => {
  for (const [dias, esperado] of [
    [31, "ok"], [30, "vence_em_breve"], [8, "vence_em_breve"], [7, "vence_esta_semana"],
    [1, "vence_esta_semana"], [0, "vence_esta_semana"], [-1, "vencido"], [-400, "vencido"],
  ] as const) {
    assertEquals(situacaoValidadeCertificado(em(dias), HOJE), esperado, `${dias} dias`);
    assertEquals(diasValidadeCertificado(em(dias), HOJE), dias);
  }
});

Deno.test("fuso: o dia só vira à meia-noite de Brasília (03h UTC)", () => {
  assertEquals(situacaoValidadeCertificado("2026-12-29", new Date("2026-12-30T02:59:59Z")), "vence_esta_semana");
  assertEquals(situacaoValidadeCertificado("2026-12-29", new Date("2026-12-30T03:00:00Z")), "vencido");
  assertEquals(diasValidadeCertificado("2027-01-29", new Date("2026-12-30T02:00:00Z")), 31);
  assertEquals(diasValidadeCertificado("2027-01-29", new Date("2026-12-30T04:00:00Z")), 30);
});

Deno.test("data com hora conta só o dia", () => {
  assertEquals(diasValidadeCertificado("2026-12-30T23:59:59+00:00", HOJE), 1);
});

Deno.test("sem certificado ou data inválida: nenhum aviso", () => {
  for (const v of [null, undefined, "", "30/12/2026"]) assertEquals(situacaoValidadeCertificado(v, HOJE), null);
});
