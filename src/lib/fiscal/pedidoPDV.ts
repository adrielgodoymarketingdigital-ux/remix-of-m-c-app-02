/**
 * Pedido do PDV no momento de fechar (Fiscal 9): as linhas como serão gravadas em
 * `vendas`, para conferir a nota ANTES de salvar com a mesma regra usada depois.
 * O servidor confere tudo de novo, na venda gravada.
 */
import type { LinhaVendaNota } from "./notaProdutosVenda.ts";

export interface ItemPedidoPDV {
  id: string;
  tipo: "dispositivo" | "produto" | "peca" | string;
  nome: string;
  preco: number;
  quantidade: number;
  produto_id?: string | null;
  peca_id?: string | null;
}

export interface PagamentoPedidoPDV {
  /** Forma como vai para o banco (personalizada = "outro"). */
  forma: string;
  segundaForma: string | null;
  valorSegunda: number | null;
  /** Parcelas de venda a receber (cartão parcelado não conta). */
  parcelasReceber: number;
}

export function linhasDoPedido(itens: readonly ItemPedidoPDV[], desconto: number, troca: number, pagamento: PagamentoPedidoPDV): LinhaVendaNota[] {
  return itens.map((i) => ({
    tipo: i.tipo === "dispositivo" ? "dispositivo" : "produto",
    produto_id: i.tipo === "produto" ? i.produto_id || i.id : null,
    peca_id: i.tipo === "peca" ? i.peca_id || i.id : null,
    dispositivo_id: i.tipo === "dispositivo" ? i.id : null,
    quantidade: i.quantidade,
    total: i.preco * i.quantidade,
    valor_desconto_manual: desconto / itens.length,
    valor_troca: troca / itens.length,
    forma_pagamento: pagamento.forma,
    segunda_forma_pagamento: pagamento.segundaForma,
    valor_segunda_forma: pagamento.valorSegunda,
    total_parcelas: pagamento.parcelasReceber > 1 ? pagamento.parcelasReceber : null,
    observacoes: i.nome,
  }));
}
