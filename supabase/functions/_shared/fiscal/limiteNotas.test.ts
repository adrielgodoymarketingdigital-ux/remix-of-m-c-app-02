// deno test supabase/functions/_shared/fiscal/limiteNotas.test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { decidirLimiteNotas, MSG_LIMITE } from "./limiteNotas.ts";

Deno.test("decidirLimiteNotas: admin nunca bloqueado (nem com uso ilegível)", () => {
  assertEquals(decidirLimiteNotas("admin", { usadas: 5000, limite: 50 }), { ok: true });
  assertEquals(decidirLimiteNotas("admin", null), { ok: true });
});

Deno.test("decidirLimiteNotas: dono passa abaixo de 100%, bloqueia a partir de 100%", () => {
  assertEquals(decidirLimiteNotas("dono", { usadas: 0, limite: 50 }), { ok: true });
  assertEquals(decidirLimiteNotas("dono", { usadas: 49, limite: 50 }), { ok: true });
  assertEquals(decidirLimiteNotas("dono", { usadas: 50, limite: 50 }),
    { ok: false, status: 429, error: MSG_LIMITE.atingido(50), motivo: "limite_notas" });
  assertEquals(decidirLimiteNotas("dono", { usadas: 51, limite: 50 }).ok, false);
  assertEquals(decidirLimiteNotas("dono", { usadas: 0, limite: 0 }).ok, false);
  assertEquals(MSG_LIMITE.atingido(50), "Sua loja atingiu o limite de 50 notas deste mês. Fale com o suporte.");
});

Deno.test("decidirLimiteNotas: uso ilegível para o dono = 503 (falha fechada)", () => {
  for (const uso of [null, { usadas: Number.NaN, limite: 50 }, { usadas: 1, limite: -1 }, { usadas: 2.5, limite: 50 }]) {
    const d = decidirLimiteNotas("dono", uso);
    assertEquals(d.ok ? 0 : d.status, 503, JSON.stringify(uso));
  }
});
