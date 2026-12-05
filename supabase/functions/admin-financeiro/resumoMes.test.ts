import { assertEquals } from "https://deno.land/std@0.190.0/testing/asserts.ts";
import {
  calcPendentesMes,
  calcSaidasMes,
  limitesMesBrasilia,
  mesValido,
  type AssinaturaResumo,
  type PagamentoPixResumo,
} from "./resumoMes.ts";

const { inicio, fimExcl } = limitesMesBrasilia("2026-11");
const agora = new Date("2026-12-05T20:00:00Z");
const vazio = new Set<string>();

function saidas(
  assinaturas: AssinaturaResumo[],
  pagosPix: PagamentoPixResumo[] = [],
  extra: { cartao?: Map<string, number>; bloqueados?: Set<string>; agora?: Date } = {},
) {
  return calcSaidasMes({
    assinaturas,
    pagosPix,
    inicioCartaoPorUser: extra.cartao ?? new Map(),
    inicio,
    fimExcl,
    agora: extra.agora ?? agora,
    bloqueados: extra.bloqueados ?? vazio,
  });
}

const ass = (p: Partial<AssinaturaResumo>): AssinaturaResumo => ({
  user_id: "u1",
  plano_tipo: "basico_mensal",
  status: "canceled",
  data_fim: "2026-11-10T12:00:00Z",
  cancelado_em: "2026-11-13T11:00:00Z",
  ...p,
});

Deno.test("mesValido", () => {
  assertEquals(mesValido("2026-11"), true);
  assertEquals(mesValido("2026-13"), false);
  assertEquals(mesValido("2026-1"), false);
  assertEquals(mesValido("x"), false);
  assertEquals(mesValido(null), false);
});

Deno.test("limites do mês em Brasília (03:00 UTC)", () => {
  assertEquals(inicio.toISOString(), "2026-11-01T03:00:00.000Z");
  assertEquals(fimExcl.toISOString(), "2026-12-01T03:00:00.000Z");
  const dez = limitesMesBrasilia("2026-12");
  assertEquals(dez.fimExcl.toISOString(), "2027-01-01T03:00:00.000Z");
});

Deno.test("venceu sem pagar: cron cancelou depois do vencimento", () => {
  const r = saidas([ass({})]);
  assertEquals(r.length, 1);
  assertEquals(r[0].motivo, "venceu_sem_pagar");
});

Deno.test("pediu cancelamento: cancelado antes do fim do período", () => {
  const r = saidas([ass({ cancelado_em: "2026-11-02T10:00:00Z" })]);
  assertEquals(r[0].motivo, "pediu_cancelamento");
});

Deno.test("cartão recusado: past_due", () => {
  const r = saidas([ass({ status: "past_due", cancelado_em: null })]);
  assertEquals(r[0].motivo, "cartao_recusado");
});

Deno.test("ignora ativo, free, outro mês, bloqueado e sem data", () => {
  const r = saidas([
    ass({ user_id: "a", status: "active" }),
    ass({ user_id: "b", plano_tipo: "free" }),
    ass({ user_id: "c", data_fim: "2026-10-31T12:00:00Z" }),
    ass({ user_id: "d" }),
    ass({ user_id: "e", data_fim: null }),
    // 31/10 22h em Brasília = 01/11 01h UTC: é outubro
    ass({ user_id: "f", data_fim: "2026-11-01T01:00:00Z" }),
  ], [], { bloqueados: new Set(["d"]) });
  assertEquals(r.length, 0);
});

Deno.test("data_fim no futuro (cancelou mas ainda tem acesso) não é saída ainda", () => {
  const r = saidas([ass({ data_fim: "2026-11-20T12:00:00Z", cancelado_em: "2026-11-05T12:00:00Z" })], [], {
    agora: new Date("2026-11-10T12:00:00Z"),
  });
  assertEquals(r.length, 0);
});

const pix = (paid_at: string, plano_tipo = "basico_mensal", user_id = "p1"): PagamentoPixResumo => ({
  user_id,
  paid_at,
  plano_tipo,
});

Deno.test("PIX: saiu em novembro e voltou em dezembro", () => {
  // pagou 15/10 -> cobre até 14/11; voltou 01/12 (17 dias depois)
  const r = saidas([], [pix("2026-10-15T12:00:00Z"), pix("2026-12-01T12:00:00Z")]);
  assertEquals(r.length, 1);
  assertEquals(r[0].motivo, "voltou_depois");
  assertEquals(r[0].venceu_em, "2026-11-14T12:00:00.000Z");
  assertEquals(r[0].voltou_em, "2026-12-01T12:00:00.000Z");
});

Deno.test("PIX: renovou com atraso de até 10 dias não é saída", () => {
  const r = saidas([], [pix("2026-10-15T12:00:00Z"), pix("2026-11-23T12:00:00Z")]);
  assertEquals(r.length, 0);
});

Deno.test("PIX: pagamento antecipado soma cobertura", () => {
  // 01/10 e 20/10 (antecipado): coberto até 30/10 e depois 19/11; voltou 25/11 = ok
  const r = saidas([], [
    pix("2026-10-01T12:00:00Z"),
    pix("2026-10-20T12:00:00Z"),
    pix("2026-11-25T12:00:00Z"),
  ]);
  assertEquals(r.length, 0);
});

Deno.test("PIX: anual cobre 365 dias", () => {
  const r = saidas([], [pix("2025-11-20T12:00:00Z", "basico_anual"), pix("2026-11-25T12:00:00Z")]);
  assertEquals(r.length, 0);
});

Deno.test("PIX: cartão assinado no meio da lacuna não é saída", () => {
  const r = saidas([], [pix("2026-10-15T12:00:00Z"), pix("2026-12-20T12:00:00Z")], {
    cartao: new Map([["p1", new Date("2026-11-10T12:00:00Z").getTime()]]),
  });
  assertEquals(r.length, 0);
});

Deno.test("mesmo usuário nas duas fontes conta 1 vez (estado atual vence)", () => {
  const r = saidas(
    [ass({ user_id: "p1", data_fim: "2026-11-14T12:00:00Z", cancelado_em: "2026-11-17T11:00:00Z" })],
    [pix("2026-10-15T12:00:00Z"), pix("2026-12-01T12:00:00Z")],
  );
  assertEquals(r.length, 1);
  assertEquals(r[0].motivo, "venceu_sem_pagar");
});

Deno.test("pendentes do mês em andamento", () => {
  const { inicio: i, fimExcl: f } = limitesMesBrasilia("2026-12");
  const r = calcPendentesMes({
    assinaturas: [
      ass({ user_id: "a", status: "active", data_fim: "2026-12-03T12:00:00Z" }),
      ass({ user_id: "b", status: "active", data_fim: "2026-12-20T12:00:00Z" }),
      ass({ user_id: "c", status: "canceled", data_fim: "2026-12-02T12:00:00Z" }),
      ass({ user_id: "d", status: "active", data_fim: "2027-01-02T12:00:00Z" }),
    ],
    inicio: i,
    fimExcl: f,
    agora,
    bloqueados: vazio,
  });
  assertEquals(r, { em_carencia: 1, vencem_ate_fim_do_mes: 1 });
});
