// deno test supabase/functions/_shared/fiscal/limiteNotas.test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { conferirLimiteNotas, decidirLimiteNotas, MSG_LIMITE } from "./limiteNotas.ts";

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

Deno.test("sem limite: nunca bloqueia; só o true exato vale; null sem a marca não vira 0 nem libera", () => {
  for (const usadas of [0, 50, 100000, Number.NaN]) assertEquals(decidirLimiteNotas("dono", { usadas, limite: null, semLimite: true }), { ok: true });
  for (const semLimite of [false, undefined, "true", 1]) {
    const d = decidirLimiteNotas("dono", { usadas: 1, limite: null, semLimite: semLimite as boolean });
    assertEquals(d.ok ? 0 : d.status, 503, String(semLimite));
  }
  assertEquals(decidirLimiteNotas("dono", { usadas: 50, limite: 50, semLimite: false }).ok, false);
});

Deno.test("conferirLimiteNotas: admin não faz nenhuma leitura", async () => {
  const proibido = () => Promise.reject(new Error("não era para ler"));
  let leituras = 0;
  const contar = () => (leituras++, proibido());
  assertEquals(await conferirLimiteNotas("admin", "u", { usoNotasMes: contar, lojaSemLimite: contar }), { ok: true });
  assertEquals(leituras, 0);
});
