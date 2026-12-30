import type { ProdutoUtilizado } from "../../types/ordem-servico";
import { camposVinculoParaGravar } from "./pecaVinculadaServico";
import { custoLinhaServico, valorLinhaServico, type LinhaServicoOS } from "./totaisPecasOS";

/**
 * Totais da OS Simplificada (DialogOrdemServicoSimplificada): serviços +
 * peças/produtos − desconto, com entrada e saldo. Mesma conta da OS completa
 * (handleSubmitOrdemServico), sem os custos adicionais que a Simplificada não tem.
 */

/** Linha de peça/produto como o SelecionadorProduto entrega (ProdutoUtilizado). */
export interface LinhaProdutoSimplificada {
  id: string;
  nome: string;
  tipo: "produto" | "peca";
  quantidade: number;
  preco_unitario: number;
  custo_unitario: number;
  preco_total: number;
  preco_cadastro?: number;
  preco_editado?: boolean;
  vinculos_servico?: ProdutoUtilizado["vinculos_servico"];
}

export interface EntradaTotaisOSSimplificada {
  servicos: LinhaServicoOS[];
  produtos: { quantidade: number | string; preco_total: number | string; custo_unitario?: number | string | null }[];
  desconto: number;
  mostrarEntrada: boolean;
  valorEntrada: number;
}

export interface TotaisOSSimplificada {
  totalServicos: number;
  totalProdutos: number;
  /** serviços + produtos, antes do desconto */
  subtotal: number;
  /** subtotal − desconto, nunca negativo */
  total: number;
  /** entrada só conta com o interruptor ligado */
  entrada: number;
  saldo: number;
  custo: number;
  /** total − custo (o desconto sai do lucro) */
  lucro: number;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function calcularTotaisOSSimplificada(e: EntradaTotaisOSSimplificada): TotaisOSSimplificada {
  const totalServicos = e.servicos.reduce((sum, s) => sum + valorLinhaServico(s), 0);
  const totalProdutos = e.produtos.reduce((sum, p) => sum + num(p.preco_total), 0);
  const subtotal = totalServicos + totalProdutos;
  const total = Math.max(0, subtotal - num(e.desconto));
  const entrada = e.mostrarEntrada ? num(e.valorEntrada) : 0;
  const saldo = e.mostrarEntrada ? Math.max(0, total - entrada) : total;

  const custoServicos = e.servicos.reduce((sum, s) => sum + custoLinhaServico(s), 0);
  // Mesmo custo de produto que totaisPecasOS lê depois (custo_unitario × quantidade, mínimo 1).
  const custoProdutos = e.produtos.reduce((sum, p) => sum + num(p.custo_unitario) * (num(p.quantidade) || 1), 0);
  const custo = custoServicos + custoProdutos;

  return { totalServicos, totalProdutos, subtotal, total, entrada, saldo, custo, lucro: total - custo };
}

/**
 * avarias.produtos_utilizados no MESMO formato da OS completa
 * (handleSubmitOrdemServico): impressão, recibo, relatórios, Dashboard e o
 * estoque leem estes campos. estoque_disponivel (só da tela) fica de fora.
 */
export function produtosUtilizadosParaGravar(produtos: LinhaProdutoSimplificada[]): LinhaProdutoSimplificada[] {
  return produtos.map((p) => ({
    id: p.id,
    nome: p.nome,
    tipo: p.tipo,
    quantidade: p.quantidade,
    preco_unitario: p.preco_unitario,
    custo_unitario: p.custo_unitario,
    preco_total: p.preco_total,
    preco_cadastro: p.preco_cadastro,
    preco_editado: p.preco_editado,
    // Serviços que usam a peça; sem vínculo, nenhuma chave nova.
    ...camposVinculoParaGravar(p),
  }));
}
