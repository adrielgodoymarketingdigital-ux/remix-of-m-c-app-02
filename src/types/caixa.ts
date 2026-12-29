import type { DetalheSaldoInicial } from "@/lib/caixa/aberturaCaixa";

export interface Caixa {
  id: string;
  user_id: string;
  data_abertura: string;
  data_fechamento: string | null;
  /** Total da abertura (Pix, notas e moedas). */
  saldo_inicial: number;
  /** Separação do saldo_inicial; o Pix não conta como dinheiro da gaveta. null/ausente = aberto só com o total. */
  saldo_inicial_detalhe?: DetalheSaldoInicial | null;
  saldo_final: number | null;
  total_vendas: number;
  total_dinheiro: number;
  total_pix: number;
  total_cartao: number;
  total_a_receber: number;
  /** Soma faturável das OS entregues no período (também rateada nos totais por forma acima). */
  total_servicos: number | null;
  /** Devoluções de troca em dinheiro abatidas do dinheiro esperado (foto do fechamento). Ausente antes da migration 2B. */
  total_devolucoes_troca?: number | null;
  observacoes: string | null;
  status: 'aberto' | 'fechado';
  created_at: string;
  empresa_id: string | null;
  proprietario_id: string | null;
}
