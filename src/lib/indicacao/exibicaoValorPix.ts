// Valor do PIX na tela (PixCheckoutDialog): lê a resposta das Edge Functions
// create-pix-order (logado) e create-pix-order-renovacao (/renovar, pública)
// e decide o que mostrar: valor final, e, havendo desconto, o original riscado
// e a linha do desconto. Sem React nem Supabase (testado com node --test).
//
// Tudo em centavos inteiros; nada de float para dinheiro. Resposta antiga,
// em cache ou com campo estranho → null (a tela volta ao comportamento de
// antes). Nunca lança.

/** Espaço que não quebra linha entre "R$" e o número (igual ao Intl pt-BR). */
export const ESPACO_MOEDA = " ";

export interface LinhaDesconto {
  /** Valor original, para mostrar riscado. */
  original: string;
  /** "Desconto do programa de indicação (10%)", "Desconto do cupom" ou "Desconto aplicado". */
  texto: string;
  /** Quanto saiu, já formatado (sem sinal). */
  valor: string;
}

export interface ExibicaoValorPix {
  /** O que o cliente VAI pagar. */
  valorFinal: string;
  valorFinalCentavos: number;
  /** null = sem desconto: a tela fica como antes, sem linha extra. */
  desconto: LinhaDesconto | null;
}

export type RotaPix = "logado" | "renovacao";

function centavosValidos(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}

/** 1592 → "R$ 15,92"; 123456 → "R$ 1.234,56". null se não for inteiro ≥ 0. */
export function formatarCentavos(centavos: unknown): string | null {
  if (typeof centavos !== "number" || !Number.isSafeInteger(centavos) || centavos < 0) return null;
  const reais = Math.floor(centavos / 100);
  const resto = centavos % 100;
  const milhar = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$${ESPACO_MOEDA}${milhar},${String(resto).padStart(2, "0")}`;
}

function objeto(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

/** Texto da linha do desconto no PIX logado (a renovação usa sempre o genérico). */
export function textoDesconto(origem: unknown, percentual: unknown): string {
  if (origem === "indicacao") {
    const temPercentual = typeof percentual === "number" && Number.isInteger(percentual) && percentual > 0 && percentual <= 100;
    return temPercentual ? `Desconto do programa de indicação (${percentual}%)` : "Desconto do programa de indicação";
  }
  if (origem === "cupom") return "Desconto do cupom";
  return "Desconto aplicado";
}

function montar(final: number, original: number | null, texto: string): ExibicaoValorPix {
  const valorFinal = formatarCentavos(final) as string;
  if (original === null || original <= final) return { valorFinal, valorFinalCentavos: final, desconto: null };
  return {
    valorFinal,
    valorFinalCentavos: final,
    desconto: {
      original: formatarCentavos(original) as string,
      texto,
      valor: formatarCentavos(original - final) as string,
    },
  };
}

/**
 * logado: plan.amount_cents (já com pro-rata, cupom e indicação) e, se
 * desconto.centavos > 0, desconto.valor_base_centavos riscado.
 * renovacao: valor_final_centavos e, se menor, valor_original_centavos
 * riscado com "Desconto aplicado" (rota pública: sem origem nem %).
 */
export function exibicaoValorPix(resposta: unknown, rota: RotaPix): ExibicaoValorPix | null {
  const r = objeto(resposta);
  if (!r) return null;

  if (rota === "renovacao") {
    const final = r.valor_final_centavos;
    if (!centavosValidos(final)) return null;
    const original = centavosValidos(r.valor_original_centavos) ? r.valor_original_centavos : null;
    return montar(final, original, "Desconto aplicado");
  }

  const final = objeto(r.plan)?.amount_cents;
  if (!centavosValidos(final)) return null;
  const d = objeto(r.desconto);
  if (!d || !centavosValidos(d.centavos) || !centavosValidos(d.valor_base_centavos)) return montar(final, null, "");
  return montar(final, d.valor_base_centavos, textoDesconto(d.origem, d.percentual));
}
