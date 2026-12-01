// deno test --no-check scripts/testes-teste-gratis/
// Aba "Teste acabou" do painel admin e número do link wa.me.
// Só dados fictícios (celulares 11 90000-xxxx).
import { assertEquals } from "jsr:@std/assert@1";
import {
  dentroDoPeriodoFimTeste,
  diasDesdeFimTeste,
  listarTesteAcabou,
  rotuloTesteAcabouAdmin,
  testeTerminouSemAssinar,
  type UsuarioTesteAcabou,
} from "../../src/lib/testeGratis.ts";
import { linkWhatsAppAdmin, numeroWhatsAppAdmin } from "../../src/lib/whatsappNumeroAdmin.ts";

const H = 60 * 60 * 1000;
const D = 24 * H;
// 30/11/2026 12:00 em Brasília (UTC-3).
const AGORA = Date.parse("2026-11-30T15:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

const base = (extra: Partial<UsuarioTesteAcabou> = {}): UsuarioTesteAcabou => ({
  plano_tipo: "free",
  free_trial_ends_at: iso(AGORA - 3 * D),
  is_pagante: false,
  status: "active",
  is_trial_with_card: false,
  ...extra,
});

// ---------------- regra de quem entra ----------------

Deno.test("regra: fim no passado entra", () => {
  assertEquals(testeTerminouSemAssinar(base(), AGORA), true);
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: iso(AGORA - 1000) }), AGORA), true);
});

Deno.test("regra: fim no futuro não entra (ainda em teste)", () => {
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: iso(AGORA + 1000) }), AGORA), false);
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: iso(AGORA + 10 * D) }), AGORA), false);
});

Deno.test("regra: fim exatamente agora entra", () => {
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: iso(AGORA) }), AGORA), true);
});

Deno.test("regra: plano diferente de free não entra", () => {
  for (const plano of ["trial", "demonstracao", "basico_mensal", "profissional_anual", "admin", null]) {
    assertEquals(testeTerminouSemAssinar(base({ plano_tipo: plano }), AGORA), false, String(plano));
  }
});

Deno.test("regra: free sem free_trial_ends_at (ou data inválida) não entra", () => {
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: null }), AGORA), false);
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: undefined }), AGORA), false);
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: "" }), AGORA), false);
  assertEquals(testeTerminouSemAssinar(base({ free_trial_ends_at: "lixo" }), AGORA), false);
});

Deno.test("regra: pagante não entra", () => {
  assertEquals(testeTerminouSemAssinar(base({ is_pagante: true }), AGORA), false);
});

Deno.test("regra: trial com cartão e cancelado não entram", () => {
  assertEquals(testeTerminouSemAssinar(base({ is_trial_with_card: true }), AGORA), false);
  assertEquals(testeTerminouSemAssinar(base({ status: "canceled" }), AGORA), false);
});

Deno.test("regra: bloqueado pelo admin entra (campo não pesa na regra)", () => {
  const bloqueado = { ...base(), bloqueado_admin: true };
  assertEquals(testeTerminouSemAssinar(bloqueado, AGORA), true);
});

// ---------------- dias desde o fim (Brasília) ----------------

Deno.test("dias: 0 (hoje), 1, 30", () => {
  assertEquals(diasDesdeFimTeste(iso(AGORA - 2 * H), AGORA), 0);
  assertEquals(diasDesdeFimTeste(iso(AGORA), AGORA), 0);
  assertEquals(diasDesdeFimTeste(iso(AGORA - 1 * D), AGORA), 1);
  assertEquals(diasDesdeFimTeste(iso(AGORA - 30 * D), AGORA), 30);
});

Deno.test("dias: virada do dia em Brasília, não em UTC", () => {
  // Terminou 29/11 23:30 BRT; agora 30/11 00:10 BRT -> 1 dia (só 40 min depois).
  assertEquals(
    diasDesdeFimTeste("2026-11-30T02:30:00.000Z", Date.parse("2026-11-30T03:10:00.000Z")),
    1,
  );
  // Terminou 30/11 00:05 BRT; agora 30/11 23:59 BRT (já 01/12 em UTC) -> 0.
  assertEquals(
    diasDesdeFimTeste("2026-11-30T03:05:00.000Z", Date.parse("2026-12-01T02:59:00.000Z")),
    0,
  );
  // Terminou 30/11 21:00 BRT (01/12 00:00 UTC); agora 30/11 22:00 BRT -> 0, não -1.
  assertEquals(
    diasDesdeFimTeste("2026-12-01T00:00:00.000Z", Date.parse("2026-12-01T01:00:00.000Z")),
    0,
  );
});

Deno.test("dias: sem data ou inválida -> null", () => {
  assertEquals(diasDesdeFimTeste(null, AGORA), null);
  assertEquals(diasDesdeFimTeste("lixo", AGORA), null);
});

Deno.test("rótulo: Terminou em DD/MM (há N dias | há 1 dia | hoje)", () => {
  assertEquals(rotuloTesteAcabouAdmin(iso(AGORA - 2 * H), AGORA), "Terminou em 30/11 (hoje)");
  assertEquals(rotuloTesteAcabouAdmin(iso(AGORA - 1 * D), AGORA), "Terminou em 29/11 (há 1 dia)");
  assertEquals(rotuloTesteAcabouAdmin(iso(AGORA - 30 * D), AGORA), "Terminou em 31/10 (há 30 dias)");
  // dia/mês em Brasília: 01/12 00:30 UTC = 30/11 21:30 BRT
  assertEquals(
    rotuloTesteAcabouAdmin("2026-12-01T00:30:00.000Z", Date.parse("2026-12-01T01:00:00.000Z")),
    "Terminou em 30/11 (hoje)",
  );
  assertEquals(rotuloTesteAcabouAdmin(null, AGORA), null);
});

// ---------------- filtros e ordenação ----------------

Deno.test("período: limites de 7 e 30 dias", () => {
  assertEquals(dentroDoPeriodoFimTeste(7, "ultimos_7"), true);
  assertEquals(dentroDoPeriodoFimTeste(8, "ultimos_7"), false);
  assertEquals(dentroDoPeriodoFimTeste(30, "ultimos_30"), true);
  assertEquals(dentroDoPeriodoFimTeste(31, "ultimos_30"), false);
  assertEquals(dentroDoPeriodoFimTeste(30, "mais_30"), false);
  assertEquals(dentroDoPeriodoFimTeste(31, "mais_30"), true);
  assertEquals(dentroDoPeriodoFimTeste(null, "todos"), true);
  assertEquals(dentroDoPeriodoFimTeste(null, "ultimos_7"), false);
});

Deno.test("lista: regra + filtros + mais recente primeiro", () => {
  const u = (id: string, diasAtras: number, extra: Record<string, unknown> = {}) => ({
    ...base({ free_trial_ends_at: iso(AGORA - diasAtras * D) }),
    id,
    celular: "11900000000",
    login_count: 5,
    ...extra,
  });
  const lista = [
    u("d90", 90),
    u("d3", 3),
    u("hoje", 0.1),
    u("d20", 20, { celular: null }),
    u("futuro", -5),
    u("pagante", 3, { is_pagante: true }),
    u("poucoUso", 1, { login_count: 1 }),
    u("mascara", 2, { celular: "(11) 90000-0001" }),
  ];
  const ids = (f: Parameters<typeof listarTesteAcabou>[1]) =>
    listarTesteAcabou(lista, f, AGORA).map((x) => x.id);

  assertEquals(ids({ periodo: "todos", soComCelular: false, soQuemUsou: false }), [
    "hoje", "poucoUso", "mascara", "d3", "d20", "d90",
  ]);
  assertEquals(ids({ periodo: "todos", soComCelular: true, soQuemUsou: false }), [
    "hoje", "poucoUso", "mascara", "d3", "d90",
  ]);
  assertEquals(ids({ periodo: "todos", soComCelular: true, soQuemUsou: true }), [
    "hoje", "mascara", "d3", "d90",
  ]);
  assertEquals(ids({ periodo: "ultimos_7", soComCelular: false, soQuemUsou: false }), [
    "hoje", "poucoUso", "mascara", "d3",
  ]);
  assertEquals(ids({ periodo: "ultimos_30", soComCelular: false, soQuemUsou: false }), [
    "hoje", "poucoUso", "mascara", "d3", "d20",
  ]);
  assertEquals(ids({ periodo: "mais_30", soComCelular: false, soQuemUsou: false }), ["d90"]);
  // não muda a lista original
  assertEquals(lista[0].id, "d90");
});

// ---------------- número do wa.me ----------------

Deno.test("celular: sem 55 ganha 55", () => {
  assertEquals(numeroWhatsAppAdmin("11900000000"), "5511900000000");
  assertEquals(numeroWhatsAppAdmin("1130000000"), "551130000000");
});

Deno.test("celular: já com 55 não duplica", () => {
  assertEquals(numeroWhatsAppAdmin("5511900000000"), "5511900000000");
  assertEquals(numeroWhatsAppAdmin("+55 (11) 90000-0000"), "5511900000000");
  assertEquals(numeroWhatsAppAdmin("551130000000"), "551130000000");
});

Deno.test("celular: com máscara vira só dígitos", () => {
  assertEquals(numeroWhatsAppAdmin("(11) 90000-0000"), "5511900000000");
  assertEquals(numeroWhatsAppAdmin(" 11 90000 0000 "), "5511900000000");
});

Deno.test("celular: DDD 55 sem código do país (11 dígitos) ganha o 55", () => {
  assertEquals(numeroWhatsAppAdmin("55900000000"), "5555900000000");
  assertEquals(numeroWhatsAppAdmin("(55) 90000-0000"), "5555900000000");
  assertEquals(numeroWhatsAppAdmin("555590000000"), "555590000000");
});

Deno.test("celular: vazio -> null", () => {
  assertEquals(numeroWhatsAppAdmin(""), null);
  assertEquals(numeroWhatsAppAdmin(null), null);
  assertEquals(numeroWhatsAppAdmin(undefined), null);
  assertEquals(numeroWhatsAppAdmin("() -"), null);
});

Deno.test("link: número + mensagem codificada", () => {
  assertEquals(
    linkWhatsAppAdmin("(11) 90000-0000", "Olá Ana! Tudo bem?"),
    "https://wa.me/5511900000000?text=Ol%C3%A1%20Ana!%20Tudo%20bem%3F",
  );
  assertEquals(linkWhatsAppAdmin(null, "x"), null);
});
