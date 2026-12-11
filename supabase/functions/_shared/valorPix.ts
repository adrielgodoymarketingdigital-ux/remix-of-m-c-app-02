/**
 * Valor final do PIX de assinatura — programa de indicação, fase 2.
 * Função PURA (sem banco, sem rede, sem log): quem chama busca a faixa
 * (indicacao_desconto_percentual) e o cupom, e grava o resultado.
 *
 * Regras (decisões do dono, 2026-12-11):
 * - valor-base = preço de tabela ou o resultado do pro-rata do upgrade
 *   (já calculado por quem chama, com o mínimo de R$ 1,00).
 * - Indicação SÓ em plano MENSAL; desconto = floor(base × faixa / 100).
 * - Cupom: o mesmo cálculo de hoje (percent: Math.round(base × valor/100),
 *   aceitando percentual decimal; flat: valor em centavos, inteiro) — os
 *   cupons não mudam de preço.
 * - Cupom e indicação NÃO somam: cada um é limitado a base − 100 e vale o
 *   MAIOR; empate = cupom (o validar-cupom já gastou o uso dele).
 * - Valor final nunca abaixo de 100 centavos.
 * - Faixa fora de {0, 10, 15, 20} é saneada para a faixa válida logo abaixo
 *   (25 → 20, 12 → 10, negativo/NaN/infinito → 0). Entradas inválidas
 *   (valor-base negativo, decimal ou abaixo de 100, plano desconhecido,
 *   cupom com tipo desconhecido, valor negativo/não finito ou flat decimal)
 *   lançam erro.
 */
import { PRECOS_CENTAVOS, type PlanoTipoPago } from "./planos-config.ts";

export const VALOR_MINIMO_CENTAVOS = 100;
export const FAIXA_MAXIMA_INDICACAO = 20;
export const FAIXAS_INDICACAO = [0, 10, 15, 20] as const;

export const PLANOS_COM_DESCONTO_INDICACAO: readonly PlanoTipoPago[] = [
  "basico_mensal",
  "intermediario_mensal",
  "profissional_mensal",
  "profissional_ultra_mensal",
];

export type OrigemDesconto = "indicacao" | "cupom" | "nenhum";
export type TipoCupom = "percent" | "flat";

export interface CupomDesconto {
  tipo: TipoCupom;
  /** percent: 0–100 (pode ser decimal); flat: centavos (inteiro). */
  valor: number;
}

export interface EntradaValorPix {
  /** Centavos, já pós pro-rata. Inteiro ≥ 100. */
  valorBaseCentavos: number;
  plano: string;
  cupom?: CupomDesconto | null;
  /** Faixa vinda de indicacao_desconto_percentual (0/10/15/20). */
  faixaIndicacao?: number | null;
}

export interface ResultadoValorPix {
  valorFinal: number;
  valorBase: number;
  descontoOrigem: OrigemDesconto;
  descontoCentavos: number;
  /** Faixa aplicável a este PIX (0 em plano anual), mesmo se o cupom ganhou. */
  descontoIndicacaoPercent: number;
  /** Desconto de indicação aplicado (0 se o cupom ganhou). */
  descontoIndicacaoCentavos: number;
}

const PLANOS_CONHECIDOS = new Set<string>(Object.keys(PRECOS_CENTAVOS));
const PLANOS_MENSAIS = new Set<string>(PLANOS_COM_DESCONTO_INDICACAO);

export function sanearFaixa(faixa: number | null | undefined): number {
  if (typeof faixa !== "number" || !Number.isFinite(faixa) || faixa <= 0) return 0;
  if (faixa >= FAIXA_MAXIMA_INDICACAO) return FAIXA_MAXIMA_INDICACAO;
  if (faixa >= 15) return 15;
  if (faixa >= 10) return 10;
  return 0;
}

function descontoDoCupom(base: number, cupom: CupomDesconto | null): number {
  if (!cupom) return 0;
  if (typeof cupom.valor !== "number" || !Number.isFinite(cupom.valor) || cupom.valor < 0) {
    throw new Error("Cupom com valor inválido.");
  }
  if (cupom.tipo === "percent") return Math.round(base * (cupom.valor / 100));
  if (cupom.tipo === "flat") {
    if (!Number.isSafeInteger(cupom.valor)) throw new Error("Cupom com valor inválido.");
    return cupom.valor;
  }
  throw new Error("Cupom com tipo desconhecido.");
}

export function calcularValorPix(entrada: EntradaValorPix): ResultadoValorPix {
  const base = entrada.valorBaseCentavos;
  if (!Number.isSafeInteger(base) || base < VALOR_MINIMO_CENTAVOS) {
    throw new Error("Valor-base do PIX inválido.");
  }
  if (!PLANOS_CONHECIDOS.has(entrada.plano)) {
    throw new Error("Plano desconhecido.");
  }

  const descontoCupomBruto = descontoDoCupom(base, entrada.cupom ?? null);
  const percent = PLANOS_MENSAIS.has(entrada.plano) ? sanearFaixa(entrada.faixaIndicacao) : 0;
  const descontoIndicacaoBruto = Math.floor((base * percent) / 100);

  const limite = base - VALOR_MINIMO_CENTAVOS;
  const cupomEfetivo = Math.min(descontoCupomBruto, limite);
  const indicacaoEfetiva = Math.min(descontoIndicacaoBruto, limite);

  let origem: OrigemDesconto = "nenhum";
  let desconto = 0;
  if (indicacaoEfetiva > cupomEfetivo) {
    origem = "indicacao";
    desconto = indicacaoEfetiva;
  } else if (cupomEfetivo > 0) {
    origem = "cupom";
    desconto = cupomEfetivo;
  }

  return {
    valorFinal: base - desconto,
    valorBase: base,
    descontoOrigem: origem,
    descontoCentavos: desconto,
    descontoIndicacaoPercent: percent,
    descontoIndicacaoCentavos: origem === "indicacao" ? desconto : 0,
  };
}
