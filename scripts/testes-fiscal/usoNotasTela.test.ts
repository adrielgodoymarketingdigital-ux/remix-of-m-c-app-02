// deno test --no-check scripts/testes-fiscal/usoNotasTela.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import { FRANQUIA_SPEDY_MES, nivelFranquia, nivelUso, textoAvisoUso } from "../../src/lib/fiscal/usoNotas.ts";

Deno.test("nivelUso: < 80% normal, >= 80% atenção, >= 100% limite", () => {
  assertEquals(nivelUso({ usadas: 0, limite: 50 }), "normal");
  assertEquals(nivelUso({ usadas: 39, limite: 50 }), "normal");
  assertEquals(nivelUso({ usadas: 40, limite: 50 }), "atencao");
  assertEquals(nivelUso({ usadas: 49, limite: 50 }), "atencao");
  assertEquals(nivelUso({ usadas: 50, limite: 50 }), "limite");
  assertEquals(nivelUso({ usadas: 80, limite: 50 }), "limite");
  assertEquals(nivelUso({ usadas: 0, limite: 0 }), "limite");
  assertEquals(nivelUso({ usadas: 7, limite: 9 }), "normal"); // 77,7%
  assertEquals(nivelUso({ usadas: 8, limite: 10 }), "atencao");
});

Deno.test("nivelUso: dado ausente/estranho = sem aviso", () => {
  for (const u of [null, undefined, { usadas: Number.NaN, limite: 50 }, { usadas: -1, limite: 50 }, { usadas: 1.5, limite: 2 }]) {
    assertEquals(nivelUso(u), "normal");
  }
});

Deno.test("nivelFranquia: alerta da Spedy em 800 de 1.000", () => {
  assertEquals(FRANQUIA_SPEDY_MES, 1000);
  assertEquals(nivelFranquia(799), "normal");
  assertEquals(nivelFranquia(800), "atencao");
  assertEquals(nivelFranquia(1000), "limite");
});

Deno.test("textoAvisoUso: dono é avisado do bloqueio; admin nunca é bloqueado", () => {
  assertEquals(textoAvisoUso({ usadas: 10, limite: 50 }, false), null);
  const amarelo = textoAvisoUso({ usadas: 40, limite: 50 }, false)!;
  assert(amarelo.texto.includes("40 de 50 notas"));
  assert(amarelo.texto.includes("bloqueadas"));
  const vermelho = textoAvisoUso({ usadas: 50, limite: 50 }, false)!;
  assert(vermelho.texto.includes("Fale com o suporte"));
  for (const u of [{ usadas: 40, limite: 50 }, { usadas: 60, limite: 50 }]) {
    const adm = textoAvisoUso(u, true)!;
    assert(adm.texto.includes("não é bloqueado"));
  }
});

Deno.test("sem limite: nenhum nível nem aviso, com qualquer uso, para dono e admin; o alerta geral da Spedy continua", () => {
  for (const usadas of [0, 50, 5000]) {
    const uso = { usadas, limite: null, semLimite: true };
    assertEquals(nivelUso(uso), "normal");
    assertEquals([textoAvisoUso(uso, false), textoAvisoUso(uso, true)], [null, null]);
  }
  assertEquals(nivelUso({ usadas: 50, limite: 50, semLimite: false }), "limite");
  assertEquals(nivelFranquia(5000), "limite");
});

Deno.test("Fiscal simples: volta no dia 1º; no Profissional o caminho é o Ultra", () => {
  for (const usadas of [80, 100]) {
    const comum = textoAvisoUso({ usadas, limite: 100 }, false)!, prof = textoAvisoUso({ usadas, limite: 100 }, false, true)!;
    assert(comum.texto.includes("dia 1º do mês que vem") && !comum.texto.includes("Ultra"), comum.texto);
    assert(prof.texto.includes("dia 1º do mês que vem") && prof.texto.endsWith("No plano Ultra não há limite de notas."), prof.texto);
    assertEquals(prof.texto.includes("suporte"), false);
  }
  assertEquals(textoAvisoUso({ usadas: 79, limite: 100 }, false, true), null);
  assertEquals(nivelFranquia(1600, 2000), "atencao");
});
