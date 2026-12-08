/**
 * Texto da forma de pagamento da OS nas impressões e no detalhe do Extrato.
 * Lógica pura, sem React e sem banco.
 *
 * - Nomes sempre amigáveis (nomeFormaPagamento: "PIX", "Dinheiro", "Crédito Parcelado"...),
 *   com 1 ou 2 formas.
 * - OS de 1 forma sem entrada: só o nome da forma (ordens_servico.forma_pagamento), como
 *   antes, mas com o nome amigável no lugar do código.
 * - OS com 2ª forma: "R$ 70,00 em Dinheiro + R$ 50,00 em PIX" (divisão do SALDO feita por
 *   fatiasDoSaldoOS, a mesma regra do caixa e das contas).
 * - OS com entrada (avarias.dados_pagamento.entrada > 0): a entrada vem primeiro, como uma
 *   parte, para a soma bater com o TOTAL impresso (ordem.total):
 *   "Entrada R$ 50,00 em PIX + R$ 70,00 em Dinheiro". A forma da entrada é a gravada em
 *   avarias.dados_pagamento.forma_pagamento_entrada; sem ela (OS Simplificada, OS antiga),
 *   sai "Entrada R$ 50,00" sem forma. Se a soma das partes não fechar ao centavo com o
 *   total, volta ao texto sem entrada e registra console.warn.
 */
import { nomeFormaPagamento } from "@/lib/formaPagamento";
import {
  fatiasDoSaldoOS,
  formaDoSaldoOS,
  lerSegundaFormaOS,
  saldoNominalOS,
  type OrdemPagamentoLike,
} from "@/lib/ordemServico/pagamentoOS";

/** OrdemPagamentoLike + a forma da entrada (avarias.dados_pagamento.forma_pagamento_entrada). */
export type OrdemTextoPagamentoLike = OrdemPagamentoLike & {
  avarias?: { dados_pagamento?: { forma_pagamento_entrada?: string | null } | null } | null;
};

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

export interface EntradaOS {
  valor: number;
  /** Código gravado (forma_pagamento_entrada) ou null quando não foi guardado. */
  forma: string | null;
  /** Nome amigável da forma, ou null quando a forma não foi guardada. */
  nome: string | null;
}

/** Entrada (sinal) da OS, ou null quando não há (zero, negativa, inválida ou ausente). */
export function entradaDaOS(ordem: OrdemTextoPagamentoLike | null | undefined): EntradaOS | null {
  const dados = ordem?.avarias?.dados_pagamento;
  const valor = Number(dados?.entrada ?? 0);
  if (!Number.isFinite(valor) || !(valor > 0)) return null;
  const forma = dados?.forma_pagamento_entrada || null;
  return { valor, forma, nome: forma ? nomeFormaPagamento(forma) : null };
}

const centavos = (valor: number) => Math.round(valor * 100);

const ROTULO_ENTRADA = "Entrada";

/**
 * Cupom 80 mm: com 2 formas ou com entrada, o título fica sozinho na linha e cada parte
 * vai embaixo, na largura toda (ao lado do título não cabe). 1 forma: ao lado do título.
 */
export function formasPagamentoEmBlocoOS(linhas: readonly string[]): boolean {
  return linhas.length > 1 || (linhas[0] ?? "").startsWith(`${ROTULO_ENTRADA} `);
}

/** Linhas sem a entrada: o nome da forma única, ou a divisão do saldo em duas formas. */
function linhasSemEntrada(ordem: OrdemTextoPagamentoLike | null | undefined, formatar: FormatarMoeda): string[] {
  const fatias = fatiasRotuladasOS(ordem);
  if (!fatias) return ordem?.forma_pagamento ? [nomeFormaPagamento(ordem.forma_pagamento)] : [];
  return fatias.map((f, i) => `${i > 0 ? "+ " : ""}${formatar(f.valor)} em ${f.nome}`);
}

/**
 * Linhas da forma de pagamento, uma parte por linha (cupom 80 mm e PDF térmico):
 * - 1 forma: ["PIX"] (ou [] sem forma: o bloco continua escondido);
 * - 2 formas: ["R$ 70,00 em Dinheiro", "+ R$ 50,00 em PIX"];
 * - com entrada: ["Entrada R$ 50,00 em PIX", "+ R$ 70,00 em Dinheiro"] (as partes somam o total).
 */
export function linhasFormasPagamentoOS(
  ordem: OrdemTextoPagamentoLike | null | undefined,
  formatar: FormatarMoeda = formatarPadrao,
): string[] {
  const semEntrada = linhasSemEntrada(ordem, formatar);
  const entrada = entradaDaOS(ordem);
  if (semEntrada.length === 0 || !entrada) return semEntrada;

  // Saldo = total − entrada, dividido como sempre (fatiasDoSaldoOS). Parte zerada (OS toda
  // paga na entrada) não aparece: não soma nada e só confundiria.
  const saldo = fatiasDoSaldoOS(formaDoSaldoOS(ordem), saldoNominalOS(ordem), lerSegundaFormaOS(ordem))
    .filter((f) => centavos(f.valor) > 0);
  const totalImpresso = Math.max(0, Number(ordem?.total ?? 0) || 0);
  const soma = centavos(entrada.valor) + saldo.reduce((s, f) => s + centavos(f.valor), 0);
  if (soma !== centavos(totalImpresso)) {
    console.warn("[textoFormasPagamentoOS] entrada + saldo não fecham com o total; texto sem a entrada", {
      total: totalImpresso,
      entrada: entrada.valor,
      partes: saldo.map((f) => f.valor),
    });
    return semEntrada;
  }
  return [
    `${ROTULO_ENTRADA} ${formatar(entrada.valor)}${entrada.nome ? ` em ${entrada.nome}` : ""}`,
    ...saldo.map((f) => `+ ${formatar(f.valor)} em ${nomeFormaPagamento(f.forma)}`),
  ];
}

/**
 * Texto da forma de pagamento numa linha só (A4, PDF, OSPrintLayout).
 * null = não há o que mostrar (as impressões escondem o bloco, como antes).
 */
export function textoFormasPagamentoOS(
  ordem: OrdemTextoPagamentoLike | null | undefined,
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
