/**
 * Pagamento da OS em DUAS formas — o lado da TELA (Fase 2): estado do
 * interruptor "Dividir em duas formas", validação, o que vai para o banco
 * (colunas + espelho em avarias.dados_pagamento) e as fatias para a taxa de
 * cartão. Lógica pura (sem React e sem banco) para os testes Deno.
 *
 * Regra de ouro: com a divisão DESLIGADA nada muda — as funções devolvem o
 * mesmo objeto/payload de antes (nem as chaves novas aparecem), a não ser que
 * a OS JÁ tivesse uma 2ª forma gravada: aí ela é limpa (de 2 formas para 1).
 */
import {
  ehFormaAPrazoOS,
  fatiasDoSaldoOS,
  lerSegundaFormaOS,
  ratearSaldoOS,
  validarPagamentoDuploOS,
  contaTaxaJaLancada,
  taxasCartaoPorFatiaOS,
  type FatiaCartaoEntrada,
  type TaxaDaFatia,
  type OrdemPagamentoLike,
  type SegundaFormaOS,
} from "@/lib/ordemServico/pagamentoOS";
import {
  CATEGORIA_TAXA_CARTAO,
  mostraParcelas,
  parcelasIniciais,
  parcelasPadraoDaForma,
  type CalcularTaxa,
  type ContaTaxaCartao,
  type TaxaBandeira,
} from "@/lib/ordemServico/taxaCartaoSaida";

export interface EstadoPagamentoDuploOS {
  /** Interruptor "Dividir em duas formas". */
  ativo: boolean;
  /** 2ª forma ("" = ainda não escolhida). */
  formaSegunda: string;
  /** Valor pago na 2ª forma (null = não informado). */
  valorSegunda: number | null;
  /** Parcelas da 2ª forma (só contam no crédito / crédito parcelado). */
  parcelasSegunda: number;
  /** Bandeira da 2ª forma, quando é cartão (só tela; não é gravada, como a da 1ª). */
  bandeiraSegunda: string;
}

export const PAGAMENTO_DUPLO_DESLIGADO: Readonly<EstadoPagamentoDuploOS> = Object.freeze({
  ativo: false,
  formaSegunda: "",
  valorSegunda: null,
  parcelasSegunda: 1,
  bandeiraSegunda: "",
});

const arred = (v: number) => Math.round(v * 100) / 100;

type OrdemComEspelho = OrdemPagamentoLike & {
  avarias?: { dados_pagamento?: { parcelas_segunda_forma?: number | string | null } | null } | null;
};

/** Estado inicial ao abrir uma OS: o que estiver gravado nas colunas (sem 2ª forma = desligado). */
export function estadoPagamentoDuploDaOS(ordem: OrdemComEspelho | null | undefined): EstadoPagamentoDuploOS {
  const segunda = lerSegundaFormaOS(ordem);
  if (!segunda) return { ...PAGAMENTO_DUPLO_DESLIGADO };
  const gravadas = ordem?.avarias?.dados_pagamento?.parcelas_segunda_forma;
  return {
    ativo: true,
    formaSegunda: segunda.forma,
    valorSegunda: segunda.valor,
    parcelasSegunda:
      gravadas != null && mostraParcelas(segunda.forma)
        ? parcelasIniciais(gravadas)
        : parcelasPadraoDaForma(segunda.forma, undefined),
    bandeiraSegunda: "",
  };
}

/** 2ª forma que vale para gravar/calcular: só com o interruptor ligado, forma e valor > 0. */
export function segundaFormaDoEstadoOS(estado: EstadoPagamentoDuploOS | null | undefined): SegundaFormaOS | null {
  if (!estado?.ativo || !estado.formaSegunda) return null;
  const valor = Number(estado.valorSegunda);
  if (!Number.isFinite(valor) || !(valor > 0)) return null;
  return { forma: estado.formaSegunda, valor: arred(valor) };
}

/** Mensagens em português; vazio = pode salvar (sempre vazio com a divisão desligada). */
export function validarEstadoPagamentoDuploOS(
  estado: EstadoPagamentoDuploOS | null | undefined,
  formaPrimeira: string | null | undefined,
  saldo: number,
): string[] {
  if (!estado?.ativo) return [];
  const erros = validarPagamentoDuploOS({
    formaPrimeira,
    formaSegunda: estado.formaSegunda || null,
    valorSegunda: estado.valorSegunda,
    saldo,
  });
  if (erros.length > 0) return erros;
  // Interruptor ligado sem nada preenchido: a validação da Fase 1 trata como "sem 2ª forma".
  if (!segundaFormaDoEstadoOS(estado)) {
    return ["Escolha a segunda forma de pagamento.", "Informe o valor da segunda forma de pagamento."];
  }
  return [];
}

/** "Restante na 1ª forma": saldo − valor da 2ª (a 2ª limitada ao saldo, como no caixa). */
export function restanteNaPrimeiraFormaOS(saldo: number, estado: EstadoPagamentoDuploOS | null | undefined): number {
  const segunda = segundaFormaDoEstadoOS(estado);
  return segunda ? ratearSaldoOS(saldo, segunda.valor).primeira : Math.max(0, saldo);
}

export interface ColunasSegundaFormaGravar {
  segunda_forma_pagamento?: string | null;
  valor_segunda_forma?: number | null;
}

/**
 * Colunas para o INSERT/UPDATE de ordens_servico:
 * - divisão ligada → as duas preenchidas;
 * - desligada e a OS tinha 2ª forma → as duas nulas (de 2 formas para 1);
 * - desligada e a OS não tinha → {} (o payload fica exatamente o de antes e
 *   funciona mesmo antes da migration).
 */
export function colunasSegundaFormaParaGravar(
  estado: EstadoPagamentoDuploOS | null | undefined,
  antes?: OrdemPagamentoLike | null,
): ColunasSegundaFormaGravar {
  const segunda = segundaFormaDoEstadoOS(estado);
  if (segunda) return { segunda_forma_pagamento: segunda.forma, valor_segunda_forma: segunda.valor };
  const tinha = (antes?.segunda_forma_pagamento ?? null) !== null || (antes?.valor_segunda_forma ?? null) !== null;
  return tinha ? { segunda_forma_pagamento: null, valor_segunda_forma: null } : {};
}

export interface EspelhoSegundaFormaDP {
  segunda_forma?: string;
  valor_segunda_forma?: number;
  parcelas_segunda_forma?: number;
}

/**
 * Espelho em avarias.dados_pagamento, no padrão de forma/parcelas:
 * segunda_forma, valor_segunda_forma e parcelas_segunda_forma (só crédito /
 * crédito parcelado). Desligada: devolve o MESMO objeto quando ele não tem as
 * chaves (nada muda); se tinha, devolve uma cópia sem elas.
 */
export function dadosPagamentoComSegundaForma<D extends object>(
  dp: D,
  estado: EstadoPagamentoDuploOS | null | undefined,
): D & EspelhoSegundaFormaDP {
  const atual = dp as D & EspelhoSegundaFormaDP;
  const segunda = segundaFormaDoEstadoOS(estado);
  const temChave = "segunda_forma" in atual || "valor_segunda_forma" in atual || "parcelas_segunda_forma" in atual;
  if (!segunda && !temChave) return atual;
  const { segunda_forma: _f, valor_segunda_forma: _v, parcelas_segunda_forma: _p, ...resto } = atual;
  if (!segunda) return resto as D;
  return {
    ...(resto as D),
    segunda_forma: segunda.forma,
    valor_segunda_forma: segunda.valor,
    ...(mostraParcelas(segunda.forma) ? { parcelas_segunda_forma: estado!.parcelasSegunda } : {}),
  };
}

/**
 * Mostra/grava o vencimento do "a prazo": a 1ª forma é "a_prazo" (regra de
 * sempre) ou a 2ª forma da divisão é "a_prazo".
 */
export function temAPrazoNoPagamentoOS(
  formaPrimeira: string | null | undefined,
  estado: EstadoPagamentoDuploOS | null | undefined,
): boolean {
  if (formaPrimeira === "a_prazo") return true;
  return segundaFormaDoEstadoOS(estado)?.forma === "a_prazo";
}

/** Alguma das duas formas é a prazo (a_prazo/a_receber)? Só com a divisão ligada. */
export function divisaoTemParteAPrazoOS(
  formaPrimeira: string | null | undefined,
  estado: EstadoPagamentoDuploOS | null | undefined,
): boolean {
  const segunda = segundaFormaDoEstadoOS(estado);
  return !!segunda && (ehFormaAPrazoOS(formaPrimeira) || ehFormaAPrazoOS(segunda.forma));
}

/** Fatias do saldo com bandeira e parcelas de cada uma (entrada de taxasCartaoPorFatiaOS). */
export function fatiasCartaoDoPagamentoOS(p: {
  formaPrimeira: string;
  saldo: number;
  estado: EstadoPagamentoDuploOS | null | undefined;
  bandeiraPrimeira: string | null | undefined;
  parcelasPrimeira: number;
}): FatiaCartaoEntrada[] {
  return fatiasDoSaldoOS(p.formaPrimeira, p.saldo, segundaFormaDoEstadoOS(p.estado)).map((f) => ({
    ...f,
    bandeiraId: f.posicao === 1 ? p.bandeiraPrimeira : p.estado?.bandeiraSegunda,
    parcelas: f.posicao === 1 ? p.parcelasPrimeira : (p.estado?.parcelasSegunda ?? 1),
  }));
}

/** Taxa de cada fatia (1ª e 2ª forma) com a regra de taxasCartaoPorFatiaOS: base = valor da fatia. */
export function taxasDoPagamentoDuploOS<T extends TaxaBandeira>(p: {
  formaPrimeira: string;
  saldo: number;
  estado: EstadoPagamentoDuploOS | null | undefined;
  bandeiraPrimeira: string | null | undefined;
  parcelasPrimeira: number;
  taxasAtivas: readonly T[];
  calcularTaxa: CalcularTaxa<T>;
}): TaxaDaFatia<T>[] {
  return taxasCartaoPorFatiaOS({
    fatias: fatiasCartaoDoPagamentoOS(p),
    taxasAtivas: p.taxasAtivas,
    calcularTaxa: p.calcularTaxa,
  });
}

/**
 * Trava de duplicidade da taxa por fatia. Recebe as contas "Taxa de Cartão" que
 * a OS já tem e as que seriam lançadas agora:
 * - existe taxa da OS em outro formato (lançada como uma conta só, ou com outra
 *   bandeira/valor) → não lança nada: a regra de sempre (uma OS, uma taxa);
 * - senão lança só as que ainda não existem (contaTaxaJaLancada, pela descrição).
 */
export function contasTaxaParaLancarOS(
  existentes: ReadonlyArray<{ categoria?: string | null; os_numero?: string | null; descricao?: string | null }> | null | undefined,
  novas: ContaTaxaCartao[],
): ContaTaxaCartao[] {
  if (novas.length === 0) return [];
  const numeroOS = novas[0].os_numero;
  const descricoesNovas = new Set(novas.map((c) => c.descricao));
  const daOS = (existentes ?? []).filter((c) => c.categoria === CATEGORIA_TAXA_CARTAO && c.os_numero === numeroOS);
  if (daOS.some((c) => !descricoesNovas.has(c.descricao ?? ""))) return [];
  return novas.filter((c) => !contaTaxaJaLancada(daOS, c));
}
