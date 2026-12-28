// deno test --no-check scripts/testes-fiscal/painelAdminFiscal.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { descreverEvento, podeLigar, resumoFranquia, validarLimite } from "../../src/lib/fiscal/painelAdminFiscal.ts";

Deno.test("podeLigar: só com LIGAR digitado (maiúsculas; espaços nas pontas tudo bem)", () => {
  assertEquals(podeLigar("LIGAR"), true);
  assertEquals(podeLigar("  LIGAR "), true);
  for (const t of ["", "ligar", "Ligar", "LIGA", "LIGAR!", "L I G A R", "SIM"]) assertEquals(podeLigar(t), false, t);
});

Deno.test("validarLimite: inteiro 0..100000; vazio volta ao padrão só no limite da loja", () => {
  assertEquals(validarLimite("50", true), { ok: true, valor: 50 });
  assertEquals(validarLimite(" 0 ", false), { ok: true, valor: 0 });
  assertEquals(validarLimite("100000", false), { ok: true, valor: 100000 });
  assertEquals(validarLimite("", true), { ok: true, valor: null });
  assertEquals(validarLimite("", false).ok, false);
  for (const t of ["-1", "1.5", "1,5", "abc", "100001", "1e3"]) assertEquals(validarLimite(t, true).ok, false, t);
});

Deno.test("resumoFranquia: soma das lojas contra 1.000; alerta em 800", () => {
  assertEquals(resumoFranquia([]), { total: 0, franquia: 1000, percentual: 0, nivel: "normal" });
  assertEquals(resumoFranquia([{ usadas: 500 }, { usadas: 299 }]).nivel, "normal");
  const r = resumoFranquia([{ usadas: 500 }, { usadas: 300 }]);
  assertEquals([r.total, r.percentual, r.nivel], [800, 80, "atencao"]);
  assertEquals(resumoFranquia([{ usadas: 1200 }]).nivel, "limite");
  assertEquals(resumoFranquia([{ usadas: Number.NaN }, { usadas: -3 }, { usadas: 2 }]).total, 2);
});

Deno.test("descreverEvento: frases simples", () => {
  assertEquals(descreverEvento({ tipo: "global", ligada: true, limite: null, nome_loja: null }), "Chave geral LIGADA");
  assertEquals(descreverEvento({ tipo: "loja", ligada: false, limite: null, nome_loja: "Maria" }), "Maria: não liberada");
  assert(descreverEvento({ tipo: "limite_loja", ligada: false, limite: null, nome_loja: null }).includes("padrão"));
  assertEquals(descreverEvento({ tipo: "limite_padrao", ligada: false, limite: 30, nome_loja: null }), "Limite padrão: 30 notas/mês");
});
