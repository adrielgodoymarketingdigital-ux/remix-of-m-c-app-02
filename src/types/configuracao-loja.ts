export interface MensagensWhatsAppOS {
  pendente?: string;
  em_andamento?: string;
  aguardando_aprovacao?: string;
  aguardando_retirada?: string;
  finalizado?: string;
  entregue?: string;
  cancelada?: string;
  [key: string]: string | undefined;
}

// Termo de Responsabilidade
export interface ClausulaTermoResponsabilidade {
  id: string;
  texto: string;
  ativo: boolean;
}

export interface SecaoTermoResponsabilidade {
  id: string;
  titulo: string;
  clausulas: ClausulaTermoResponsabilidade[];
}

export interface TermoResponsabilidadeConfig {
  ativo: boolean;
  titulo: string;
  introducao?: string;
  secoes: SecaoTermoResponsabilidade[];
  declaracao_final?: string;
  exibir_na_impressao_os: boolean;
  imprimir_separado: boolean;
  cor_primaria?: string; // Cor principal do termo (hex)
}

export interface TermoGarantiaConfig {
  termo_90_dias?: string;
  termo_outros_dias?: string;
  termo_sem_garantia?: string;
}

export interface Layout80mmConfig {
  mostrar_logo?: boolean;
  mostrar_dados_loja?: boolean;
  mostrar_dados_cliente?: boolean;
  mostrar_dados_dispositivo?: boolean;
  mostrar_defeito?: boolean;
  mostrar_servicos?: boolean;
  mostrar_valor?: boolean;
  mostrar_checklist?: boolean;
  mostrar_avarias?: boolean;
  mostrar_senha?: boolean;
  mostrar_assinaturas?: boolean;
  mostrar_termos_condicoes?: boolean;
  mostrar_forma_pagamento?: boolean;
  mostrar_custos_adicionais?: boolean;
}

export interface EtiquetaOSConfig {
  largura_mm?: number;
  altura_mm?: number;
  mostrar_numero_os?: boolean;
  mostrar_defeito?: boolean;
  mostrar_cliente?: boolean;
  mostrar_dispositivo?: boolean;
  mostrar_data?: boolean;
  mostrar_senha?: boolean;
  mostrar_marca_modelo?: boolean;
  mostrar_telefone?: boolean;
  mostrar_logo?: boolean;
  mostrar_valor?: boolean;
  tamanho_fonte?: 'pequeno' | 'normal' | 'grande';
}

export interface LayoutOSConfig {
  tecnico_obrigatorio_os?: boolean;
  mostrar_logo_impressao?: boolean;
  mostrar_logo_whatsapp?: boolean;
  mostrar_checklist?: boolean;
  mostrar_avarias?: boolean;
  mostrar_senha?: boolean;
  mostrar_assinaturas?: boolean;
  mostrar_termos_condicoes?: boolean;
  /** Padrão da caixa "Incluir fotos na impressão" (A4 e PDF). Ausente = desligado. */
  mostrar_fotos_impressao?: boolean;
  /**
   * "Mostrar só o total no recibo": nos documentos do cliente, a peça separada
   * do serviço (separado_da_linha) volta a aparecer somada ao serviço. Ausente =
   * desligada. Só apresentação: ver lib/ordemServico/juntarPecaSeparadaRecibo.
   */
  juntar_peca_separada_recibo?: boolean;
  cor_primaria?: string;
  tamanho_fonte?: 'pequeno' | 'normal' | 'grande';
  formato_papel?: 'a4' | '80mm';
  versao_layout_a4?: 'padrao' | 'tech';
  /**
   * Modelo do recibo A4 da OS. Ausente, nulo ou 'padrao' = o recibo de sempre
   * (com a versao_layout_a4 acima). Regra em src/lib/ordemServico/modeloReciboOS.ts.
   */
  modelo_recibo_a4?: 'padrao' | 'personalizado' | null;
  duas_os_por_folha?: boolean;
  duas_os_orientacao?: 'horizontal' | 'vertical';
  config_80mm?: Layout80mmConfig;
  etiqueta_config?: EtiquetaOSConfig;
}

// Layout config para PDV
export interface LayoutPDVConfig {
  formato_papel?: 'a4' | '80mm' | '58mm' | 'personalizado';
  largura_mm?: number;
  altura_mm?: number;
  tamanho_fonte?: 'pequeno' | 'normal' | 'grande';
  config_80mm?: Layout80mmPDVConfig;
}

export interface Layout80mmPDVConfig {
  mostrar_logo?: boolean;
  mostrar_dados_loja?: boolean;
  mostrar_dados_cliente?: boolean;
  mostrar_itens?: boolean;
  mostrar_subtotal?: boolean;
  mostrar_descontos?: boolean;
  mostrar_total?: boolean;
  mostrar_forma_pagamento?: boolean;
  mostrar_assinaturas?: boolean;
}

// Layout config para Vendas
export interface LayoutVendasConfig {
  formato_papel?: 'a4' | '80mm' | '58mm' | 'personalizado';
  largura_mm?: number;
  altura_mm?: number;
  tamanho_fonte?: 'pequeno' | 'normal' | 'grande';
  config_80mm?: Layout80mmVendasConfig;
}

export interface Layout80mmVendasConfig {
  mostrar_logo?: boolean;
  mostrar_dados_loja?: boolean;
  mostrar_dados_cliente?: boolean;
  mostrar_itens?: boolean;
  mostrar_subtotal?: boolean;
  mostrar_descontos?: boolean;
  mostrar_total?: boolean;
  mostrar_forma_pagamento?: boolean;
  mostrar_parcelas?: boolean;
  mostrar_assinaturas?: boolean;
}

export interface LayoutOrcamentoConfig {
  formato_papel?: 'a4' | '80mm';
  tamanho_fonte?: 'pequeno' | 'normal' | 'grande';
  mostrar_logo?: boolean;
  mostrar_dados_loja?: boolean;
  mostrar_dados_cliente?: boolean;
  mostrar_dados_dispositivo?: boolean;
  mostrar_itens?: boolean;
  mostrar_subtotal?: boolean;
  mostrar_desconto?: boolean;
  mostrar_total?: boolean;
  mostrar_validade?: boolean;
  mostrar_observacoes?: boolean;
  mostrar_termos?: boolean;
  mostrar_assinaturas?: boolean;
}

export interface TrackingPageConfig {
  cor_fundo: string;        // hex — fundo da página
  cor_card: string;         // hex — fundo do card central
  cor_primaria: string;     // hex — cor de destaque (barra topo, timeline, botões)
  cor_texto: string;        // hex — cor principal de texto
  cor_texto_secundario: string; // hex — labels e meta-texto
  mostrar_logo: boolean;
  mostrar_valor: boolean;
  mostrar_defeito: boolean;
  /**
   * "Mostrar fotos no acompanhamento". Ausente = desligado. Ligado, toda OS com
   * fotos mostra, menos as desmarcadas (avarias.fotos_acompanhamento === false) —
   * regra aplicada no banco (RPC).
   */
  mostrar_fotos?: boolean;
  mensagem_rodape?: string; // texto personalizado no footer
}

export const TRACKING_CONFIG_PADRAO: TrackingPageConfig = {
  cor_fundo: "#0a0f1e",
  cor_card: "#111827",
  cor_primaria: "#3b82f6",
  cor_texto: "#ffffff",
  cor_texto_secundario: "#94a3b8",
  mostrar_logo: true,
  mostrar_valor: true,
  mostrar_defeito: true,
  mostrar_fotos: false,
  mensagem_rodape: "",
};

export interface ConfiguracaoLoja {
  id: string;
  empresa_id?: string | null;
  nome_loja: string;
  razao_social?: string;
  cnpj?: string;
  /** CPF da loja (só dígitos), usado quando tipo_documento = "cpf". Ver lib/documentoLoja. */
  cpf?: string | null;
  /** "cnpj" (padrão; ausente antes da migration) ou "cpf". */
  tipo_documento?: "cnpj" | "cpf" | string | null;
  endereco?: string;
  telefone?: string;
  email?: string;
  logo_url?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  whatsapp?: string;
  inscricao_estadual?: string;
  inscricao_municipal?: string;
  site?: string;
  horario_funcionamento?: string;
  instagram?: string;
  facebook?: string;
  mensagens_whatsapp_os?: MensagensWhatsAppOS;
  termo_garantia_config?: TermoGarantiaConfig;
  layout_os_config?: LayoutOSConfig;
  layout_pdv_config?: LayoutPDVConfig;
  layout_vendas_config?: LayoutVendasConfig;
  layout_orcamento_config?: LayoutOrcamentoConfig;
  termo_responsabilidade_config?: TermoResponsabilidadeConfig;
  layout_dispositivos_config?: Record<string, any>;
  termo_garantia_dispositivo_config?: Record<string, any>;
  tracking_config?: TrackingPageConfig;
  permissoes_multiempresa?: PermissoesMultiempresa;
  valor_hora_referencia?: number | null;
  /** Data URI PNG da assinatura da loja — só usada quando usar_assinatura_loja = true. */
  assinatura_loja?: string | null;
  usar_assinatura_loja?: boolean;
  /**
   * Personalização do recibo de venda A4 (jsonb; null/ausente = padrão).
   * Vem do banco sem garantia de formato: sempre passar por
   * normalizarReciboVendaConfig (src/lib/vendas/reciboVendaConfig.ts) antes de usar.
   */
  recibo_venda_config?: unknown;
  created_at: string;
  updated_at: string;
}

export interface PermissoesMultiempresa {
  mostrar_os_filiais_na_matriz?: boolean;
}
