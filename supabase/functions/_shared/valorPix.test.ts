// deno test supabase/functions/_shared/valorPix.test.ts
import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  calcularValorPix,
  type CupomDesconto,
  PLANOS_COM_DESCONTO_INDICACAO,
  sanearFaixa,
  VALOR_MINIMO_CENTAVOS,
} from "./valorPix.ts";
import { PRECOS_CENTAVOS } from "./planos-config.ts";

const ANUAIS = ["basico_anual", "intermediario_anual", "profissional_anual", "profissional_ultra_anual"];
const pix = (valorBaseCentavos: number, plano: string, faixaIndicacao: number | null, cupom: CupomDesconto | null = null) =>
  calcularValorPix({ valorBaseCentavos, plano, faixaIndicacao, cupom });

// ── básico ───────────────────────────────────────────────────────────
Deno.test("sem cupom e faixa 0: valor cheio, origem nenhum", () => {
  assertEquals(pix(1990, "basico_mensal", 0), {
    valorFinal: 1990, valorBase: 1990, descontoOrigem: "nenhum", descontoCentavos: 0,
    descontoIndicacaoPercent: 0, descontoIndicacaoCentavos: 0,
  });
});

Deno.test("faixa ausente (null/undefined) = 0", () => {
  assertEquals(pix(1990, "basico_mensal", null).valorFinal, 1990);
  assertEquals(calcularValorPix({ valorBaseCentavos: 1990, plano: "basico_mensal" }).valorFinal, 1990);
});

// ── cada faixa ─────────────────────────────────────────────────────────
Deno.test("básico mensal 19,90: 10% = 1,99 / 15% = 2,98 (2,985 para baixo) / 20% = 3,98", () => {
  assertEquals(pix(1990, "basico_mensal", 10), {
    valorFinal: 1791, valorBase: 1990, descontoOrigem: "indicacao", descontoCentavos: 199,
    descontoIndicacaoPercent: 10, descontoIndicacaoCentavos: 199,
  });
  assertEquals(pix(1990, "basico_mensal", 15).descontoCentavos, 298);
  assertEquals(pix(1990, "basico_mensal", 15).valorFinal, 1692);
  assertEquals(pix(1990, "basico_mensal", 20).descontoCentavos, 398);
  assertEquals(pix(1990, "basico_mensal", 20).valorFinal, 1592);
});

Deno.test("os 4 planos mensais recebem a indicação (preço de tabela, 20%)", () => {
  const esperado: Record<string, number> = {
    basico_mensal: 398, intermediario_mensal: 798, profissional_mensal: 1598, profissional_ultra_mensal: 2598,
  };
  for (const plano of PLANOS_COM_DESCONTO_INDICACAO) {
    const r = pix(PRECOS_CENTAVOS[plano], plano, 20);
    assertEquals(r.descontoOrigem, "indicacao", plano);
    assertEquals(r.descontoCentavos, esperado[plano], plano);
  }
});

Deno.test("arredonda o desconto de indicação PARA BAIXO", () => {
  assertEquals(pix(1999, "basico_mensal", 15).descontoCentavos, 299); // 299,85 → 299
  assertEquals(pix(1999, "basico_mensal", 10).descontoCentavos, 199); // 199,9 → 199
  assertEquals(pix(101, "basico_mensal", 10).descontoCentavos, 1);    // 10,1 → 10, limitado a 1
});

// ── teto e saneamento ──────────────────────────────────────────────────
Deno.test("teto de 20%: faixa 25, 50, 100 viram 20", () => {
  for (const f of [25, 50, 100]) {
    assertEquals(pix(1990, "basico_mensal", f).descontoIndicacaoPercent, 20);
    assertEquals(pix(1990, "basico_mensal", f).descontoCentavos, 398);
  }
});

Deno.test("faixa inválida: negativo, NaN e infinito viram 0; intermediária cai para a de baixo", () => {
  assertEquals(sanearFaixa(-5), 0);
  assertEquals(sanearFaixa(Number.NaN), 0);
  assertEquals(sanearFaixa(Number.POSITIVE_INFINITY), 0);
  assertEquals(sanearFaixa(Number.NEGATIVE_INFINITY), 0);
  assertEquals(sanearFaixa(5), 0);
  assertEquals(sanearFaixa(10), 10);
  assertEquals(sanearFaixa(12), 10);
  assertEquals(sanearFaixa(15), 15);
  assertEquals(sanearFaixa(17), 15);
  assertEquals(sanearFaixa(20), 20);
  assertEquals(sanearFaixa(25), 20);
  assertEquals(pix(1990, "basico_mensal", Number.NaN).valorFinal, 1990);
  assertEquals(pix(1990, "basico_mensal", -10).valorFinal, 1990);
});

// ── plano anual ─────────────────────────────────────────────────────────
Deno.test("plano anual: nunca há desconto de indicação (faixa 20 vira 0)", () => {
  for (const plano of ANUAIS) {
    const base = PRECOS_CENTAVOS[plano as keyof typeof PRECOS_CENTAVOS];
    assertEquals(pix(base, plano, 20), {
      valorFinal: base, valorBase: base, descontoOrigem: "nenhum", descontoCentavos: 0,
      descontoIndicacaoPercent: 0, descontoIndicacaoCentavos: 0,
    }, plano);
  }
});

Deno.test("plano anual com cupom: o cupom continua valendo", () => {
  const r = pix(19080, "basico_anual", 20, { tipo: "percent", valor: 10 });
  assertEquals(r.descontoOrigem, "cupom");
  assertEquals(r.descontoCentavos, 1908);
  assertEquals(r.descontoIndicacaoPercent, 0);
});

// ── cupom × indicação ────────────────────────────────────────────────────
Deno.test("cupom maior que a indicação: vale o cupom, faixa fica registrada", () => {
  assertEquals(pix(1990, "basico_mensal", 20, { tipo: "percent", valor: 30 }), {
    valorFinal: 1393, valorBase: 1990, descontoOrigem: "cupom", descontoCentavos: 597,
    descontoIndicacaoPercent: 20, descontoIndicacaoCentavos: 0,
  });
});

Deno.test("indicação maior que o cupom: vale a indicação", () => {
  assertEquals(pix(1990, "basico_mensal", 20, { tipo: "percent", valor: 10 }), {
    valorFinal: 1592, valorBase: 1990, descontoOrigem: "indicacao", descontoCentavos: 398,
    descontoIndicacaoPercent: 20, descontoIndicacaoCentavos: 398,
  });
});

Deno.test("nunca soma cupom e indicação", () => {
  const r = pix(1990, "basico_mensal", 20, { tipo: "flat", valor: 300 });
  assertEquals(r.descontoCentavos, 398);
  assertEquals(r.valorFinal, 1592);
});

Deno.test("empate: vale o cupom", () => {
  const p = pix(1990, "basico_mensal", 10, { tipo: "percent", valor: 10 });
  assertEquals([p.descontoOrigem, p.descontoCentavos, p.descontoIndicacaoCentavos], ["cupom", 199, 0]);
  const f = pix(1990, "basico_mensal", 20, { tipo: "flat", valor: 398 });
  assertEquals([f.descontoOrigem, f.descontoCentavos, f.descontoIndicacaoCentavos], ["cupom", 398, 0]);
});

Deno.test("cupom percentual mantém o Math.round de hoje (15% de 19,90 = 2,99) e ganha da indicação (2,98)", () => {
  const r = pix(1990, "basico_mensal", 15, { tipo: "percent", valor: 15 });
  assertEquals([r.descontoOrigem, r.descontoCentavos, r.valorFinal], ["cupom", 299, 1691]);
});

Deno.test("cupom sozinho (faixa 0): mesmo preço de hoje", () => {
  // hoje: amount = max(amount - desconto, 100)
  for (const [base, cupom] of [
    [1990, { tipo: "percent", valor: 10 }], [3990, { tipo: "percent", valor: 33 }],
    [7990, { tipo: "flat", valor: 1000 }], [1990, { tipo: "flat", valor: 5000 }],
  ] as [number, CupomDesconto][]) {
    const hoje = cupom.tipo === "percent" ? Math.round(base * (cupom.valor / 100)) : cupom.valor;
    assertEquals(pix(base, "basico_mensal", 0, cupom).valorFinal, Math.max(base - hoje, 100));
  }
});

Deno.test("cupom percentual decimal: aceito, com o Math.round de hoje", () => {
  // 12,5% de 19,90 = 2,4875 → 2,49 (mesmo cálculo do create-pix-order antigo)
  assertEquals(pix(1990, "basico_mensal", 0, { tipo: "percent", valor: 12.5 }), {
    valorFinal: 1741, valorBase: 1990, descontoOrigem: "cupom", descontoCentavos: 249,
    descontoIndicacaoPercent: 0, descontoIndicacaoCentavos: 0,
  });
  // 1,5% de 19,90 = 0,2985 → 0,30
  assertEquals(pix(1990, "basico_mensal", 0, { tipo: "percent", valor: 1.5 }).descontoCentavos, 30);
  // 10,5% (2,0895 → 2,09) perde para a indicação de 15% (2,98)
  const r = pix(1990, "basico_mensal", 15, { tipo: "percent", valor: 10.5 });
  assertEquals([r.descontoOrigem, r.descontoCentavos], ["indicacao", 298]);
  // 15,05% (2,99495 → 2,99) ganha da indicação de 15% (2,98)
  const c = pix(1990, "basico_mensal", 15, { tipo: "percent", valor: 15.05 });
  assertEquals([c.descontoOrigem, c.descontoCentavos], ["cupom", 299]);
});

Deno.test("cupom de 0% não é desconto (origem nenhum)", () => {
  assertEquals(pix(1990, "basico_mensal", 0, { tipo: "percent", valor: 0 }).descontoOrigem, "nenhum");
});

// ── pro-rata e mínimo ─────────────────────────────────────────────────────
Deno.test("pro-rata: a indicação incide sobre o valor que sobra do upgrade", () => {
  // profissional_mensal 79,90 − crédito 59,90 = 20,00 → 20% = 4,00
  assertEquals(pix(2000, "profissional_mensal", 20), {
    valorFinal: 1600, valorBase: 2000, descontoOrigem: "indicacao", descontoCentavos: 400,
    descontoIndicacaoPercent: 20, descontoIndicacaoCentavos: 400,
  });
});

Deno.test("mínimo de R$ 1,00: o desconto é limitado a base − 100", () => {
  assertEquals(pix(110, "basico_mensal", 20).valorFinal, 100);
  assertEquals(pix(110, "basico_mensal", 20).descontoCentavos, 10);
  assertEquals(pix(100, "basico_mensal", 20).descontoOrigem, "nenhum");
  assertEquals(pix(100, "basico_mensal", 20).valorFinal, 100);
  const flat = pix(1990, "basico_mensal", 20, { tipo: "flat", valor: 5000 });
  assertEquals([flat.descontoOrigem, flat.descontoCentavos, flat.valorFinal], ["cupom", 1890, 100]);
});

Deno.test("limite antes de comparar: cupom gigante e indicação no mínimo empatam → cupom", () => {
  // base 105: cupom flat 500 → limitado a 5; indicação 20% = 21 → limitada a 5 → empate
  const r = pix(105, "basico_mensal", 20, { tipo: "flat", valor: 500 });
  assertEquals([r.descontoOrigem, r.descontoCentavos, r.valorFinal], ["cupom", 5, 100]);
});

// ── entradas inválidas ──────────────────────────────────────────────────────
Deno.test("valor-base inválido lança erro", () => {
  for (const base of [-1, 0, 99, 1990.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60]) {
    assertThrows(() => pix(base, "basico_mensal", 10), Error, "Valor-base", String(base));
  }
  assertThrows(() => pix("1990" as unknown as number, "basico_mensal", 10), Error, "Valor-base");
});

Deno.test("plano desconhecido lança erro", () => {
  for (const plano of ["xyz", "trial", "free", "admin", "", "BASICO_MENSAL"]) {
    assertThrows(() => pix(1990, plano, 10), Error, "Plano desconhecido", plano);
  }
});

Deno.test("cupom inválido lança erro", () => {
  assertThrows(() => pix(1990, "basico_mensal", 0, { tipo: "percent", valor: -1 }), Error, "valor inválido");
  assertThrows(() => pix(1990, "basico_mensal", 0, { tipo: "percent", valor: Number.NaN }), Error, "valor inválido");
  assertThrows(() => pix(1990, "basico_mensal", 0, { tipo: "percent", valor: Number.POSITIVE_INFINITY }), Error, "valor inválido");
  assertThrows(() => pix(1990, "basico_mensal", 0, { tipo: "percent", valor: null as unknown as number }), Error, "valor inválido");
  assertThrows(() => pix(1990, "basico_mensal", 0, { tipo: "flat", valor: -100 }), Error, "valor inválido");
  assertThrows(() => pix(1990, "basico_mensal", 0, { tipo: "flat", valor: 150.5 }), Error, "valor inválido");
  assertThrows(() => pix(1990, "basico_mensal", 0, { tipo: "fixo", valor: 100 } as unknown as CupomDesconto), Error, "tipo desconhecido");
});

// ── invariantes em varredura ──────────────────────────────────────────────────
Deno.test("varredura: final ≥ 100, final = base − desconto, desconto = maior (não a soma), anual sem indicação", () => {
  const cupons: (CupomDesconto | null)[] = [
    null, { tipo: "percent", valor: 5 }, { tipo: "percent", valor: 15 }, { tipo: "percent", valor: 50 },
    { tipo: "flat", valor: 150 }, { tipo: "flat", valor: 999 },
  ];
  for (const plano of ["basico_mensal", "profissional_ultra_mensal", "basico_anual"]) {
    for (let base = 100; base <= 3000; base += 37) {
      for (const faixa of [0, 10, 15, 20, 30]) {
        for (const cupom of cupons) {
          const r = pix(base, plano, faixa, cupom);
          const limite = base - VALOR_MINIMO_CENTAVOS;
          const pct = plano.endsWith("_mensal") ? Math.min(faixa, 20) : 0;
          const ind = Math.min(Math.floor((base * pct) / 100), limite);
          const cup = Math.min(cupom ? (cupom.tipo === "percent" ? Math.round(base * (cupom.valor / 100)) : cupom.valor) : 0, limite);
          const ctx = `${plano} ${base} ${faixa} ${JSON.stringify(cupom)}`;
          assertEquals(r.valorFinal >= VALOR_MINIMO_CENTAVOS, true, ctx);
          assertEquals(r.valorFinal, base - r.descontoCentavos, ctx);
          assertEquals(r.descontoCentavos, Math.max(ind, cup), ctx);
          assertEquals(r.descontoOrigem, ind > cup ? "indicacao" : cup > 0 ? "cupom" : "nenhum", ctx);
          assertEquals(r.descontoIndicacaoPercent, pct, ctx);
          assertEquals(r.descontoIndicacaoCentavos, r.descontoOrigem === "indicacao" ? r.descontoCentavos : 0, ctx);
        }
      }
    }
  }
});
