// Cópia LITERAL (origin/main e7af5d2) da montagem de avarias.dados_pagamento:
// - assistente: handleSubmitOrdemServico.ts, linhas 776-794;
// - OS simplificada: DialogOrdemServicoSimplificada.tsx, linhas 375-384.
// Só para o teste "antes x depois" de telaPagamentoDuplo.test.ts.
// deno-lint-ignore-file no-explicit-any
export function dadosPagamentoWizardMain(formData: any, subtotal: number, total: number) {
  const avariasData: any = {};
    // Adicionar dados de pagamento ao avarias
    if (subtotal > 0 || formData.formaPagamento || formData.desconto > 0) {
      avariasData.dados_pagamento = {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        forma: (formData.formaPagamento as any) || undefined,
        parcelas: formData.numeroParcelas,
        desconto: formData.desconto,
        subtotal,
        total,
        entrada: formData.mostrarEntrada ? formData.valorEntrada : 0,
        forma_pagamento_entrada: formData.mostrarEntrada && formData.valorEntrada > 0 ? formData.formaPagamentoEntrada : undefined,
        saldo: formData.mostrarEntrada ? Math.max(0, total - formData.valorEntrada) : total,
        data_vencimento_prazo: formData.formaPagamento === 'a_prazo'
          ? (formData.semDataDefinida ? 'sem_prazo' : (formData.dataVencimentoPrazo ? formData.dataVencimentoPrazo.toISOString().split('T')[0] : undefined))
          : undefined,
      };
    } else {
      avariasData.dados_pagamento = undefined;
    }
  return avariasData.dados_pagamento;
}

export function dadosPagamentoSimplificadaMain(
  formData: any,
  { subtotal, total, entrada: entradaPaga, saldo }: { subtotal: number; total: number; entrada: number; saldo: number },
) {
  const avariasData: any = {};
      if (subtotal > 0 || formData.formaPagamento || formData.desconto > 0) {
        avariasData.dados_pagamento = {
          forma: (formData.formaPagamento as any) || undefined,
          desconto: formData.desconto,
          subtotal,
          total,
          entrada: entradaPaga,
          saldo,
        };
      }
  return avariasData.dados_pagamento;
}
