/**
 * Pagamento da OS em DUAS formas (ex.: parte em dinheiro, parte no Pix).
 * Lógica pura — sem React e sem banco — para os testes Deno.
 *
 * Modelo (Fase 1, migration 20261208120000_os_pagamento_duplo_base.sql), espelho de `vendas`:
 * - ordens_servico.segunda_forma_pagamento + valor_segunda_forma (as duas nulas ou
 *   as duas preenchidas; valor > 0; formas diferentes).
 * - A divisão vale só para o SALDO recebido na entrega (total − entrada). A entrada
 *   (sinal) continua um recebimento à parte, com a forma dela
 *   (avarias.dados_pagamento.forma_pagamento_entrada).
 * - 1ª forma = avarias.dados_pagamento.forma || ordens_servico.forma_pagamento (a
 *   mesma regra de sempre) e fica com saldo − valor_segunda_forma; a 2ª fica com
 *   valor_segunda_forma (limitado ao saldo, para nunca somar mais que a OS).
 *
 * Rateio: o mesmo do PDV (ratearDuasFormas em lib/formaPagamento.ts).
 * OS sem 2ª forma: todas as funções daqui devolvem exatamente o caso de uma forma.
 */
import { nomeFormaPagamento, ratearDuasFormas } from "@/lib/formaPagamento";
import {
  montarContaTaxaCartao,
  taxaDaSaida,
  type CalcularTaxa,
  type ContaTaxaCartao,
  type TaxaBandeira,
} from "@/lib/ordemServico/taxaCartaoSaida";

export const FORMAS_A_PRAZO_OS = ["a_prazo", "a_receber"] as const;

export function ehFormaAPrazoOS(forma: string | null | undefined): boolean {
  return !!forma && (FORMAS_A_PRAZO_OS as readonly string[]).includes(forma);
}

/** O que a regra lê de uma OS (subconjunto de ordens_servico). */
export interface OrdemPagamentoLike {
  total?: number | string | null;
  forma_pagamento?: string | null;
  segunda_forma_pagamento?: string | null;
  valor_segunda_forma?: number | string | null;
  avarias?: {
    dados_pagamento?: {
      forma?: string | null;
      entrada?: number | string | null;
      saldo_cancelado?: boolean;
    } | null;
  } | null;
}

export interface SegundaFormaOS {
  forma: string;
  valor: number;
}

export interface FatiaPagamentoOS {
  forma: string;
  valor: number;
  /** 1 = 1ª forma (o restante do saldo); 2 = 2ª forma (o valor informado). */
  posicao: 1 | 2;
}

const numero = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * 2ª forma gravada na OS, ou null quando não há (colunas nulas, ausentes — front
 * antes da migration — ou valor zero/negativo/inválido).
 */
export function lerSegundaFormaOS(ordem: OrdemPagamentoLike | null | undefined): SegundaFormaOS | null {
  const forma = ordem?.segunda_forma_pagamento;
  const valor = numero(ordem?.valor_segunda_forma);
  if (!forma || !(valor > 0)) return null;
  return { forma, valor };
}

/** Forma do saldo (1ª forma): a mesma regra de sempre. */
export function formaDoSaldoOS(ordem: OrdemPagamentoLike | null | undefined): string {
  return ordem?.avarias?.dados_pagamento?.forma || ordem?.forma_pagamento || "";
}

/** Saldo recebido na entrega = total − entrada (entrada limitada ao total). */
export function saldoNominalOS(ordem: OrdemPagamentoLike | null | undefined): number {
  const total = Math.max(0, numero(ordem?.total));
  const entrada = Math.min(Math.max(0, numero(ordem?.avarias?.dados_pagamento?.entrada)), total);
  return Math.max(0, total - entrada);
}

/**
 * Divide o saldo entre as duas formas. A 2ª fica com o valor informado, limitado
 * ao saldo (dado incoerente nunca soma mais que a OS); a 1ª com o restante.
 */
export function ratearSaldoOS(saldo: number, valorSegunda: number): { primeira: number; segunda: number } {
  const s = Math.max(0, numero(saldo));
  const v = Math.min(Math.max(0, numero(valorSegunda)), s);
  return ratearDuasFormas(s, v);
}

/** Fatias do saldo: uma só (forma do saldo) sem 2ª forma; duas com 2ª forma. */
export function fatiasDoSaldoOS(
  formaPrimeira: string,
  saldo: number,
  segunda: SegundaFormaOS | null,
): FatiaPagamentoOS[] {
  if (!segunda) return [{ forma: formaPrimeira, valor: saldo, posicao: 1 }];
  const { primeira, segunda: valorSegunda } = ratearSaldoOS(saldo, segunda.valor);
  return [
    { forma: formaPrimeira, valor: primeira, posicao: 1 },
    { forma: segunda.forma, valor: valorSegunda, posicao: 2 },
  ];
}

/**
 * Reparte um valor já recebido (≤ saldo) entre as fatias, sem nunca passar do
 * valor de cada uma: primeiro as fatias pagas na hora, depois a fatia a prazo.
 * Assim, enquanto a conta a receber está pendente, só as fatias pagas aparecem.
 * O que sobrar (dado incoerente) vai para a 1ª fatia: a soma é sempre `recebido`.
 */
export function distribuirRecebidoNasFatias(recebido: number, fatias: FatiaPagamentoOS[]): FatiaPagamentoOS[] {
  let resto = Math.max(0, numero(recebido));
  const ordem = [...fatias.filter((f) => !ehFormaAPrazoOS(f.forma)), ...fatias.filter((f) => ehFormaAPrazoOS(f.forma))];
  const porPosicao = new Map<number, number>();
  for (const f of ordem) {
    const parte = Math.min(resto, Math.max(0, f.valor));
    porPosicao.set(f.posicao, parte);
    resto -= parte;
  }
  if (resto > 0 && fatias.length > 0) {
    const p = fatias[0].posicao;
    porPosicao.set(p, (porPosicao.get(p) ?? 0) + resto);
  }
  return fatias.map((f) => ({ ...f, valor: porPosicao.get(f.posicao) ?? 0 }));
}

// ── Validação (usada pelas telas na Fase 2) ─────────────────────────────────

export interface EntradaValidacaoPagamentoDuplo {
  formaPrimeira: string | null | undefined;
  formaSegunda: string | null | undefined;
  /** null/undefined/"" = não informado. */
  valorSegunda: number | string | null | undefined;
  /** Valor a receber na entrega (saldo). */
  saldo: number;
  /** Formata o valor nas mensagens (padrão: R$ 0,00). */
  formatar?: (v: number) => string;
}

const formatarPadrao = (v: number) =>
  `R$ ${v.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

/** Mensagens em português; lista vazia = válido (inclusive sem 2ª forma). */
export function validarPagamentoDuploOS(e: EntradaValidacaoPagamentoDuplo): string[] {
  const formatar = e.formatar ?? formatarPadrao;
  const temForma = !!e.formaSegunda;
  const informado = e.valorSegunda !== null && e.valorSegunda !== undefined && String(e.valorSegunda).trim() !== "";
  if (!temForma && !informado) return [];

  const erros: string[] = [];
  const valor = informado ? Number(e.valorSegunda) : NaN;

  if (!temForma) erros.push("Escolha a segunda forma de pagamento.");
  if (!e.formaPrimeira) erros.push("Escolha a primeira forma de pagamento.");

  if (!informado || !Number.isFinite(valor)) {
    erros.push("Informe o valor da segunda forma de pagamento.");
  } else if (valor === 0) {
    erros.push("O valor da segunda forma não pode ser zero.");
  } else if (valor < 0) {
    erros.push("O valor da segunda forma não pode ser negativo.");
  } else if (valor >= e.saldo) {
    erros.push(`O valor da segunda forma precisa ser menor que o valor a receber (${formatar(e.saldo)}).`);
  }

  if (temForma && e.formaPrimeira && e.formaSegunda === e.formaPrimeira) {
    erros.push("A segunda forma de pagamento precisa ser diferente da primeira.");
  } else if (ehFormaAPrazoOS(e.formaPrimeira) && ehFormaAPrazoOS(e.formaSegunda)) {
    erros.push("Só uma das duas formas pode ficar a prazo.");
  }
  return erros;
}

// ── Rótulo ("Dinheiro + PIX") ───────────────────────────────────────────────

/** Nome das formas como o PDV mostra no recibo: "1ª + 2ª", ou só a 1ª. */
export function rotuloFormasOS(
  formaPrimeira: string | null | undefined,
  formaSegunda?: string | null,
  nomes?: Parameters<typeof nomeFormaPagamento>[2],
): string {
  const primeira = nomeFormaPagamento(formaPrimeira, null, nomes);
  return formaSegunda ? `${primeira} + ${nomeFormaPagamento(formaSegunda, null, nomes)}` : primeira;
}

// ── Conta a receber na entrega (Fase 2 liga na tela) ─────────────────────────

export interface PlanoRecebimentoEntregaOS {
  /** Fatias do saldo (1 ou 2). */
  fatias: FatiaPagamentoOS[];
  /** Fatia que fica a prazo (só ela vira conta a receber). 0 = nada a prazo. */
  valorAPrazo: number;
  formaAPrazo: string | null;
  /** Recebido agora na entrega (fatias pagas na hora). */
  recebidoNaEntrega: number;
  /** Entrada + recebido na entrega. */
  recebidoAteAgora: number;
  /** "manter_pendente" quando sobra fatia a prazo; senão "quitar". */
  modo: "quitar" | "manter_pendente";
}

/**
 * Números da conta a receber na entrega. Uma forma: igual a hoje (forma a prazo
 * deixa o saldo inteiro pendente; outra forma quita). Duas formas: só a fatia a
 * prazo fica pendente; a outra é recebida agora.
 */
export function planejarRecebimentoEntregaOS(ordem: OrdemPagamentoLike): PlanoRecebimentoEntregaOS {
  const saldo = saldoNominalOS(ordem);
  const entrada = Math.max(0, numero(ordem.total)) - saldo;
  const fatias = fatiasDoSaldoOS(formaDoSaldoOS(ordem), saldo, lerSegundaFormaOS(ordem));
  const aPrazo = fatias.find((f) => ehFormaAPrazoOS(f.forma) && f.valor > 0) ?? null;
  const valorAPrazo = aPrazo ? aPrazo.valor : 0;
  const recebidoNaEntrega = saldo - valorAPrazo;
  return {
    fatias,
    valorAPrazo,
    formaAPrazo: aPrazo ? aPrazo.forma : null,
    recebidoNaEntrega,
    recebidoAteAgora: entrada + recebidoNaEntrega,
    modo: valorAPrazo > 0 ? "manter_pendente" : "quitar",
  };
}

/**
 * Fatias para a quitação da conta na entrega (quitarContaReceberDaOS): só OS em
 * duas formas sem parte a prazo. Uma forma, ou parte a prazo (essa vai por
 * registrarParteAPrazoContaOS) → undefined, e a quitação segue com uma forma.
 */
export function fatiasQuitacaoEntregaOS(
  plano: PlanoRecebimentoEntregaOS | null | undefined,
): FatiaPagamentoOS[] | undefined {
  if (!plano || plano.modo !== "quitar" || plano.fatias.length < 2) return undefined;
  return plano.fatias;
}

// ── Taxa de cartão por fatia (Fase 2 liga na tela) ──────────────────────────

export interface FatiaCartaoEntrada extends FatiaPagamentoOS {
  /** Bandeira escolhida para esta fatia ("nenhuma"/vazio = sem taxa). */
  bandeiraId: string | null | undefined;
  /** Parcelas desta fatia (só contam no crédito parcelado, como hoje). */
  parcelas: number;
}

export interface TaxaDaFatia<T extends TaxaBandeira> {
  fatia: FatiaCartaoEntrada;
  taxa: T | null;
  percentual: number;
  valor: number;
}

/**
 * Taxa de cada fatia com a regra de sempre (taxaDaSaida): base = valor da fatia,
 * taxa da forma da fatia (débito, crédito, parcelado); dinheiro, Pix e a prazo
 * não pagam taxa.
 */
export function taxasCartaoPorFatiaOS<T extends TaxaBandeira>(p: {
  fatias: FatiaCartaoEntrada[];
  taxasAtivas: readonly T[];
  calcularTaxa: CalcularTaxa<T>;
}): TaxaDaFatia<T>[] {
  return p.fatias.map((fatia) => {
    const r = taxaDaSaida({
      forma: fatia.forma,
      taxasAtivas: p.taxasAtivas,
      bandeiraId: fatia.bandeiraId,
      parcelas: fatia.parcelas,
      base: fatia.valor,
      saldoAPrazo: ehFormaAPrazoOS(fatia.forma),
      calcularTaxa: p.calcularTaxa,
    });
    return { fatia, taxa: r.taxa, percentual: r.percentual, valor: r.valor };
  });
}

/** Uma conta "Taxa de Cartão" por fatia com taxa > 0 (mesmo formato de hoje, base = fatia). */
export function montarContasTaxaCartaoOS<T extends TaxaBandeira>(
  taxas: TaxaDaFatia<T>[],
  ctx: { numeroOS: string; dataCaixa: string; userId: string; empresaId: string | null; formatar: (v: number) => string },
): ContaTaxaCartao[] {
  return taxas
    .filter((t): t is TaxaDaFatia<T> & { taxa: T } => !!t.taxa && t.valor > 0)
    .map((t) =>
      montarContaTaxaCartao({
        bandeira: t.taxa.bandeira,
        numeroOS: ctx.numeroOS,
        percentual: t.percentual,
        valorTaxa: t.valor,
        base: t.fatia.valor,
        dataCaixa: ctx.dataCaixa,
        userId: ctx.userId,
        empresaId: ctx.empresaId,
        formatar: ctx.formatar,
      }),
    );
}

/** Duplicidade por fatia: já existe conta "Taxa de Cartão" da OS com a mesma descrição. */
export function contaTaxaJaLancada(
  existentes: ReadonlyArray<{ categoria?: string | null; os_numero?: string | null; descricao?: string | null }> | null | undefined,
  conta: Pick<ContaTaxaCartao, "categoria" | "os_numero" | "descricao">,
): boolean {
  return (existentes ?? []).some(
    (c) => c.categoria === conta.categoria && c.os_numero === conta.os_numero && c.descricao === conta.descricao,
  );
}
