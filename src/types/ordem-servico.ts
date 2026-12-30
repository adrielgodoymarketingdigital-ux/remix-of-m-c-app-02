export type TipoSenha = 'numero' | 'letra' | 'padrao';

export interface SenhaDesbloqueio {
  tipo: TipoSenha;
  valor: string;
  padrao?: number[];
  nao_informada?: boolean;
}

export interface ChecklistItem {
  [key: string]: boolean;
}

export interface Checklist {
  entrada: ChecklistItem;
  saida: ChecklistItem;
  sem_teste?: boolean;
  peca_trocada_descricao_entrada?: string;
  peca_trocada_descricao_saida?: string;
}

export interface AvariaVisual {
  x: number;
  y: number;
  tipo: 'riscos' | 'trinca' | 'amassado' | 'quebrado' | 'outro';
  lado: 'frente' | 'traseira';
  descricao?: string;
}

export interface ServicoRealizado {
  id: string;
  nome: string;
  preco: number;
  custo: number;
  lucro: number;
  /**
   * true quando o custo deste item foi confirmado explicitamente pelo usuário
   * (respondeu ao banner "custo R$ 0,00 está correto?") ou já tinha custo real
   * (> 0) no lançamento. Usado pela comissão sobre lucro para saber se pode
   * calcular (preço − custo) × % ou se o item está pendente de confirmação.
   * Ausente/false + custo 0 = pendente.
   */
  custo_confirmado?: boolean;
  // Rastreamento da peça vinculada ao serviço (já persistido hoje, aqui
  // formalizado). custo efetivo do item = peca_valor ?? custo.
  peca_id?: string;
  peca_nome?: string;
  peca_fornecedor_id?: string;
  peca_fornecedor_nome?: string;
  peca_status_pagamento?: 'pago' | 'a_pagar';
  peca_data_pagamento?: string;
  peca_valor?: number;
  /** Conta a pagar do fornecedor desta linha (contas.id). Ausente nas OS antigas. Ver lib/ordemServico/contaFornecedorOS.core. */
  peca_conta_id?: string;
  /**
   * true: `preco` é só a mão de obra e a peça vinculada é cobrada pelo custo
   * (valor da linha = preco + peça; lucro = preco). Ausente nas OS antigas,
   * em que `preco` já é o valor cheio. Ver lib/ordemServico/totaisPecasOS.
   */
  peca_repassada?: boolean;
  // Serviço repetido / quantidade (ver lib/ordemServico/linhaServicoOS). Todos
  // opcionais: ausentes = quantidade 1. preco/custo/lucro seguem sendo o TOTAL da linha.
  /** Id único da linha — o mesmo serviço (id) pode aparecer em mais de uma linha. */
  linha_id?: string;
  /** Quantidade da linha (inteiro ≥ 1). Ausente = 1. */
  quantidade?: number;
  preco_unitario?: number;
  custo_unitario?: number;
  /** Dispositivo adicional a que a linha se refere. Ausente = OS inteira / dispositivo principal. */
  dispositivo_ref?: string;
}

export type TipoAssinatura = 'digital' | 'fisica';

export interface AssinaturaDigital {
  cliente_entrada?: string;      // Base64 da assinatura na abertura
  cliente_saida?: string;        // Base64 da assinatura na entrega
  data_assinatura_entrada?: string;
  data_assinatura_saida?: string;
  tipo_assinatura_entrada?: TipoAssinatura;
  tipo_assinatura_saida?: TipoAssinatura;
}

export interface ProdutoUtilizado {
  id: string;
  nome: string;
  tipo: 'produto' | 'peca';
  quantidade: number;
  preco_unitario: number;
  custo_unitario: number;
  preco_total: number;
  estoque_disponivel?: number; // Para validação no formulário
  preco_cadastro?: number; // Preço original do cadastro, para comparação e indicador visual
  preco_editado?: boolean; // true quando preco_unitario foi alterado manualmente nesta OS
  /**
   * Peça avulsa, sem cadastro (id "avulso-<uuid>"): criada ao "Separar a peça"
   * para a NFS-e (função os_separar_peca_servico). O estoque nunca mexe nela.
   */
  avulso?: boolean;
  /** Chave da linha de serviço de onde a peça foi separada (idempotência da separação). */
  separado_da_linha?: string;
  /**
   * Linhas de serviço que usam esta peça do estoque (serviço com peça vinculada). O item
   * continua sendo UMA linha comum da OS: só serve para a etiqueta, para perguntar ao
   * remover o serviço e para o recibo "só o total". Ver lib/ordemServico/pecaVinculadaServico.
   */
  vinculos_servico?: VinculoServicoPeca[];
}

export interface VinculoServicoPeca {
  /** linha_id da linha em servicos_realizados. */
  linha_id: string;
  /** Unidades do item usadas por essa linha; 0 = usa a unidade que já era de outra linha. */
  quantidade: number;
}

export interface CustoAdicional {
  id: string;
  descricao: string;
  tipo: 'frete' | 'brinde' | 'outro';
  valor: number;
  repassar_cliente: boolean; // true = cliente paga, false = loja assume
}

export interface AvariasOS {
  senha_desbloqueio?: SenhaDesbloqueio;
  checklist?: Checklist;
  avarias_visuais?: AvariaVisual[];
  servicos_realizados?: ServicoRealizado[];
  produtos_utilizados?: ProdutoUtilizado[];
  custos_adicionais?: CustoAdicional[];
  assinaturas?: AssinaturaDigital;
  fotos_dispositivo?: string[];
  /** "Incluir fotos neste link" do acompanhamento. false = não mostrar; ausente ou true = segue a opção da loja. */
  fotos_acompanhamento?: boolean;
  dados_pagamento?: DadosPagamento;
  observacoes_internas?: string;
  mostrar_obs_internas_impressao?: boolean;
  dispositivo_sistema?: string;
  dispositivo_fabricante?: string;
  dispositivo_subtipo?: string;
}

export interface DadosPagamento {
  forma: 'dinheiro' | 'pix' | 'debito' | 'credito' | 'credito_parcelado' | 'a_prazo';
  parcelas?: number;
  desconto: number;
  subtotal: number;
  total: number;
  entrada?: number;
  saldo?: number;
  data_vencimento_prazo?: string;
  saldo_cancelado?: boolean;
  saldo_cancelado_em?: string;
  /**
   * Espelho das colunas ordens_servico.segunda_forma_pagamento / valor_segunda_forma
   * (pagamento do saldo em duas formas). Ausentes = uma forma só; quem decide é a coluna.
   */
  segunda_forma?: string;
  valor_segunda_forma?: number;
  /** Parcelas da 2ª forma (só crédito / crédito parcelado). */
  parcelas_segunda_forma?: number;
}
