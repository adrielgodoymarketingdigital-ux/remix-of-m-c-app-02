/**
 * avarias.dados_pagamento gravado ao criar/editar a OS (assistente) e ao criar a
 * OS simplificada. Extraído de handleSubmitOrdemServico.ts e de
 * DialogOrdemServicoSimplificada.tsx SEM mudar a regra, para o teste
 * "antes x depois" (scripts/os-pagamento-duplo/referencia/dadosPagamentoOrigemMain.ts).
 * Única novidade: o espelho da 2ª forma (dadosPagamentoComSegundaForma), que com a
 * divisão desligada devolve o mesmo objeto, e o vencimento do "a prazo" também
 * quando a parte a prazo é a 2ª forma.
 */
import type { DadosPagamento } from "@/types/ordem-servico";
import {
  dadosPagamentoComSegundaForma,
  temAPrazoNoPagamentoOS,
  type EstadoPagamentoDuploOS,
} from "@/lib/ordemServico/pagamentoDuploTelaOS";

/** Campos do formulário do assistente que o pagamento lê (subconjunto de FormData). */
export interface FormPagamentoWizardOS {
  formaPagamento: string;
  numeroParcelas: number;
  desconto: number;
  valorEntrada: number;
  mostrarEntrada: boolean;
  formaPagamentoEntrada: string;
  dataVencimentoPrazo?: Date;
  semDataDefinida: boolean;
  pagamentoDuplo?: EstadoPagamentoDuploOS;
}

export function montarDadosPagamentoWizardOS(
  formData: FormPagamentoWizardOS,
  subtotal: number,
  total: number,
): DadosPagamento | undefined {
  if (!(subtotal > 0 || formData.formaPagamento || formData.desconto > 0)) return undefined;
  return dadosPagamentoComSegundaForma({
    forma: (formData.formaPagamento as DadosPagamento["forma"]) || undefined,
    parcelas: formData.numeroParcelas,
    desconto: formData.desconto,
    subtotal,
    total,
    entrada: formData.mostrarEntrada ? formData.valorEntrada : 0,
    forma_pagamento_entrada: formData.mostrarEntrada && formData.valorEntrada > 0 ? formData.formaPagamentoEntrada : undefined,
    saldo: formData.mostrarEntrada ? Math.max(0, total - formData.valorEntrada) : total,
    data_vencimento_prazo: temAPrazoNoPagamentoOS(formData.formaPagamento, formData.pagamentoDuplo)
      ? (formData.semDataDefinida ? 'sem_prazo' : (formData.dataVencimentoPrazo ? formData.dataVencimentoPrazo.toISOString().split('T')[0] : undefined))
      : undefined,
  }, formData.pagamentoDuplo) as DadosPagamento;
}

/** Campos da OS simplificada que o pagamento lê. */
export interface FormPagamentoSimplificadaOS {
  formaPagamento: string;
  desconto: number;
  pagamentoDuplo?: EstadoPagamentoDuploOS;
}

export function montarDadosPagamentoSimplificadaOS(
  formData: FormPagamentoSimplificadaOS,
  totais: { subtotal: number; total: number; entrada: number; saldo: number },
): DadosPagamento | undefined {
  if (!(totais.subtotal > 0 || formData.formaPagamento || formData.desconto > 0)) return undefined;
  return dadosPagamentoComSegundaForma({
    forma: (formData.formaPagamento as DadosPagamento["forma"]) || undefined,
    desconto: formData.desconto,
    subtotal: totais.subtotal,
    total: totais.total,
    entrada: totais.entrada,
    saldo: totais.saldo,
  }, formData.pagamentoDuplo) as DadosPagamento;
}
