/**
 * Texto da forma de pagamento da OS nas impressões e no detalhe do Extrato
 * (Fase 3 do pagamento em duas formas). Lógica pura, sem React e sem banco.
 *
 * - OS SEM 2ª forma: as impressões continuam com exatamente o que mostravam antes
 *   (ordens_servico.forma_pagamento cru, byte a byte). Nada muda.
 * - OS COM 2ª forma: "R$ 70,00 em Dinheiro + R$ 50,00 em PIX". Os valores são a
 *   divisão do SALDO (total − entrada) feita por fatiasDoSaldoOS, a mesma regra do
 *   caixa e das contas; a entrada não entra no texto. Os nomes vêm de
 *   nomeFormaPagamento (o mesmo do PDV e do Extrato: "PIX", "Dinheiro"...).
 */
import { nomeFormaPagamento } from "@/lib/formaPagamento";
import {
  fatiasDoSaldoOS,
  formaDoSaldoOS,
  lerSegundaFormaOS,
  saldoNominalOS,
  type OrdemPagamentoLike,
} from "@/lib/ordemServico/pagamentoOS";

export type FormatarMoeda = (valor: number) => string;

/** Mesmo formato do formatCurrency/formatarMoeda das impressões ("R$ 70,00"). */
const formatarPadrao: FormatarMoeda = (valor) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(valor);

export interface FatiaRotuladaOS {
  forma: string;
  /** Nome amigável (nomeFormaPagamento). */
  nome: string;
  valor: number;
  posicao: 1 | 2;
}

/** Fatias do saldo com o nome de cada forma; null quando a OS não tem 2ª forma. */
export function fatiasRotuladasOS(ordem: OrdemPagamentoLike | null | undefined): FatiaRotuladaOS[] | null {
  const segunda = lerSegundaFormaOS(ordem);
  if (!segunda) return null;
  return fatiasDoSaldoOS(formaDoSaldoOS(ordem), saldoNominalOS(ordem), segunda).map((f) => ({
    forma: f.forma,
    nome: nomeFormaPagamento(f.forma),
    valor: f.valor,
    posicao: f.posicao,
  }));
}

/**
 * Linhas da forma de pagamento para impressão estreita (cupom 80 mm):
 * - sem 2ª forma: [forma_pagamento cru] (ou [] sem forma), como antes;
 * - com 2ª forma: ["R$ 70,00 em Dinheiro", "+ R$ 50,00 em PIX"].
 */
export function linhasFormasPagamentoOS(
  ordem: OrdemPagamentoLike | null | undefined,
  formatar: FormatarMoeda = formatarPadrao,
): string[] {
  const fatias = fatiasRotuladasOS(ordem);
  if (!fatias) return ordem?.forma_pagamento ? [ordem.forma_pagamento] : [];
  return fatias.map((f, i) => `${i > 0 ? "+ " : ""}${formatar(f.valor)} em ${f.nome}`);
}

/**
 * Texto da forma de pagamento numa linha só (A4, PDF, OSPrintLayout).
 * null = não há o que mostrar (as impressões escondem o bloco, como antes).
 */
export function textoFormasPagamentoOS(
  ordem: OrdemPagamentoLike | null | undefined,
  formatar: FormatarMoeda = formatarPadrao,
): string | null {
  const linhas = linhasFormasPagamentoOS(ordem, formatar);
  return linhas.length > 0 ? linhas.join(" ") : null;
}

/** Parcelas de cada fatia, para o sufixo " em 3×" (só quando > 1). */
export interface ParcelasFatiasOS {
  primeira?: number | string | null;
  segunda?: number | string | null;
}

const sufixoParcelas = (p: number | string | null | undefined) => {
  const n = Math.trunc(Number(p));
  return Number.isFinite(n) && n > 1 ? ` em ${n}×` : "";
};

/**
 * Composição para o detalhe do Extrato: "Dinheiro R$ 70,00 + PIX R$ 50,00".
 * null quando a OS não tem 2ª forma (o Extrato mostra a forma única como antes).
 */
export function composicaoFormasExtratoOS(
  ordem: OrdemPagamentoLike | null | undefined,
  formatar: FormatarMoeda = formatarPadrao,
  parcelas: ParcelasFatiasOS = {},
): string | null {
  const fatias = fatiasRotuladasOS(ordem);
  if (!fatias) return null;
  return fatias
    .map((f) => `${f.nome} ${formatar(f.valor)}${sufixoParcelas(f.posicao === 1 ? parcelas.primeira : parcelas.segunda)}`)
    .join(" + ");
}
