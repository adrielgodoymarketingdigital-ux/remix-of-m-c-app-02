export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_alteracoes_correcoes: {
        Row: {
          concluido: boolean
          created_at: string
          descricao: string | null
          id: string
          prioridade: string
          titulo: string
          updated_at: string
        }
        Insert: {
          concluido?: boolean
          created_at?: string
          descricao?: string | null
          id?: string
          prioridade: string
          titulo: string
          updated_at?: string
        }
        Update: {
          concluido?: boolean
          created_at?: string
          descricao?: string | null
          id?: string
          prioridade?: string
          titulo?: string
          updated_at?: string
        }
        Relationships: []
      }
      admin_notifications: {
        Row: {
          created_at: string
          dados: Json | null
          id: string
          lida: boolean | null
          mensagem: string
          tipo: string
          titulo: string
        }
        Insert: {
          created_at?: string
          dados?: Json | null
          id?: string
          lida?: boolean | null
          mensagem: string
          tipo: string
          titulo: string
        }
        Update: {
          created_at?: string
          dados?: Json | null
          id?: string
          lida?: boolean | null
          mensagem?: string
          tipo?: string
          titulo?: string
        }
        Relationships: []
      }
      admin_whatsapp_templates: {
        Row: {
          created_at: string
          id: string
          mensagens: Json
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          mensagens?: Json
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          mensagens?: Json
          updated_at?: string
        }
        Relationships: []
      }
      assinaturas: {
        Row: {
          bloqueado_admin: boolean | null
          bloqueado_admin_em: string | null
          bloqueado_admin_motivo: string | null
          bloqueado_tipo: string | null
          cancelado_em: string | null
          concedido_admin_em: string | null
          created_at: string | null
          cupom_stripe_id: string | null
          data_fim: string | null
          data_inicio: string | null
          data_proxima_cobranca: string | null
          free_trial_ends_at: string | null
          id: string
          liberacao_temp_id: string | null
          modulos_extras: Json | null
          motivo_cancelamento: string | null
          pagarme_card_id: string | null
          pagarme_customer_id: string | null
          pagarme_subscription_id: string | null
          payment_method: string | null
          payment_provider: string | null
          plano_tipo: Database["public"]["Enums"]["plano_tipo"]
          status: Database["public"]["Enums"]["status_assinatura"]
          stripe_customer_id: string | null
          stripe_price_id: string | null
          stripe_subscription_id: string | null
          ticto_order_id: string | null
          trial_canceled: boolean | null
          trial_canceled_at: string | null
          trial_converted: boolean | null
          trial_converted_at: string | null
          trial_end_at: string | null
          trial_started_at: string | null
          trial_with_card: boolean | null
          updated_at: string | null
          user_id: string
          valor_desconto: number | null
        }
        Insert: {
          bloqueado_admin?: boolean | null
          bloqueado_admin_em?: string | null
          bloqueado_admin_motivo?: string | null
          bloqueado_tipo?: string | null
          cancelado_em?: string | null
          concedido_admin_em?: string | null
          created_at?: string | null
          cupom_stripe_id?: string | null
          data_fim?: string | null
          data_inicio?: string | null
          data_proxima_cobranca?: string | null
          free_trial_ends_at?: string | null
          id?: string
          liberacao_temp_id?: string | null
          modulos_extras?: Json | null
          motivo_cancelamento?: string | null
          pagarme_card_id?: string | null
          pagarme_customer_id?: string | null
          pagarme_subscription_id?: string | null
          payment_method?: string | null
          payment_provider?: string | null
          plano_tipo?: Database["public"]["Enums"]["plano_tipo"]
          status?: Database["public"]["Enums"]["status_assinatura"]
          stripe_customer_id?: string | null
          stripe_price_id?: string | null
          stripe_subscription_id?: string | null
          ticto_order_id?: string | null
          trial_canceled?: boolean | null
          trial_canceled_at?: string | null
          trial_converted?: boolean | null
          trial_converted_at?: string | null
          trial_end_at?: string | null
          trial_started_at?: string | null
          trial_with_card?: boolean | null
          updated_at?: string | null
          user_id: string
          valor_desconto?: number | null
        }
        Update: {
          bloqueado_admin?: boolean | null
          bloqueado_admin_em?: string | null
          bloqueado_admin_motivo?: string | null
          bloqueado_tipo?: string | null
          cancelado_em?: string | null
          concedido_admin_em?: string | null
          created_at?: string | null
          cupom_stripe_id?: string | null
          data_fim?: string | null
          data_inicio?: string | null
          data_proxima_cobranca?: string | null
          free_trial_ends_at?: string | null
          id?: string
          liberacao_temp_id?: string | null
          modulos_extras?: Json | null
          motivo_cancelamento?: string | null
          pagarme_card_id?: string | null
          pagarme_customer_id?: string | null
          pagarme_subscription_id?: string | null
          payment_method?: string | null
          payment_provider?: string | null
          plano_tipo?: Database["public"]["Enums"]["plano_tipo"]
          status?: Database["public"]["Enums"]["status_assinatura"]
          stripe_customer_id?: string | null
          stripe_price_id?: string | null
          stripe_subscription_id?: string | null
          ticto_order_id?: string | null
          trial_canceled?: boolean | null
          trial_canceled_at?: string | null
          trial_converted?: boolean | null
          trial_converted_at?: string | null
          trial_end_at?: string | null
          trial_started_at?: string | null
          trial_with_card?: boolean | null
          updated_at?: string | null
          user_id?: string
          valor_desconto?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assinaturas_liberacao_temp_id_fkey"
            columns: ["liberacao_temp_id"]
            isOneToOne: false
            referencedRelation: "liberacoes_temporarias"
            referencedColumns: ["id"]
          },
        ]
      }
      avisos_sistema: {
        Row: {
          ativo: boolean
          cor_botao: string | null
          cor_fundo: string | null
          cor_icone: string | null
          cor_texto: string | null
          created_at: string
          created_by: string | null
          data_fim: string | null
          data_inicio: string
          icone: string | null
          id: string
          imagem_posicao: string | null
          imagem_url: string | null
          link_texto: string | null
          link_url: string | null
          mensagem: string
          prioridade: number
          publico_alvo: string[]
          tipo: string
          titulo: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          cor_botao?: string | null
          cor_fundo?: string | null
          cor_icone?: string | null
          cor_texto?: string | null
          created_at?: string
          created_by?: string | null
          data_fim?: string | null
          data_inicio?: string
          icone?: string | null
          id?: string
          imagem_posicao?: string | null
          imagem_url?: string | null
          link_texto?: string | null
          link_url?: string | null
          mensagem: string
          prioridade?: number
          publico_alvo?: string[]
          tipo?: string
          titulo: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          cor_botao?: string | null
          cor_fundo?: string | null
          cor_icone?: string | null
          cor_texto?: string | null
          created_at?: string
          created_by?: string | null
          data_fim?: string | null
          data_inicio?: string
          icone?: string | null
          id?: string
          imagem_posicao?: string | null
          imagem_url?: string | null
          link_texto?: string | null
          link_url?: string | null
          mensagem?: string
          prioridade?: number
          publico_alvo?: string[]
          tipo?: string
          titulo?: string
          updated_at?: string
        }
        Relationships: []
      }
      backups: {
        Row: {
          created_at: string | null
          dados: Json
          id: string
          tabela: string
          tipo: string
        }
        Insert: {
          created_at?: string | null
          dados: Json
          id?: string
          tabela: string
          tipo: string
        }
        Update: {
          created_at?: string | null
          dados?: Json
          id?: string
          tabela?: string
          tipo?: string
        }
        Relationships: []
      }
      caixa_movimentacoes: {
        Row: {
          caixa_id: string
          created_at: string
          id: string
          motivo: string | null
          tipo: string
          user_id: string
          valor: number
        }
        Insert: {
          caixa_id: string
          created_at?: string
          id?: string
          motivo?: string | null
          tipo: string
          user_id: string
          valor: number
        }
        Update: {
          caixa_id?: string
          created_at?: string
          id?: string
          motivo?: string | null
          tipo?: string
          user_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "caixa_movimentacoes_caixa_id_fkey"
            columns: ["caixa_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id"]
          },
        ]
      }
      caixas: {
        Row: {
          created_at: string | null
          data_abertura: string
          data_fechamento: string | null
          empresa_id: string | null
          id: string
          observacoes: string | null
          proprietario_id: string | null
          saldo_final: number | null
          saldo_inicial: number
          saldo_inicial_detalhe: Json | null
          status: string
          total_a_receber: number | null
          total_cartao: number | null
          total_devolucoes_troca: number
          total_dinheiro: number | null
          total_pix: number | null
          total_servicos: number | null
          total_vendas: number | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          data_abertura?: string
          data_fechamento?: string | null
          empresa_id?: string | null
          id?: string
          observacoes?: string | null
          proprietario_id?: string | null
          saldo_final?: number | null
          saldo_inicial?: number
          saldo_inicial_detalhe?: Json | null
          status?: string
          total_a_receber?: number | null
          total_cartao?: number | null
          total_devolucoes_troca?: number
          total_dinheiro?: number | null
          total_pix?: number | null
          total_servicos?: number | null
          total_vendas?: number | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          data_abertura?: string
          data_fechamento?: string | null
          empresa_id?: string | null
          id?: string
          observacoes?: string | null
          proprietario_id?: string | null
          saldo_final?: number | null
          saldo_inicial?: number
          saldo_inicial_detalhe?: Json | null
          status?: string
          total_a_receber?: number | null
          total_cartao?: number | null
          total_devolucoes_troca?: number
          total_dinheiro?: number | null
          total_pix?: number | null
          total_servicos?: number | null
          total_vendas?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "caixas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      catalogo_dispositivos_custom: {
        Row: {
          created_at: string
          empresa_id: string | null
          id: string
          marca_nome: string | null
          nivel: string
          nome: string
          tipo_valor: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          empresa_id?: string | null
          id?: string
          marca_nome?: string | null
          nivel: string
          nome: string
          tipo_valor?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          empresa_id?: string | null
          id?: string
          marca_nome?: string | null
          nivel?: string
          nome?: string
          tipo_valor?: string | null
          user_id?: string
        }
        Relationships: []
      }
      catalogo_dispositivos_ocultos: {
        Row: {
          created_at: string
          empresa_id: string | null
          id: string
          marca_nome: string | null
          nivel: string
          nome: string
          tipo_valor: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          empresa_id?: string | null
          id?: string
          marca_nome?: string | null
          nivel: string
          nome: string
          tipo_valor?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          empresa_id?: string | null
          id?: string
          marca_nome?: string | null
          nivel?: string
          nome?: string
          tipo_valor?: string | null
          user_id?: string
        }
        Relationships: []
      }
      categorias_despesas: {
        Row: {
          created_at: string
          id: string
          nome: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
          user_id?: string
        }
        Relationships: []
      }
      categorias_funcionarios: {
        Row: {
          created_at: string
          id: string
          loja_user_id: string
          nome: string
        }
        Insert: {
          created_at?: string
          id?: string
          loja_user_id: string
          nome: string
        }
        Update: {
          created_at?: string
          id?: string
          loja_user_id?: string
          nome?: string
        }
        Relationships: []
      }
      categorias_produtos: {
        Row: {
          categoria_pai_id: string | null
          cor: string
          created_at: string | null
          id: string
          nome: string
          user_id: string
        }
        Insert: {
          categoria_pai_id?: string | null
          cor?: string
          created_at?: string | null
          id?: string
          nome: string
          user_id: string
        }
        Update: {
          categoria_pai_id?: string | null
          cor?: string
          created_at?: string | null
          id?: string
          nome?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "categorias_produtos_categoria_pai_id_fkey"
            columns: ["categoria_pai_id"]
            isOneToOne: false
            referencedRelation: "categorias_produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias_sistema_excluidas: {
        Row: {
          created_at: string
          id: string
          nome: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
          user_id?: string
        }
        Relationships: []
      }
      cliente_tracking_links: {
        Row: {
          ativo: boolean
          cliente_id: string
          created_at: string
          id: string
          token: string
          user_id: string
          visualizacoes: number
        }
        Insert: {
          ativo?: boolean
          cliente_id: string
          created_at?: string
          id?: string
          token?: string
          user_id: string
          visualizacoes?: number
        }
        Update: {
          ativo?: boolean
          cliente_id?: string
          created_at?: string
          id?: string
          token?: string
          user_id?: string
          visualizacoes?: number
        }
        Relationships: [
          {
            foreignKeyName: "cliente_tracking_links_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cliente_tracking_links_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          bairro: string | null
          cep: string | null
          cidade: string | null
          cnpj: string | null
          complemento: string | null
          cpf: string | null
          created_at: string | null
          data_nascimento: string | null
          deleted_at: string | null
          email: string | null
          empresa_id: string | null
          endereco: string | null
          estado: string | null
          id: string
          inscricao_estadual: string | null
          nome: string
          numero: string | null
          telefone: string | null
          user_id: string
        }
        Insert: {
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          cpf?: string | null
          created_at?: string | null
          data_nascimento?: string | null
          deleted_at?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          inscricao_estadual?: string | null
          nome: string
          numero?: string | null
          telefone?: string | null
          user_id: string
        }
        Update: {
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          cpf?: string | null
          created_at?: string | null
          data_nascimento?: string | null
          deleted_at?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          inscricao_estadual?: string | null
          nome?: string
          numero?: string | null
          telefone?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clientes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes_audit_log: {
        Row: {
          acao: string
          cliente_id: string
          created_at: string | null
          dados_antes: Json | null
          dados_depois: Json | null
          id: string
          user_id: string | null
        }
        Insert: {
          acao: string
          cliente_id: string
          created_at?: string | null
          dados_antes?: Json | null
          dados_depois?: Json | null
          id?: string
          user_id?: string | null
        }
        Update: {
          acao?: string
          cliente_id?: string
          created_at?: string | null
          dados_antes?: Json | null
          dados_depois?: Json | null
          id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      comissoes_tipo_servico: {
        Row: {
          comissao_tipo: string
          comissao_valor: number
          created_at: string
          funcionario_id: string
          id: string
          tipo_servico_id: string
          updated_at: string
        }
        Insert: {
          comissao_tipo?: string
          comissao_valor?: number
          created_at?: string
          funcionario_id: string
          id?: string
          tipo_servico_id: string
          updated_at?: string
        }
        Update: {
          comissao_tipo?: string
          comissao_valor?: number
          created_at?: string
          funcionario_id?: string
          id?: string
          tipo_servico_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "comissoes_tipo_servico_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "loja_funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comissoes_tipo_servico_tipo_servico_id_fkey"
            columns: ["tipo_servico_id"]
            isOneToOne: false
            referencedRelation: "tipos_servico"
            referencedColumns: ["id"]
          },
        ]
      }
      compatibilidade_grupos_loja: {
        Row: {
          criado_em: string
          criado_por: string | null
          id: string
          loja_user_id: string
          nome: string
          tipo: string
        }
        Insert: {
          criado_em?: string
          criado_por?: string | null
          id?: string
          loja_user_id?: string
          nome: string
          tipo?: string
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          id?: string
          loja_user_id?: string
          nome?: string
          tipo?: string
        }
        Relationships: []
      }
      compatibilidade_modelos_loja: {
        Row: {
          grupo_id: string
          id: string
          marca: string
          modelo: string
        }
        Insert: {
          grupo_id: string
          id?: string
          marca: string
          modelo: string
        }
        Update: {
          grupo_id?: string
          id?: string
          marca?: string
          modelo?: string
        }
        Relationships: [
          {
            foreignKeyName: "compatibilidade_modelos_loja_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "compatibilidade_grupos_loja"
            referencedColumns: ["id"]
          },
        ]
      }
      compras_dispositivos: {
        Row: {
          assinatura_cliente: string | null
          assinatura_cliente_data: string | null
          assinatura_cliente_ip: string | null
          assinatura_vendedor: string | null
          assinatura_vendedor_data: string | null
          assinatura_vendedor_ip: string | null
          checklist: Json | null
          condicao_aparelho: string
          created_at: string | null
          data_compra: string
          dispositivo_id: string
          documento_vendedor_frente: string | null
          documento_vendedor_verso: string | null
          empresa_id: string | null
          forma_pagamento: string
          fornecedor_id: string | null
          fotos: Json | null
          funcionario_responsavel: string | null
          id: string
          observacoes: string | null
          pessoa_id: string | null
          situacao_conta: string | null
          termo_pdf_url: string | null
          unidade: string | null
          updated_at: string | null
          user_id: string
          valor_pago: number
        }
        Insert: {
          assinatura_cliente?: string | null
          assinatura_cliente_data?: string | null
          assinatura_cliente_ip?: string | null
          assinatura_vendedor?: string | null
          assinatura_vendedor_data?: string | null
          assinatura_vendedor_ip?: string | null
          checklist?: Json | null
          condicao_aparelho?: string
          created_at?: string | null
          data_compra?: string
          dispositivo_id: string
          documento_vendedor_frente?: string | null
          documento_vendedor_verso?: string | null
          empresa_id?: string | null
          forma_pagamento: string
          fornecedor_id?: string | null
          fotos?: Json | null
          funcionario_responsavel?: string | null
          id?: string
          observacoes?: string | null
          pessoa_id?: string | null
          situacao_conta?: string | null
          termo_pdf_url?: string | null
          unidade?: string | null
          updated_at?: string | null
          user_id: string
          valor_pago: number
        }
        Update: {
          assinatura_cliente?: string | null
          assinatura_cliente_data?: string | null
          assinatura_cliente_ip?: string | null
          assinatura_vendedor?: string | null
          assinatura_vendedor_data?: string | null
          assinatura_vendedor_ip?: string | null
          checklist?: Json | null
          condicao_aparelho?: string
          created_at?: string | null
          data_compra?: string
          dispositivo_id?: string
          documento_vendedor_frente?: string | null
          documento_vendedor_verso?: string | null
          empresa_id?: string | null
          forma_pagamento?: string
          fornecedor_id?: string | null
          fotos?: Json | null
          funcionario_responsavel?: string | null
          id?: string
          observacoes?: string | null
          pessoa_id?: string | null
          situacao_conta?: string | null
          termo_pdf_url?: string | null
          unidade?: string | null
          updated_at?: string | null
          user_id?: string
          valor_pago?: number
        }
        Relationships: [
          {
            foreignKeyName: "compras_dispositivos_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compras_dispositivos_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compras_dispositivos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compras_dispositivos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compras_dispositivos_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "origem_pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      compras_xml_importadas: {
        Row: {
          chave_acesso: string
          created_at: string
          criado_por: string
          data_emissao: string
          emitente_cnpj: string
          emitente_nome: string
          empresa_id: string | null
          id: string
          numero: string
          serie: string
          status: string
          user_id: string
          valor_total_centavos: number
          xml_path: string | null
        }
        Insert: {
          chave_acesso: string
          created_at?: string
          criado_por?: string
          data_emissao: string
          emitente_cnpj: string
          emitente_nome: string
          empresa_id?: string | null
          id?: string
          numero: string
          serie: string
          status?: string
          user_id: string
          valor_total_centavos: number
          xml_path?: string | null
        }
        Update: {
          chave_acesso?: string
          created_at?: string
          criado_por?: string
          data_emissao?: string
          emitente_cnpj?: string
          emitente_nome?: string
          empresa_id?: string | null
          id?: string
          numero?: string
          serie?: string
          status?: string
          user_id?: string
          valor_total_centavos?: number
          xml_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "compras_xml_importadas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      configuracao_estoque: {
        Row: {
          created_at: string
          limite_baixo: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          limite_baixo?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          limite_baixo?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      configuracoes_loja: {
        Row: {
          bairro: string | null
          catalogo_ativo: boolean | null
          catalogo_config: Json | null
          catalogo_slug: string | null
          cep: string | null
          cidade: string | null
          cnpj: string | null
          complemento: string | null
          cpf: string | null
          cores_personalizadas: Json | null
          created_at: string | null
          email: string | null
          empresa_id: string | null
          endereco: string | null
          estado: string | null
          facebook: string | null
          horario_funcionamento: string | null
          id: string
          inscricao_estadual: string | null
          inscricao_municipal: string | null
          instagram: string | null
          landing_page_ativa: boolean | null
          landing_page_config: Json | null
          layout_dispositivos_config: Json | null
          layout_orcamento_config: Json | null
          layout_os_config: Json | null
          layout_pdv_config: Json | null
          layout_vendas_config: Json | null
          logo_url: string | null
          logradouro: string | null
          mensagens_whatsapp_os: Json | null
          nome_loja: string
          numero: string | null
          razao_social: string | null
          recibo_venda_config: Json | null
          site: string | null
          telefone: string | null
          tipo_documento: string
          termo_garantia_config: Json | null
          termo_garantia_dispositivo_config: Json | null
          termo_responsabilidade_config: Json | null
          updated_at: string | null
          user_id: string
          valor_hora_referencia: number | null
          assinatura_loja: string | null
          usar_assinatura_loja: boolean
          etiquetas_padroes: Json
          whatsapp: string | null
        }
        Insert: {
          bairro?: string | null
          catalogo_ativo?: boolean | null
          catalogo_config?: Json | null
          catalogo_slug?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          cpf?: string | null
          cores_personalizadas?: Json | null
          created_at?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          facebook?: string | null
          horario_funcionamento?: string | null
          id?: string
          inscricao_estadual?: string | null
          inscricao_municipal?: string | null
          instagram?: string | null
          landing_page_ativa?: boolean | null
          landing_page_config?: Json | null
          layout_dispositivos_config?: Json | null
          layout_orcamento_config?: Json | null
          layout_os_config?: Json | null
          layout_pdv_config?: Json | null
          layout_vendas_config?: Json | null
          logo_url?: string | null
          logradouro?: string | null
          mensagens_whatsapp_os?: Json | null
          nome_loja: string
          numero?: string | null
          razao_social?: string | null
          recibo_venda_config?: Json | null
          site?: string | null
          telefone?: string | null
          tipo_documento?: string
          termo_garantia_config?: Json | null
          termo_garantia_dispositivo_config?: Json | null
          termo_responsabilidade_config?: Json | null
          updated_at?: string | null
          user_id: string
          valor_hora_referencia?: number | null
          assinatura_loja?: string | null
          usar_assinatura_loja?: boolean
          etiquetas_padroes?: Json
          whatsapp?: string | null
        }
        Update: {
          bairro?: string | null
          catalogo_ativo?: boolean | null
          catalogo_config?: Json | null
          catalogo_slug?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          cpf?: string | null
          cores_personalizadas?: Json | null
          created_at?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          facebook?: string | null
          horario_funcionamento?: string | null
          id?: string
          inscricao_estadual?: string | null
          inscricao_municipal?: string | null
          instagram?: string | null
          landing_page_ativa?: boolean | null
          landing_page_config?: Json | null
          layout_dispositivos_config?: Json | null
          layout_orcamento_config?: Json | null
          layout_os_config?: Json | null
          layout_pdv_config?: Json | null
          layout_vendas_config?: Json | null
          logo_url?: string | null
          logradouro?: string | null
          mensagens_whatsapp_os?: Json | null
          nome_loja?: string
          numero?: string | null
          razao_social?: string | null
          recibo_venda_config?: Json | null
          site?: string | null
          telefone?: string | null
          tipo_documento?: string
          termo_garantia_config?: Json | null
          termo_garantia_dispositivo_config?: Json | null
          termo_responsabilidade_config?: Json | null
          updated_at?: string | null
          user_id?: string
          valor_hora_referencia?: number | null
          assinatura_loja?: string | null
          usar_assinatura_loja?: boolean
          etiquetas_padroes?: Json
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "configuracoes_loja_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      contas: {
        Row: {
          categoria: string | null
          cliente_id: string | null
          compra_estoque: boolean
          created_at: string | null
          data: string
          data_pagamento: string | null
          data_vencimento: string | null
          descricao: string | null
          empresa_id: string | null
          forma_pagamento: string | null
          forma_pagamento_entrada: string | null
          fornecedor_id: string | null
          id: string
          nome: string
          os_numero: string | null
          recorrente: boolean | null
          status: Database["public"]["Enums"]["status_conta"] | null
          tipo: Database["public"]["Enums"]["tipo_conta"]
          usa_historico_pagamentos: boolean
          user_id: string
          valor: number
          valor_pago: number | null
        }
        Insert: {
          categoria?: string | null
          cliente_id?: string | null
          compra_estoque?: boolean
          created_at?: string | null
          data: string
          data_pagamento?: string | null
          data_vencimento?: string | null
          descricao?: string | null
          empresa_id?: string | null
          forma_pagamento?: string | null
          forma_pagamento_entrada?: string | null
          fornecedor_id?: string | null
          id?: string
          nome: string
          os_numero?: string | null
          recorrente?: boolean | null
          status?: Database["public"]["Enums"]["status_conta"] | null
          tipo: Database["public"]["Enums"]["tipo_conta"]
          usa_historico_pagamentos?: boolean
          user_id: string
          valor: number
          valor_pago?: number | null
        }
        Update: {
          categoria?: string | null
          cliente_id?: string | null
          compra_estoque?: boolean
          created_at?: string | null
          data?: string
          data_pagamento?: string | null
          data_vencimento?: string | null
          descricao?: string | null
          empresa_id?: string | null
          forma_pagamento?: string | null
          forma_pagamento_entrada?: string | null
          fornecedor_id?: string | null
          id?: string
          nome?: string
          os_numero?: string | null
          recorrente?: boolean | null
          status?: Database["public"]["Enums"]["status_conta"] | null
          tipo?: Database["public"]["Enums"]["tipo_conta"]
          usa_historico_pagamentos?: boolean
          user_id?: string
          valor?: number
          valor_pago?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "contas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      conversas_suporte: {
        Row: {
          assunto: string
          atendido_por: string | null
          created_at: string
          id: string
          status: Database["public"]["Enums"]["status_conversa_suporte"]
          updated_at: string
          user_id: string
        }
        Insert: {
          assunto: string
          atendido_por?: string | null
          created_at?: string
          id?: string
          status?: Database["public"]["Enums"]["status_conversa_suporte"]
          updated_at?: string
          user_id: string
        }
        Update: {
          assunto?: string
          atendido_por?: string | null
          created_at?: string
          id?: string
          status?: Database["public"]["Enums"]["status_conversa_suporte"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      cota_registros_apagados: {
        Row: {
          apagado_em: string
          criado_em: string | null
          execucao_id: string | null
          id: string
          tipo: string
          user_id: string
        }
        Insert: {
          apagado_em?: string
          criado_em?: string | null
          execucao_id?: string | null
          id?: string
          tipo: string
          user_id: string
        }
        Update: {
          apagado_em?: string
          criado_em?: string | null
          execucao_id?: string | null
          id?: string
          tipo?: string
          user_id?: string
        }
        Relationships: []
      }
      crm_automacoes: {
        Row: {
          ativo: boolean | null
          condicao: string
          condicao_label: string
          created_at: string | null
          estagio_destino_id: string | null
          id: string
          prioridade: number | null
          updated_at: string | null
        }
        Insert: {
          ativo?: boolean | null
          condicao: string
          condicao_label: string
          created_at?: string | null
          estagio_destino_id?: string | null
          id?: string
          prioridade?: number | null
          updated_at?: string | null
        }
        Update: {
          ativo?: boolean | null
          condicao?: string
          condicao_label?: string
          created_at?: string | null
          estagio_destino_id?: string | null
          id?: string
          prioridade?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_automacoes_estagio_destino_id_fkey"
            columns: ["estagio_destino_id"]
            isOneToOne: false
            referencedRelation: "crm_estagios"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_configuracoes: {
        Row: {
          campos_visiveis: string[] | null
          cards_compactos: boolean | null
          colunas_por_linha: number | null
          created_at: string | null
          id: string
          layout_tipo: string | null
          mostrar_avatar: boolean | null
          mostrar_badges: boolean | null
          ordenacao: string | null
          ordenacao_direcao: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          campos_visiveis?: string[] | null
          cards_compactos?: boolean | null
          colunas_por_linha?: number | null
          created_at?: string | null
          id?: string
          layout_tipo?: string | null
          mostrar_avatar?: boolean | null
          mostrar_badges?: boolean | null
          ordenacao?: string | null
          ordenacao_direcao?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          campos_visiveis?: string[] | null
          cards_compactos?: boolean | null
          colunas_por_linha?: number | null
          created_at?: string | null
          id?: string
          layout_tipo?: string | null
          mostrar_avatar?: boolean | null
          mostrar_badges?: boolean | null
          ordenacao?: string | null
          ordenacao_direcao?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      crm_estagios: {
        Row: {
          cor: string
          created_at: string | null
          descricao: string | null
          filtro: Json | null
          id: string
          nome: string
          ordem: number
          updated_at: string | null
        }
        Insert: {
          cor?: string
          created_at?: string | null
          descricao?: string | null
          filtro?: Json | null
          id?: string
          nome: string
          ordem?: number
          updated_at?: string | null
        }
        Update: {
          cor?: string
          created_at?: string | null
          descricao?: string | null
          filtro?: Json | null
          id?: string
          nome?: string
          ordem?: number
          updated_at?: string | null
        }
        Relationships: []
      }
      crm_usuarios: {
        Row: {
          atribuido_para: string | null
          created_at: string | null
          estagio_id: string | null
          id: string
          notas: string | null
          prioridade: string | null
          proximo_contato: string | null
          tags: string[] | null
          ultima_interacao: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          atribuido_para?: string | null
          created_at?: string | null
          estagio_id?: string | null
          id?: string
          notas?: string | null
          prioridade?: string | null
          proximo_contato?: string | null
          tags?: string[] | null
          ultima_interacao?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          atribuido_para?: string | null
          created_at?: string | null
          estagio_id?: string | null
          id?: string
          notas?: string | null
          prioridade?: string | null
          proximo_contato?: string | null
          tags?: string[] | null
          ultima_interacao?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_usuarios_estagio_id_fkey"
            columns: ["estagio_id"]
            isOneToOne: false
            referencedRelation: "crm_estagios"
            referencedColumns: ["id"]
          },
        ]
      }
      cupons: {
        Row: {
          ativo: boolean
          codigo: string
          created_at: string
          expira_em: string | null
          id: string
          tipo: string
          usos_atuais: number
          usos_maximos: number | null
          valor: number
        }
        Insert: {
          ativo?: boolean
          codigo: string
          created_at?: string
          expira_em?: string | null
          id?: string
          tipo: string
          usos_atuais?: number
          usos_maximos?: number | null
          valor: number
        }
        Update: {
          ativo?: boolean
          codigo?: string
          created_at?: string
          expira_em?: string | null
          id?: string
          tipo?: string
          usos_atuais?: number
          usos_maximos?: number | null
          valor?: number
        }
        Relationships: []
      }
      dispositivo_imeis: {
        Row: {
          created_at: string | null
          dispositivo_id: string
          id: string
          imei: string
          venda_id: string | null
          vendido: boolean
        }
        Insert: {
          created_at?: string | null
          dispositivo_id: string
          id?: string
          imei: string
          venda_id?: string | null
          vendido?: boolean
        }
        Update: {
          created_at?: string | null
          dispositivo_id?: string
          id?: string
          imei?: string
          venda_id?: string | null
          vendido?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "dispositivo_imeis_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispositivo_imeis_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispositivo_imeis_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispositivo_imeis_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas_ativas"
            referencedColumns: ["id"]
          },
        ]
      }
      dispositivos: {
        Row: {
          capacidade_gb: number | null
          cest: string | null
          checklist: Json | null
          codigo_barras: string | null
          compra_id: string | null
          condicao: string
          cor: string | null
          created_at: string | null
          custo: number | null
          deleted_at: string | null
          empresa_id: string | null
          exibir_no_catalogo: boolean | null
          fornecedor_id: string | null
          foto_url: string | null
          fotos: Json | null
          garantia: boolean | null
          id: string
          imei: string | null
          imei2: string | null
          lucro: number | null
          marca: string
          modelo: string
          ncm: string | null
          numero_serie: string | null
          origem_tipo: string | null
          perfil_tributario_id: string | null
          preco: number | null
          preco_promocional: number | null
          quantidade: number
          saude_bateria: number | null
          subtipo_computador: string | null
          tempo_garantia: number | null
          tipo: string
          unidade: string | null
          user_id: string
          vendido: boolean | null
        }
        Insert: {
          capacidade_gb?: number | null
          cest?: string | null
          checklist?: Json | null
          codigo_barras?: string | null
          compra_id?: string | null
          condicao?: string
          cor?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          empresa_id?: string | null
          exibir_no_catalogo?: boolean | null
          fornecedor_id?: string | null
          foto_url?: string | null
          fotos?: Json | null
          garantia?: boolean | null
          id?: string
          imei?: string | null
          imei2?: string | null
          lucro?: number | null
          marca: string
          modelo: string
          ncm?: string | null
          numero_serie?: string | null
          origem_tipo?: string | null
          perfil_tributario_id?: string | null
          preco?: number | null
          preco_promocional?: number | null
          quantidade?: number
          saude_bateria?: number | null
          subtipo_computador?: string | null
          tempo_garantia?: number | null
          tipo: string
          unidade?: string | null
          user_id: string
          vendido?: boolean | null
        }
        Update: {
          capacidade_gb?: number | null
          cest?: string | null
          checklist?: Json | null
          codigo_barras?: string | null
          compra_id?: string | null
          condicao?: string
          cor?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          empresa_id?: string | null
          exibir_no_catalogo?: boolean | null
          fornecedor_id?: string | null
          foto_url?: string | null
          fotos?: Json | null
          garantia?: boolean | null
          id?: string
          imei?: string | null
          imei2?: string | null
          lucro?: number | null
          marca?: string
          modelo?: string
          ncm?: string | null
          numero_serie?: string | null
          origem_tipo?: string | null
          perfil_tributario_id?: string | null
          preco?: number | null
          preco_promocional?: number | null
          quantidade?: number
          saude_bateria?: number | null
          subtipo_computador?: string | null
          tempo_garantia?: number | null
          tipo?: string
          unidade?: string | null
          user_id?: string
          vendido?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "dispositivos_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compras_dispositivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispositivos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispositivos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
        ]
      }
      empresa_metas: {
        Row: {
          ano: number | null
          created_at: string | null
          empresa_id: string | null
          id: string
          mes: number | null
          periodo: string
          proprietario_id: string | null
          tipo: string
          valor: number
        }
        Insert: {
          ano?: number | null
          created_at?: string | null
          empresa_id?: string | null
          id?: string
          mes?: number | null
          periodo: string
          proprietario_id?: string | null
          tipo: string
          valor: number
        }
        Update: {
          ano?: number | null
          created_at?: string | null
          empresa_id?: string | null
          id?: string
          mes?: number | null
          periodo?: string
          proprietario_id?: string | null
          tipo?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "empresa_metas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      empresa_usuarios: {
        Row: {
          ativa: boolean | null
          created_at: string | null
          empresa_id: string | null
          gerente_id: string | null
          id: string
          permissoes: Json | null
          proprietario_id: string | null
        }
        Insert: {
          ativa?: boolean | null
          created_at?: string | null
          empresa_id?: string | null
          gerente_id?: string | null
          id?: string
          permissoes?: Json | null
          proprietario_id?: string | null
        }
        Update: {
          ativa?: boolean | null
          created_at?: string | null
          empresa_id?: string | null
          gerente_id?: string | null
          id?: string
          permissoes?: Json | null
          proprietario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "empresa_usuarios_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      empresas: {
        Row: {
          ativa: boolean | null
          cidade: string | null
          cnpj: string | null
          created_at: string | null
          endereco: string | null
          estado: string | null
          id: string
          logo_url: string | null
          nome: string
          proprietario_id: string | null
          telefone: string | null
          tipo: string
          updated_at: string | null
        }
        Insert: {
          ativa?: boolean | null
          cidade?: string | null
          cnpj?: string | null
          created_at?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          logo_url?: string | null
          nome: string
          proprietario_id?: string | null
          telefone?: string | null
          tipo?: string
          updated_at?: string | null
        }
        Update: {
          ativa?: boolean | null
          cidade?: string | null
          cnpj?: string | null
          created_at?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          logo_url?: string | null
          nome?: string
          proprietario_id?: string | null
          telefone?: string | null
          tipo?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      entradas_estoque: {
        Row: {
          conta_id: string | null
          created_at: string
          criado_por: string | null
          custo_anterior: number | null
          custo_resultante: number | null
          custo_total: number | null
          custo_unitario: number | null
          data: string
          empresa_id: string | null
          fornecedor_id: string | null
          id: string
          item_nome: string
          item_tipo: string
          observacao: string | null
          peca_id: string | null
          produto_id: string | null
          quantidade: number
          quantidade_anterior: number | null
          user_id: string
        }
        Insert: {
          conta_id?: string | null
          created_at?: string
          criado_por?: string | null
          custo_anterior?: number | null
          custo_resultante?: number | null
          custo_total?: number | null
          custo_unitario?: number | null
          data?: string
          empresa_id?: string | null
          fornecedor_id?: string | null
          id?: string
          item_nome: string
          item_tipo: string
          observacao?: string | null
          peca_id?: string | null
          produto_id?: string | null
          quantidade: number
          quantidade_anterior?: number | null
          user_id: string
        }
        Update: {
          conta_id?: string | null
          created_at?: string
          criado_por?: string | null
          custo_anterior?: number | null
          custo_resultante?: number | null
          custo_total?: number | null
          custo_unitario?: number | null
          data?: string
          empresa_id?: string | null
          fornecedor_id?: string | null
          id?: string
          item_nome?: string
          item_tipo?: string
          observacao?: string | null
          peca_id?: string | null
          produto_id?: string | null
          quantidade?: number
          quantidade_anterior?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entradas_estoque_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "contas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entradas_estoque_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entradas_estoque_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entradas_estoque_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entradas_estoque_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      extrato_lancamentos_manuais: {
        Row: {
          categoria: string
          conta_no_saldo: boolean
          created_at: string
          criado_por: string | null
          data: string
          empresa_id: string | null
          id: string
          motivo: string | null
          natureza: string | null
          periodo_fim: string | null
          periodo_inicio: string | null
          tipo: string
          user_id: string
          valor: number
        }
        Insert: {
          categoria?: string
          conta_no_saldo?: boolean
          created_at?: string
          criado_por?: string | null
          data?: string
          empresa_id?: string | null
          id?: string
          motivo?: string | null
          natureza?: string | null
          periodo_fim?: string | null
          periodo_inicio?: string | null
          tipo: string
          user_id: string
          valor: number
        }
        Update: {
          categoria?: string
          conta_no_saldo?: boolean
          created_at?: string
          criado_por?: string | null
          data?: string
          empresa_id?: string | null
          id?: string
          motivo?: string | null
          natureza?: string | null
          periodo_fim?: string | null
          periodo_inicio?: string | null
          tipo?: string
          user_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "extrato_lancamentos_manuais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      feedbacks: {
        Row: {
          created_at: string
          descricao: string
          id: string
          respondido_por: string | null
          resposta_admin: string | null
          status: Database["public"]["Enums"]["status_feedback"]
          tipo: Database["public"]["Enums"]["tipo_feedback"]
          titulo: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          descricao: string
          id?: string
          respondido_por?: string | null
          resposta_admin?: string | null
          status?: Database["public"]["Enums"]["status_feedback"]
          tipo: Database["public"]["Enums"]["tipo_feedback"]
          titulo: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          descricao?: string
          id?: string
          respondido_por?: string | null
          resposta_admin?: string | null
          status?: Database["public"]["Enums"]["status_feedback"]
          tipo?: Database["public"]["Enums"]["tipo_feedback"]
          titulo?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      fidelidade_config: {
        Row: {
          ativo: boolean | null
          created_at: string | null
          id: string
          pontos_por_real_os: number | null
          pontos_por_real_venda: number | null
          tipo_resgate: string | null
          updated_at: string | null
          user_id: string | null
          validade_pontos_dias: number | null
        }
        Insert: {
          ativo?: boolean | null
          created_at?: string | null
          id?: string
          pontos_por_real_os?: number | null
          pontos_por_real_venda?: number | null
          tipo_resgate?: string | null
          updated_at?: string | null
          user_id?: string | null
          validade_pontos_dias?: number | null
        }
        Update: {
          ativo?: boolean | null
          created_at?: string | null
          id?: string
          pontos_por_real_os?: number | null
          pontos_por_real_venda?: number | null
          tipo_resgate?: string | null
          updated_at?: string | null
          user_id?: string | null
          validade_pontos_dias?: number | null
        }
        Relationships: []
      }
      fidelidade_niveis: {
        Row: {
          beneficio: string | null
          cor: string | null
          created_at: string | null
          id: string
          nome: string
          ordem: number | null
          pontos_minimos: number
          user_id: string | null
        }
        Insert: {
          beneficio?: string | null
          cor?: string | null
          created_at?: string | null
          id?: string
          nome: string
          ordem?: number | null
          pontos_minimos: number
          user_id?: string | null
        }
        Update: {
          beneficio?: string | null
          cor?: string | null
          created_at?: string | null
          id?: string
          nome?: string
          ordem?: number | null
          pontos_minimos?: number
          user_id?: string | null
        }
        Relationships: []
      }
      fidelidade_pontos: {
        Row: {
          cliente_id: string | null
          created_at: string | null
          descricao: string | null
          expires_at: string | null
          id: string
          pontos: number
          referencia_id: string | null
          tipo: string
          user_id: string | null
        }
        Insert: {
          cliente_id?: string | null
          created_at?: string | null
          descricao?: string | null
          expires_at?: string | null
          id?: string
          pontos: number
          referencia_id?: string | null
          tipo: string
          user_id?: string | null
        }
        Update: {
          cliente_id?: string | null
          created_at?: string | null
          descricao?: string | null
          expires_at?: string | null
          id?: string
          pontos?: number
          referencia_id?: string | null
          tipo?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fidelidade_pontos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fidelidade_pontos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
        ]
      }
      fidelidade_resgates: {
        Row: {
          cliente_id: string | null
          created_at: string | null
          cupom_codigo: string | null
          descricao: string | null
          id: string
          pontos_resgatados: number
          tipo_resgate: string
          user_id: string | null
          valor_desconto: number | null
        }
        Insert: {
          cliente_id?: string | null
          created_at?: string | null
          cupom_codigo?: string | null
          descricao?: string | null
          id?: string
          pontos_resgatados: number
          tipo_resgate: string
          user_id?: string | null
          valor_desconto?: number | null
        }
        Update: {
          cliente_id?: string | null
          created_at?: string | null
          cupom_codigo?: string | null
          descricao?: string | null
          id?: string
          pontos_resgatados?: number
          tipo_resgate?: string
          user_id?: string | null
          valor_desconto?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fidelidade_resgates_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fidelidade_resgates_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
        ]
      }
      fiscal_config: {
        Row: {
          ambiente: string
          ativo: boolean
          certificado_status: string | null
          certificado_validade: string | null
          cnae: string | null
          codigo_ibge_municipio: string | null
          created_at: string
          empresa_id: string | null
          id: string
          nfse_aliquota_simples: number | null
          nfse_atividade_simples: string | null
          nfse_codigo_nbs: string | null
          nfse_codigo_servico_municipal: string | null
          nfse_codigo_tributacao_nacional: string | null
          nfse_item_lista_servico: string | null
          nfse_revisado_contador: boolean
          pdv_ao_fechar: string
          regime_tributario: string | null
          serie_nfce: string | null
          serie_nfe: string | null
          serie_nfse: string | null
          spedy_company_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          ambiente?: string
          ativo?: boolean
          certificado_status?: string | null
          certificado_validade?: string | null
          cnae?: string | null
          codigo_ibge_municipio?: string | null
          created_at?: string
          empresa_id?: string | null
          id?: string
          nfse_aliquota_simples?: number | null
          nfse_atividade_simples?: string | null
          nfse_codigo_nbs?: string | null
          nfse_codigo_servico_municipal?: string | null
          nfse_codigo_tributacao_nacional?: string | null
          nfse_item_lista_servico?: string | null
          nfse_revisado_contador?: boolean
          pdv_ao_fechar?: string
          regime_tributario?: string | null
          serie_nfce?: string | null
          serie_nfe?: string | null
          serie_nfse?: string | null
          spedy_company_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ambiente?: string
          ativo?: boolean
          certificado_status?: string | null
          certificado_validade?: string | null
          cnae?: string | null
          codigo_ibge_municipio?: string | null
          created_at?: string
          empresa_id?: string | null
          id?: string
          nfse_aliquota_simples?: number | null
          nfse_atividade_simples?: string | null
          nfse_codigo_nbs?: string | null
          nfse_codigo_servico_municipal?: string | null
          nfse_codigo_tributacao_nacional?: string | null
          nfse_item_lista_servico?: string | null
          nfse_revisado_contador?: boolean
          pdv_ao_fechar?: string
          regime_tributario?: string | null
          serie_nfce?: string | null
          serie_nfe?: string | null
          serie_nfse?: string | null
          spedy_company_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fiscal_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      fiscal_perfis_tributarios: {
        Row: {
          aliquota_credito_sn: number | null
          ativo: boolean
          cfop: string | null
          confirmado_em: string | null
          confirmado_por: string | null
          created_at: string
          csosn_cst: string | null
          descricao: string | null
          id: string
          nome: string
          origem: string | null
          pis_cofins: string | null
          regime_tributario: string | null
          tipo_item: string
          uf: string | null
          updated_at: string
          user_id: string | null
          validado_em: string | null
          validado_por: string | null
          versao: number
        }
        Insert: {
          aliquota_credito_sn?: number | null
          ativo?: boolean
          cfop?: string | null
          confirmado_em?: string | null
          confirmado_por?: string | null
          created_at?: string
          csosn_cst?: string | null
          descricao?: string | null
          id?: string
          nome: string
          origem?: string | null
          pis_cofins?: string | null
          regime_tributario?: string | null
          tipo_item: string
          uf?: string | null
          updated_at?: string
          user_id?: string | null
          validado_em?: string | null
          validado_por?: string | null
          versao?: number
        }
        Update: {
          aliquota_credito_sn?: number | null
          ativo?: boolean
          cfop?: string | null
          confirmado_em?: string | null
          confirmado_por?: string | null
          created_at?: string
          csosn_cst?: string | null
          descricao?: string | null
          id?: string
          nome?: string
          origem?: string | null
          pis_cofins?: string | null
          regime_tributario?: string | null
          tipo_item?: string
          uf?: string | null
          updated_at?: string
          user_id?: string | null
          validado_em?: string | null
          validado_por?: string | null
          versao?: number
        }
        Relationships: []
      }
      followup_control: {
        Row: {
          enviado_em: string | null
          etapa: string
          id: string
          user_id: string
        }
        Insert: {
          enviado_em?: string | null
          etapa: string
          id?: string
          user_id: string
        }
        Update: {
          enviado_em?: string | null
          etapa?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      formas_pagamento_customizadas: {
        Row: {
          ativo: boolean
          created_at: string
          empresa_id: string | null
          id: string
          nome: string
          user_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          empresa_id?: string | null
          id?: string
          nome: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          empresa_id?: string | null
          id?: string
          nome?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "formas_pagamento_customizadas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      fornecedores: {
        Row: {
          ativo: boolean | null
          celular: string | null
          cep: string | null
          cidade: string | null
          cnpj: string | null
          cpf: string | null
          created_at: string | null
          deleted_at: string | null
          email: string | null
          empresa_id: string | null
          endereco: string | null
          estado: string | null
          id: string
          nome: string
          nome_fantasia: string | null
          observacoes: string | null
          telefone: string | null
          tipo: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          ativo?: boolean | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          cpf?: string | null
          created_at?: string | null
          deleted_at?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          nome: string
          nome_fantasia?: string | null
          observacoes?: string | null
          telefone?: string | null
          tipo: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          ativo?: boolean | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          cpf?: string | null
          created_at?: string | null
          deleted_at?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          nome?: string
          nome_fantasia?: string | null
          observacoes?: string | null
          telefone?: string | null
          tipo?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fornecedores_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      grupo_compatibilidade_modelos: {
        Row: {
          grupo_id: string
          id: string
          marca: string
          modelo: string
        }
        Insert: {
          grupo_id: string
          id?: string
          marca: string
          modelo: string
        }
        Update: {
          grupo_id?: string
          id?: string
          marca?: string
          modelo?: string
        }
        Relationships: [
          {
            foreignKeyName: "grupo_compatibilidade_modelos_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupos_compatibilidade_pelicula"
            referencedColumns: ["id"]
          },
        ]
      }
      grupos_compatibilidade_pelicula: {
        Row: {
          criado_em: string
          criado_por: string | null
          id: string
          nome: string
          tipo: string
        }
        Insert: {
          criado_em?: string
          criado_por?: string | null
          id?: string
          nome: string
          tipo?: string
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          id?: string
          nome?: string
          tipo?: string
        }
        Relationships: []
      }
      historico_bloqueios: {
        Row: {
          acao: string
          admin_email: string | null
          admin_id: string
          admin_nome: string | null
          created_at: string
          id: string
          motivo: string | null
          tipo_bloqueio: string | null
          user_email: string | null
          user_id: string
          user_nome: string | null
        }
        Insert: {
          acao: string
          admin_email?: string | null
          admin_id: string
          admin_nome?: string | null
          created_at?: string
          id?: string
          motivo?: string | null
          tipo_bloqueio?: string | null
          user_email?: string | null
          user_id: string
          user_nome?: string | null
        }
        Update: {
          acao?: string
          admin_email?: string | null
          admin_id?: string
          admin_nome?: string | null
          created_at?: string
          id?: string
          motivo?: string | null
          tipo_bloqueio?: string | null
          user_email?: string | null
          user_id?: string
          user_nome?: string | null
        }
        Relationships: []
      }
      indicacao_codigos: {
        Row: {
          codigo: string
          criado_em: string
          user_id: string
        }
        Insert: {
          codigo: string
          criado_em?: string
          user_id: string
        }
        Update: {
          codigo?: string
          criado_em?: string
          user_id?: string
        }
        Relationships: []
      }
      indicacao_tentativas: {
        Row: {
          tentativas: number
          ultima_em: string
          user_id: string
        }
        Insert: {
          tentativas?: number
          ultima_em?: string
          user_id: string
        }
        Update: {
          tentativas?: number
          ultima_em?: string
          user_id?: string
        }
        Relationships: []
      }
      indicacoes: {
        Row: {
          codigo: string
          criada_em: string
          id: string
          indicado_id: string
          indicador_id: string
        }
        Insert: {
          codigo: string
          criada_em?: string
          id?: string
          indicado_id: string
          indicador_id: string
        }
        Update: {
          codigo?: string
          criada_em?: string
          id?: string
          indicado_id?: string
          indicador_id?: string
        }
        Relationships: []
      }
      kirvano_eventos: {
        Row: {
          created_at: string | null
          dados: Json
          email_usuario: string | null
          id: string
          kirvano_event_id: string
          plano_tipo: string | null
          processado: boolean | null
          tipo: string
        }
        Insert: {
          created_at?: string | null
          dados: Json
          email_usuario?: string | null
          id?: string
          kirvano_event_id: string
          plano_tipo?: string | null
          processado?: boolean | null
          tipo: string
        }
        Update: {
          created_at?: string | null
          dados?: Json
          email_usuario?: string | null
          id?: string
          kirvano_event_id?: string
          plano_tipo?: string | null
          processado?: boolean | null
          tipo?: string
        }
        Relationships: []
      }
      liberacoes_temporarias: {
        Row: {
          admin_id: string
          bloqueado_admin_anterior: boolean | null
          bloqueado_tipo_anterior: string | null
          concedido_em: string
          created_at: string
          data_fim_anterior: string | null
          data_proxima_cobranca_anterior: string | null
          duracao_texto: string | null
          email: string | null
          era_pagante_real: boolean
          estado: string
          expira_em: string
          id: string
          motivo: string | null
          plano_anterior: string | null
          plano_concedido: string
          revertido_em: string | null
          revertido_por: string | null
          status_anterior: string | null
          status_concedido: string
          trial_with_card_anterior: boolean | null
          user_id: string
        }
        Insert: {
          admin_id: string
          bloqueado_admin_anterior?: boolean | null
          bloqueado_tipo_anterior?: string | null
          concedido_em?: string
          created_at?: string
          data_fim_anterior?: string | null
          data_proxima_cobranca_anterior?: string | null
          duracao_texto?: string | null
          email?: string | null
          era_pagante_real?: boolean
          estado?: string
          expira_em: string
          id?: string
          motivo?: string | null
          plano_anterior?: string | null
          plano_concedido: string
          revertido_em?: string | null
          revertido_por?: string | null
          status_anterior?: string | null
          status_concedido: string
          trial_with_card_anterior?: boolean | null
          user_id: string
        }
        Update: {
          admin_id?: string
          bloqueado_admin_anterior?: boolean | null
          bloqueado_tipo_anterior?: string | null
          concedido_em?: string
          created_at?: string
          data_fim_anterior?: string | null
          data_proxima_cobranca_anterior?: string | null
          duracao_texto?: string | null
          email?: string | null
          era_pagante_real?: boolean
          estado?: string
          expira_em?: string
          id?: string
          motivo?: string | null
          plano_anterior?: string | null
          plano_concedido?: string
          revertido_em?: string | null
          revertido_por?: string | null
          status_anterior?: string | null
          status_concedido?: string
          trial_with_card_anterior?: boolean | null
          user_id?: string
        }
        Relationships: []
      }
      lista_compras: {
        Row: {
          concluido: boolean
          created_at: string
          id: string
          lista_id: string | null
          nome: string
          ordem: number
          quantidade: string
          user_id: string
        }
        Insert: {
          concluido?: boolean
          created_at?: string
          id?: string
          lista_id?: string | null
          nome: string
          ordem?: number
          quantidade?: string
          user_id: string
        }
        Update: {
          concluido?: boolean
          created_at?: string
          id?: string
          lista_id?: string | null
          nome?: string
          ordem?: number
          quantidade?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lista_compras_lista_id_fkey"
            columns: ["lista_id"]
            isOneToOne: false
            referencedRelation: "listas_compras"
            referencedColumns: ["id"]
          },
        ]
      }
      listas_compras: {
        Row: {
          created_at: string
          id: string
          nome: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      loja_funcionarios: {
        Row: {
          ativo: boolean | null
          base_comissao: string | null
          cargo: string | null
          comissao_calculo: string
          comissao_escopo: string | null
          comissao_tipo: string | null
          comissao_valor: number | null
          comissoes_por_cargo: Json | null
          convite_aceito_em: string | null
          convite_expira_em: string | null
          convite_token: string | null
          created_at: string | null
          eh_dono: boolean
          email: string
          empresa_id: string | null
          funcionario_user_id: string | null
          id: string
          loja_user_id: string
          nome: string
          permissoes: Json
          updated_at: string | null
        }
        Insert: {
          ativo?: boolean | null
          base_comissao?: string | null
          cargo?: string | null
          comissao_calculo?: string
          comissao_escopo?: string | null
          comissao_tipo?: string | null
          comissao_valor?: number | null
          comissoes_por_cargo?: Json | null
          convite_aceito_em?: string | null
          convite_expira_em?: string | null
          convite_token?: string | null
          created_at?: string | null
          eh_dono?: boolean
          email: string
          empresa_id?: string | null
          funcionario_user_id?: string | null
          id?: string
          loja_user_id: string
          nome: string
          permissoes?: Json
          updated_at?: string | null
        }
        Update: {
          ativo?: boolean | null
          base_comissao?: string | null
          cargo?: string | null
          comissao_calculo?: string
          comissao_escopo?: string | null
          comissao_tipo?: string | null
          comissao_valor?: number | null
          comissoes_por_cargo?: Json | null
          convite_aceito_em?: string | null
          convite_expira_em?: string | null
          convite_token?: string | null
          created_at?: string | null
          eh_dono?: boolean
          email?: string
          empresa_id?: string | null
          funcionario_user_id?: string | null
          id?: string
          loja_user_id?: string
          nome?: string
          permissoes?: Json
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loja_funcionarios_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mensagens_suporte: {
        Row: {
          conversa_id: string
          created_at: string
          id: string
          is_admin: boolean
          lida: boolean
          mensagem: string
          remetente_id: string
        }
        Insert: {
          conversa_id: string
          created_at?: string
          id?: string
          is_admin?: boolean
          lida?: boolean
          mensagem: string
          remetente_id: string
        }
        Update: {
          conversa_id?: string
          created_at?: string
          id?: string
          is_admin?: boolean
          lida?: boolean
          mensagem?: string
          remetente_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mensagens_suporte_conversa_id_fkey"
            columns: ["conversa_id"]
            isOneToOne: false
            referencedRelation: "conversas_suporte"
            referencedColumns: ["id"]
          },
        ]
      }
      motivos_nao_renovacao: {
        Row: {
          assinatura_id: string | null
          ciclo_vencimento_ref: string
          created_at: string
          id: string
          modal_exibido_em: string
          motivo_categoria: string | null
          motivo_texto: string | null
          plano_tipo: string | null
          respondido_em: string | null
          status_assinatura: string | null
          user_id: string
        }
        Insert: {
          assinatura_id?: string | null
          ciclo_vencimento_ref: string
          created_at?: string
          id?: string
          modal_exibido_em?: string
          motivo_categoria?: string | null
          motivo_texto?: string | null
          plano_tipo?: string | null
          respondido_em?: string | null
          status_assinatura?: string | null
          user_id: string
        }
        Update: {
          assinatura_id?: string | null
          ciclo_vencimento_ref?: string
          created_at?: string
          id?: string
          modal_exibido_em?: string
          motivo_categoria?: string | null
          motivo_texto?: string | null
          plano_tipo?: string | null
          respondido_em?: string | null
          status_assinatura?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "motivos_nao_renovacao_assinatura_id_fkey"
            columns: ["assinatura_id"]
            isOneToOne: false
            referencedRelation: "assinaturas"
            referencedColumns: ["id"]
          },
        ]
      }
      notas_fiscais: {
        Row: {
          ambiente: string
          ambiente_emissor: string | null
          autorizada_em: string | null
          cancelada_em: string | null
          chave: string | null
          created_at: string
          emitida_em: string | null
          emitida_por: string | null
          empresa_id: string | null
          id: string
          incerto: boolean
          motivo_cancelamento: string | null
          motivo_erro: string | null
          numero: string | null
          origem: string
          origem_id: string
          payload_enviado: Json | null
          pdf_url: string | null
          protocolo: string | null
          referencia: string
          retorno: Json | null
          serie: string | null
          spedy_id: string | null
          spedy_status: string | null
          status: string
          tentativa: number
          tipo: string
          updated_at: string
          user_id: string
          valor_total: number | null
          xml_url: string | null
        }
        Insert: {
          ambiente: string
          ambiente_emissor?: string | null
          autorizada_em?: string | null
          cancelada_em?: string | null
          chave?: string | null
          created_at?: string
          emitida_em?: string | null
          emitida_por?: string | null
          empresa_id?: string | null
          id?: string
          incerto?: boolean
          motivo_cancelamento?: string | null
          motivo_erro?: string | null
          numero?: string | null
          origem: string
          origem_id: string
          payload_enviado?: Json | null
          pdf_url?: string | null
          protocolo?: string | null
          referencia: string
          retorno?: Json | null
          serie?: string | null
          spedy_id?: string | null
          spedy_status?: string | null
          status?: string
          tentativa?: number
          tipo: string
          updated_at?: string
          user_id: string
          valor_total?: number | null
          xml_url?: string | null
        }
        Update: {
          ambiente?: string
          ambiente_emissor?: string | null
          autorizada_em?: string | null
          cancelada_em?: string | null
          chave?: string | null
          created_at?: string
          emitida_em?: string | null
          emitida_por?: string | null
          empresa_id?: string | null
          id?: string
          incerto?: boolean
          motivo_cancelamento?: string | null
          motivo_erro?: string | null
          numero?: string | null
          origem?: string
          origem_id?: string
          payload_enviado?: Json | null
          pdf_url?: string | null
          protocolo?: string | null
          referencia?: string
          retorno?: Json | null
          serie?: string | null
          spedy_id?: string | null
          spedy_status?: string | null
          status?: string
          tentativa?: number
          tipo?: string
          updated_at?: string
          user_id?: string
          valor_total?: number | null
          xml_url?: string | null
        }
        Relationships: []
      }
      notification_rules: {
        Row: {
          active: boolean
          body_template: string
          condition: Json | null
          condition_label: string | null
          created_at: string
          event_type: string
          id: string
          sound: string | null
          target: string
          title_template: string
          updated_at: string
          url_template: string | null
        }
        Insert: {
          active?: boolean
          body_template: string
          condition?: Json | null
          condition_label?: string | null
          created_at?: string
          event_type: string
          id?: string
          sound?: string | null
          target?: string
          title_template: string
          updated_at?: string
          url_template?: string | null
        }
        Update: {
          active?: boolean
          body_template?: string
          condition?: Json | null
          condition_label?: string | null
          created_at?: string
          event_type?: string
          id?: string
          sound?: string | null
          target?: string
          title_template?: string
          updated_at?: string
          url_template?: string | null
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          created_at: string | null
          id: string
          opened_at: string | null
          sent_at: string | null
          title: string
          type: string | null
          url: string | null
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string | null
          id?: string
          opened_at?: string | null
          sent_at?: string | null
          title: string
          type?: string | null
          url?: string | null
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string | null
          id?: string
          opened_at?: string | null
          sent_at?: string | null
          title?: string
          type?: string | null
          url?: string | null
          user_id?: string
        }
        Relationships: []
      }
      novidades: {
        Row: {
          ativo: boolean
          conteudo: Json
          created_at: string
          created_by: string | null
          data_fim: string | null
          data_inicio: string
          descricao: string | null
          id: string
          layout_config: Json | null
          prioridade: number
          publico_alvo: string[]
          thumbnail_url: string | null
          titulo: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          conteudo?: Json
          created_at?: string
          created_by?: string | null
          data_fim?: string | null
          data_inicio?: string
          descricao?: string | null
          id?: string
          layout_config?: Json | null
          prioridade?: number
          publico_alvo?: string[]
          thumbnail_url?: string | null
          titulo: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          conteudo?: Json
          created_at?: string
          created_by?: string | null
          data_fim?: string | null
          data_inicio?: string
          descricao?: string | null
          id?: string
          layout_config?: Json | null
          prioridade?: number
          publico_alvo?: string[]
          thumbnail_url?: string | null
          titulo?: string
          updated_at?: string
        }
        Relationships: []
      }
      onboarding_config: {
        Row: {
          ativo: boolean
          config_passos: Json
          flow_config: Json | null
          id: string
          mostrar_para_usuarios_ativos: boolean
          publico_alvo: string[]
          textos_personalizados: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          ativo?: boolean
          config_passos?: Json
          flow_config?: Json | null
          id?: string
          mostrar_para_usuarios_ativos?: boolean
          publico_alvo?: string[]
          textos_personalizados?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ativo?: boolean
          config_passos?: Json
          flow_config?: Json | null
          id?: string
          mostrar_para_usuarios_ativos?: boolean
          publico_alvo?: string[]
          textos_personalizados?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      orcamentos: {
        Row: {
          checklist: Json | null
          cliente_email: string | null
          cliente_id: string | null
          cliente_nome: string | null
          cliente_telefone: string | null
          cor_dispositivo: string | null
          created_at: string
          data_validade: string | null
          deleted_at: string | null
          desconto: number
          empresa_id: string | null
          fabricante: string | null
          id: string
          itens: Json
          marca_dispositivo: string | null
          modelo_dispositivo: string | null
          numero_orcamento: string
          observacoes: string | null
          sistema_operacional: string | null
          status: string
          subtotal: number
          termos_condicoes: string | null
          tipo_dispositivo: string | null
          updated_at: string
          user_id: string
          validade_dias: number
          valor_total: number
        }
        Insert: {
          checklist?: Json | null
          cliente_email?: string | null
          cliente_id?: string | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          cor_dispositivo?: string | null
          created_at?: string
          data_validade?: string | null
          deleted_at?: string | null
          desconto?: number
          empresa_id?: string | null
          fabricante?: string | null
          id?: string
          itens?: Json
          marca_dispositivo?: string | null
          modelo_dispositivo?: string | null
          numero_orcamento: string
          observacoes?: string | null
          sistema_operacional?: string | null
          status?: string
          subtotal?: number
          termos_condicoes?: string | null
          tipo_dispositivo?: string | null
          updated_at?: string
          user_id: string
          validade_dias?: number
          valor_total?: number
        }
        Update: {
          checklist?: Json | null
          cliente_email?: string | null
          cliente_id?: string | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          cor_dispositivo?: string | null
          created_at?: string
          data_validade?: string | null
          deleted_at?: string | null
          desconto?: number
          empresa_id?: string | null
          fabricante?: string | null
          id?: string
          itens?: Json
          marca_dispositivo?: string | null
          modelo_dispositivo?: string | null
          numero_orcamento?: string
          observacoes?: string | null
          sistema_operacional?: string | null
          status?: string
          subtotal?: number
          termos_condicoes?: string | null
          tipo_dispositivo?: string | null
          updated_at?: string
          user_id?: string
          validade_dias?: number
          valor_total?: number
        }
        Relationships: [
          {
            foreignKeyName: "orcamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamentos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      ordens_servico: {
        Row: {
          avarias: Json | null
          cliente_id: string | null
          comissao_calculada_snapshot: number | null
          comissao_tipo_snapshot: string | null
          comissao_valor_snapshot: number | null
          created_at: string | null
          data_caixa: string | null
          data_saida: string | null
          defeito_relatado: string
          deleted_at: string | null
          deleted_by: string | null
          dispositivo_cor: string | null
          dispositivo_imei: string | null
          dispositivo_marca: string
          dispositivo_modelo: string
          dispositivo_numero_serie: string | null
          dispositivo_tipo: string
          empresa_id: string | null
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"] | null
          funcionario_id: string | null
          id: string
          is_teste: boolean
          localizacao_fisica: string | null
          nao_conta_limite: boolean
          numero_os: string
          origem_cliente: string | null
          origem_remessa_corporativa: boolean
          retirada_avisos_min: number[] | null
          retirada_prevista_em: string | null
          senha_desbloqueio: string | null
          servico_data_pagamento: string | null
          servico_fornecedor_id: string | null
          servico_id: string | null
          servico_status_pagamento: string | null
          status: string | null
          tempo_garantia: number | null
          tempo_gasto_horas: number | null
          tipo_midia: string | null
          tipo_os: string
          tipo_servico_id: string | null
          tipo_servico_nome_snapshot: string | null
          total: number | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          avarias?: Json | null
          cliente_id?: string | null
          comissao_calculada_snapshot?: number | null
          comissao_tipo_snapshot?: string | null
          comissao_valor_snapshot?: number | null
          created_at?: string | null
          data_caixa?: string | null
          data_saida?: string | null
          defeito_relatado: string
          deleted_at?: string | null
          deleted_by?: string | null
          dispositivo_cor?: string | null
          dispositivo_imei?: string | null
          dispositivo_marca: string
          dispositivo_modelo: string
          dispositivo_numero_serie?: string | null
          dispositivo_tipo: string
          empresa_id?: string | null
          forma_pagamento?:
            | Database["public"]["Enums"]["forma_pagamento"]
            | null
          funcionario_id?: string | null
          id?: string
          is_teste?: boolean
          localizacao_fisica?: string | null
          nao_conta_limite?: boolean
          numero_os: string
          origem_cliente?: string | null
          origem_remessa_corporativa?: boolean
          retirada_avisos_min?: number[] | null
          retirada_prevista_em?: string | null
          senha_desbloqueio?: string | null
          servico_data_pagamento?: string | null
          servico_fornecedor_id?: string | null
          servico_id?: string | null
          servico_status_pagamento?: string | null
          status?: string | null
          tempo_garantia?: number | null
          tempo_gasto_horas?: number | null
          tipo_midia?: string | null
          tipo_os?: string
          tipo_servico_id?: string | null
          tipo_servico_nome_snapshot?: string | null
          total?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          avarias?: Json | null
          cliente_id?: string | null
          comissao_calculada_snapshot?: number | null
          comissao_tipo_snapshot?: string | null
          comissao_valor_snapshot?: number | null
          created_at?: string | null
          data_caixa?: string | null
          data_saida?: string | null
          defeito_relatado?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dispositivo_cor?: string | null
          dispositivo_imei?: string | null
          dispositivo_marca?: string
          dispositivo_modelo?: string
          dispositivo_numero_serie?: string | null
          dispositivo_tipo?: string
          empresa_id?: string | null
          forma_pagamento?:
            | Database["public"]["Enums"]["forma_pagamento"]
            | null
          funcionario_id?: string | null
          id?: string
          is_teste?: boolean
          localizacao_fisica?: string | null
          nao_conta_limite?: boolean
          numero_os?: string
          origem_cliente?: string | null
          origem_remessa_corporativa?: boolean
          retirada_avisos_min?: number[] | null
          retirada_prevista_em?: string | null
          senha_desbloqueio?: string | null
          servico_data_pagamento?: string | null
          servico_fornecedor_id?: string | null
          servico_id?: string | null
          servico_status_pagamento?: string | null
          status?: string | null
          tempo_garantia?: number | null
          tempo_gasto_horas?: number | null
          tipo_midia?: string | null
          tipo_os?: string
          tipo_servico_id?: string | null
          tipo_servico_nome_snapshot?: string | null
          total?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ordens_servico_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_servico_fornecedor_id_fkey"
            columns: ["servico_fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_servico_id_fkey"
            columns: ["servico_id"]
            isOneToOne: false
            referencedRelation: "servicos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_tipo_servico_id_fkey"
            columns: ["tipo_servico_id"]
            isOneToOne: false
            referencedRelation: "tipos_servico"
            referencedColumns: ["id"]
          },
        ]
      }
      origem_pessoas: {
        Row: {
          ativo: boolean | null
          cep: string | null
          cidade: string | null
          cpf_cnpj: string | null
          created_at: string | null
          data_nascimento: string | null
          documento_frente_url: string | null
          documento_verso_url: string | null
          email: string | null
          empresa_id: string | null
          endereco: string | null
          estado: string | null
          id: string
          nome: string
          nome_fantasia: string | null
          observacoes: string | null
          rg: string | null
          telefone: string | null
          tipo: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          ativo?: boolean | null
          cep?: string | null
          cidade?: string | null
          cpf_cnpj?: string | null
          created_at?: string | null
          data_nascimento?: string | null
          documento_frente_url?: string | null
          documento_verso_url?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          nome: string
          nome_fantasia?: string | null
          observacoes?: string | null
          rg?: string | null
          telefone?: string | null
          tipo: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          ativo?: boolean | null
          cep?: string | null
          cidade?: string | null
          cpf_cnpj?: string | null
          created_at?: string | null
          data_nascimento?: string | null
          documento_frente_url?: string | null
          documento_verso_url?: string | null
          email?: string | null
          empresa_id?: string | null
          endereco?: string | null
          estado?: string | null
          id?: string
          nome?: string
          nome_fantasia?: string | null
          observacoes?: string | null
          rg?: string | null
          telefone?: string | null
          tipo?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "origem_pessoas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      os_audit_log: {
        Row: {
          acao: string
          created_at: string
          dados_antes: Json | null
          dados_depois: Json | null
          descricao: string | null
          id: string
          os_id: string
          user_id: string
        }
        Insert: {
          acao: string
          created_at?: string
          dados_antes?: Json | null
          dados_depois?: Json | null
          descricao?: string | null
          id?: string
          os_id: string
          user_id: string
        }
        Update: {
          acao?: string
          created_at?: string
          dados_antes?: Json | null
          dados_depois?: Json | null
          descricao?: string | null
          id?: string
          os_id?: string
          user_id?: string
        }
        Relationships: []
      }
      os_defeitos_sugeridos: {
        Row: {
          created_at: string
          id: string
          padrao_chave: string | null
          texto: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          padrao_chave?: string | null
          texto?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          padrao_chave?: string | null
          texto?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      os_dispositivos_adicionais: {
        Row: {
          avarias_visuais: Json | null
          checklist: Json | null
          created_at: string
          defeito_relatado: string | null
          dispositivo_cor: string | null
          dispositivo_fabricante: string | null
          dispositivo_imei: string | null
          dispositivo_marca: string
          dispositivo_modelo: string
          dispositivo_numero_serie: string | null
          dispositivo_sistema: string | null
          dispositivo_subtipo: string | null
          dispositivo_tipo: string
          fotos_dispositivo: Json | null
          id: string
          observacoes: string | null
          ordem: number
          os_id: string
          senha_desbloqueio: Json | null
          updated_at: string
          user_id: string
        }
        Insert: {
          avarias_visuais?: Json | null
          checklist?: Json | null
          created_at?: string
          defeito_relatado?: string | null
          dispositivo_cor?: string | null
          dispositivo_fabricante?: string | null
          dispositivo_imei?: string | null
          dispositivo_marca: string
          dispositivo_modelo: string
          dispositivo_numero_serie?: string | null
          dispositivo_sistema?: string | null
          dispositivo_subtipo?: string | null
          dispositivo_tipo: string
          fotos_dispositivo?: Json | null
          id?: string
          observacoes?: string | null
          ordem: number
          os_id: string
          senha_desbloqueio?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          avarias_visuais?: Json | null
          checklist?: Json | null
          created_at?: string
          defeito_relatado?: string | null
          dispositivo_cor?: string | null
          dispositivo_fabricante?: string | null
          dispositivo_imei?: string | null
          dispositivo_marca?: string
          dispositivo_modelo?: string
          dispositivo_numero_serie?: string | null
          dispositivo_sistema?: string | null
          dispositivo_subtipo?: string | null
          dispositivo_tipo?: string
          fotos_dispositivo?: Json | null
          id?: string
          observacoes?: string | null
          ordem?: number
          os_id?: string
          senha_desbloqueio?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "os_dispositivos_adicionais_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "os_dispositivos_adicionais_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico_ativas"
            referencedColumns: ["id"]
          },
        ]
      }
      os_localizacoes: {
        Row: {
          created_at: string | null
          id: string
          nome: string
          ordem: number | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          nome: string
          ordem?: number | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          nome?: string
          ordem?: number | null
          user_id?: string
        }
        Relationships: []
      }
      os_metas: {
        Row: {
          ano: number
          created_at: string | null
          id: string
          mes: number
          meta: number
          updated_at: string | null
          user_id: string
        }
        Insert: {
          ano: number
          created_at?: string | null
          id?: string
          mes: number
          meta: number
          updated_at?: string | null
          user_id: string
        }
        Update: {
          ano?: number
          created_at?: string | null
          id?: string
          mes?: number
          meta?: number
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      os_status_config: {
        Row: {
          ativo: boolean
          cor: string
          created_at: string | null
          gera_conta: boolean
          id: string
          is_sistema: boolean
          nome: string
          ordem: number
          pedir_data_vencimento: boolean
          slug: string
          tipo_conta: string | null
          user_id: string
        }
        Insert: {
          ativo?: boolean
          cor?: string
          created_at?: string | null
          gera_conta?: boolean
          id?: string
          is_sistema?: boolean
          nome: string
          ordem?: number
          pedir_data_vencimento?: boolean
          slug: string
          tipo_conta?: string | null
          user_id: string
        }
        Update: {
          ativo?: boolean
          cor?: string
          created_at?: string | null
          gera_conta?: boolean
          id?: string
          is_sistema?: boolean
          nome?: string
          ordem?: number
          pedir_data_vencimento?: boolean
          slug?: string
          tipo_conta?: string | null
          user_id?: string
        }
        Relationships: []
      }
      os_tecnicos: {
        Row: {
          comissao_calculada_snapshot: number | null
          comissao_tipo_snapshot: string | null
          comissao_valor_snapshot: number | null
          created_at: string
          descricao_servico: string | null
          funcionario_id: string
          id: string
          os_id: string
          preco_servico_snapshot: number | null
          servico_id: string | null
          servico_linha_id: string | null
          servico_nome_snapshot: string | null
        }
        Insert: {
          comissao_calculada_snapshot?: number | null
          comissao_tipo_snapshot?: string | null
          comissao_valor_snapshot?: number | null
          created_at?: string
          descricao_servico?: string | null
          funcionario_id: string
          id?: string
          os_id: string
          preco_servico_snapshot?: number | null
          servico_id?: string | null
          servico_linha_id?: string | null
          servico_nome_snapshot?: string | null
        }
        Update: {
          comissao_calculada_snapshot?: number | null
          comissao_tipo_snapshot?: string | null
          comissao_valor_snapshot?: number | null
          created_at?: string
          descricao_servico?: string | null
          funcionario_id?: string
          id?: string
          os_id?: string
          preco_servico_snapshot?: number | null
          servico_id?: string | null
          servico_linha_id?: string | null
          servico_nome_snapshot?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "os_tecnicos_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "loja_funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "os_tecnicos_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "os_tecnicos_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico_ativas"
            referencedColumns: ["id"]
          },
        ]
      }
      os_tecnicos_adicionais: {
        Row: {
          created_at: string
          funcionario_id: string
          id: string
          os_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          funcionario_id: string
          id?: string
          os_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          funcionario_id?: string
          id?: string
          os_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "os_tecnicos_adicionais_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "loja_funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "os_tecnicos_adicionais_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "os_tecnicos_adicionais_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico_ativas"
            referencedColumns: ["id"]
          },
        ]
      }
      os_tracking_links: {
        Row: {
          ativo: boolean | null
          created_at: string | null
          id: string
          os_id: string | null
          token: string
          user_id: string | null
          visualizacoes: number | null
        }
        Insert: {
          ativo?: boolean | null
          created_at?: string | null
          id?: string
          os_id?: string | null
          token?: string
          user_id?: string | null
          visualizacoes?: number | null
        }
        Update: {
          ativo?: boolean | null
          created_at?: string | null
          id?: string
          os_id?: string | null
          token?: string
          user_id?: string | null
          visualizacoes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "os_tracking_links_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "os_tracking_links_os_id_fkey"
            columns: ["os_id"]
            isOneToOne: false
            referencedRelation: "ordens_servico_ativas"
            referencedColumns: ["id"]
          },
        ]
      }
      os_tracking_uso: {
        Row: {
          ano: number
          id: string
          mes: number
          total_compartilhamentos: number | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          ano: number
          id?: string
          mes: number
          total_compartilhamentos?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          ano?: number
          id?: string
          mes?: number
          total_compartilhamentos?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      pagamentos_contas: {
        Row: {
          conta_id: string
          created_at: string
          data_pagamento: string
          empresa_id: string | null
          estornado: boolean
          estornado_em: string | null
          estornado_motivo: string | null
          forma_pagamento: string | null
          id: string
          observacao: string | null
          user_id: string
          valor: number
        }
        Insert: {
          conta_id: string
          created_at?: string
          data_pagamento?: string
          empresa_id?: string | null
          estornado?: boolean
          estornado_em?: string | null
          estornado_motivo?: string | null
          forma_pagamento?: string | null
          id?: string
          observacao?: string | null
          user_id: string
          valor: number
        }
        Update: {
          conta_id?: string
          created_at?: string
          data_pagamento?: string
          empresa_id?: string | null
          estornado?: boolean
          estornado_em?: string | null
          estornado_motivo?: string | null
          forma_pagamento?: string | null
          id?: string
          observacao?: string | null
          user_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "pagamentos_contas_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "contas"
            referencedColumns: ["id"]
          },
        ]
      }
      pagamentos_pix: {
        Row: {
          created_at: string
          desconto_indicacao_centavos: number | null
          desconto_indicacao_percent: number | null
          desconto_origem: string | null
          expired_at: string | null
          id: string
          pagarme_charge_id: string | null
          pagarme_order_id: string | null
          pagarme_transaction_id: string | null
          paid_at: string | null
          pix_expiration: string | null
          pix_qr_code: string | null
          pix_qr_code_url: string | null
          plano_tipo: string
          status: string
          updated_at: string
          user_id: string
          valor_centavos: number
          valor_original_centavos: number | null
        }
        Insert: {
          created_at?: string
          desconto_indicacao_centavos?: number | null
          desconto_indicacao_percent?: number | null
          desconto_origem?: string | null
          expired_at?: string | null
          id?: string
          pagarme_charge_id?: string | null
          pagarme_order_id?: string | null
          pagarme_transaction_id?: string | null
          paid_at?: string | null
          pix_expiration?: string | null
          pix_qr_code?: string | null
          pix_qr_code_url?: string | null
          plano_tipo: string
          status?: string
          updated_at?: string
          user_id: string
          valor_centavos: number
          valor_original_centavos?: number | null
        }
        Update: {
          created_at?: string
          desconto_indicacao_centavos?: number | null
          desconto_indicacao_percent?: number | null
          desconto_origem?: string | null
          expired_at?: string | null
          id?: string
          pagarme_charge_id?: string | null
          pagarme_order_id?: string | null
          pagarme_transaction_id?: string | null
          paid_at?: string | null
          pix_expiration?: string | null
          pix_qr_code?: string | null
          pix_qr_code_url?: string | null
          plano_tipo?: string
          status?: string
          updated_at?: string
          user_id?: string
          valor_centavos?: number
          valor_original_centavos?: number | null
        }
        Relationships: []
      }
      pecas: {
        Row: {
          categoria_id: string | null
          cest: string | null
          codigo_barras: string | null
          created_at: string | null
          custo: number | null
          deleted_at: string | null
          empresa_id: string | null
          estoque_minimo: number | null
          exibir_no_catalogo: boolean | null
          fornecedor_id: string | null
          fotos: Json | null
          id: string
          ncm: string | null
          nome: string
          peca_pai_id: string | null
          perfil_tributario_id: string | null
          preco: number | null
          preco_atacado: number | null
          qualidade: string | null
          quantidade: number | null
          unidade: string | null
          user_id: string
          variacao_label: string | null
        }
        Insert: {
          categoria_id?: string | null
          cest?: string | null
          codigo_barras?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          empresa_id?: string | null
          estoque_minimo?: number | null
          exibir_no_catalogo?: boolean | null
          fornecedor_id?: string | null
          fotos?: Json | null
          id?: string
          ncm?: string | null
          nome: string
          peca_pai_id?: string | null
          perfil_tributario_id?: string | null
          preco?: number | null
          preco_atacado?: number | null
          qualidade?: string | null
          quantidade?: number | null
          unidade?: string | null
          user_id: string
          variacao_label?: string | null
        }
        Update: {
          categoria_id?: string | null
          cest?: string | null
          codigo_barras?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          empresa_id?: string | null
          estoque_minimo?: number | null
          exibir_no_catalogo?: boolean | null
          fornecedor_id?: string | null
          fotos?: Json | null
          id?: string
          ncm?: string | null
          nome?: string
          peca_pai_id?: string | null
          perfil_tributario_id?: string | null
          preco?: number | null
          preco_atacado?: number | null
          qualidade?: string | null
          quantidade?: number | null
          unidade?: string | null
          user_id?: string
          variacao_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pecas_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pecas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pecas_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pecas_peca_pai_id_fkey"
            columns: ["peca_pai_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pecas_peca_pai_id_fkey"
            columns: ["peca_pai_id"]
            isOneToOne: false
            referencedRelation: "pecas_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos: {
        Row: {
          cliente_nome: string
          cliente_telefone: string | null
          created_at: string | null
          descricao: string
          id: string
          observacoes: string | null
          pago: boolean
          previsao_chegada: string | null
          status: string
          updated_at: string | null
          user_id: string
          valor_total: number | null
        }
        Insert: {
          cliente_nome: string
          cliente_telefone?: string | null
          created_at?: string | null
          descricao: string
          id?: string
          observacoes?: string | null
          pago?: boolean
          previsao_chegada?: string | null
          status?: string
          updated_at?: string | null
          user_id: string
          valor_total?: number | null
        }
        Update: {
          cliente_nome?: string
          cliente_telefone?: string | null
          created_at?: string | null
          descricao?: string
          id?: string
          observacoes?: string | null
          pago?: boolean
          previsao_chegada?: string | null
          status?: string
          updated_at?: string | null
          user_id?: string
          valor_total?: number | null
        }
        Relationships: []
      }
      produtos: {
        Row: {
          categoria_id: string | null
          cest: string | null
          codigo_barras: string | null
          created_at: string | null
          custo: number | null
          deleted_at: string | null
          empresa_id: string | null
          estoque_minimo: number | null
          exibir_no_catalogo: boolean | null
          fornecedor_id: string | null
          fotos: Json | null
          id: string
          lucro: number | null
          ncm: string | null
          nome: string
          perfil_tributario_id: string | null
          preco: number | null
          preco_atacado: number | null
          qualidade: string | null
          produto_pai_id: string | null
          quantidade: number | null
          sku: string | null
          unidade: string | null
          user_id: string
          variacao_label: string | null
        }
        Insert: {
          categoria_id?: string | null
          cest?: string | null
          codigo_barras?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          empresa_id?: string | null
          estoque_minimo?: number | null
          exibir_no_catalogo?: boolean | null
          fornecedor_id?: string | null
          fotos?: Json | null
          id?: string
          lucro?: number | null
          ncm?: string | null
          nome: string
          perfil_tributario_id?: string | null
          preco?: number | null
          preco_atacado?: number | null
          qualidade?: string | null
          produto_pai_id?: string | null
          quantidade?: number | null
          sku?: string | null
          unidade?: string | null
          user_id: string
          variacao_label?: string | null
        }
        Update: {
          categoria_id?: string | null
          cest?: string | null
          codigo_barras?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          empresa_id?: string | null
          estoque_minimo?: number | null
          exibir_no_catalogo?: boolean | null
          fornecedor_id?: string | null
          fotos?: Json | null
          id?: string
          lucro?: number | null
          ncm?: string | null
          nome?: string
          perfil_tributario_id?: string | null
          preco?: number | null
          preco_atacado?: number | null
          qualidade?: string | null
          produto_pai_id?: string | null
          quantidade?: number | null
          sku?: string | null
          unidade?: string | null
          user_id?: string
          variacao_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "produtos_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_produto_pai_id_fkey"
            columns: ["produto_pai_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_produto_pai_id_fkey"
            columns: ["produto_pai_id"]
            isOneToOne: false
            referencedRelation: "produtos_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_produto_pai_id_fkey"
            columns: ["produto_pai_id"]
            isOneToOne: false
            referencedRelation: "produtos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          celular: string | null
          created_at: string | null
          crm_stage: string | null
          email: string
          fbc: string | null
          fbclid: string | null
          fbp: string | null
          first_os_created_at: string | null
          fuso_horario: string
          id: string
          idioma: string
          last_login_at: string | null
          login_count: number | null
          mercado: string
          moeda: string
          nome: string
          pais: string
          preferencias_os: Json | null
          purchase_event_id: string | null
          registration_tracked: boolean | null
          updated_at: string | null
          user_id: string
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
          whatsapp_enviado: boolean | null
          whatsapp_followup_stage: number | null
          whatsapp_last_sent_at: string | null
          whatsapp_numero_valido: boolean | null
          whatsapp_response: boolean | null
          whatsapp_status: string | null
          whatsapp_ultima_mensagem: string | null
        }
        Insert: {
          celular?: string | null
          created_at?: string | null
          crm_stage?: string | null
          email: string
          fbc?: string | null
          fbclid?: string | null
          fbp?: string | null
          first_os_created_at?: string | null
          fuso_horario?: string
          id?: string
          idioma?: string
          last_login_at?: string | null
          login_count?: number | null
          mercado?: string
          moeda?: string
          nome: string
          pais?: string
          preferencias_os?: Json | null
          purchase_event_id?: string | null
          registration_tracked?: boolean | null
          updated_at?: string | null
          user_id: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          whatsapp_enviado?: boolean | null
          whatsapp_followup_stage?: number | null
          whatsapp_last_sent_at?: string | null
          whatsapp_numero_valido?: boolean | null
          whatsapp_response?: boolean | null
          whatsapp_status?: string | null
          whatsapp_ultima_mensagem?: string | null
        }
        Update: {
          celular?: string | null
          created_at?: string | null
          crm_stage?: string | null
          email?: string
          fbc?: string | null
          fbclid?: string | null
          fbp?: string | null
          first_os_created_at?: string | null
          fuso_horario?: string
          id?: string
          idioma?: string
          last_login_at?: string | null
          login_count?: number | null
          mercado?: string
          moeda?: string
          nome?: string
          pais?: string
          preferencias_os?: Json | null
          purchase_event_id?: string | null
          registration_tracked?: boolean | null
          updated_at?: string | null
          user_id?: string
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          whatsapp_enviado?: boolean | null
          whatsapp_followup_stage?: number | null
          whatsapp_last_sent_at?: string | null
          whatsapp_numero_valido?: boolean | null
          whatsapp_response?: boolean | null
          whatsapp_status?: string | null
          whatsapp_ultima_mensagem?: string | null
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth_key: string
          created_at: string
          device: string | null
          endpoint: string
          id: string
          is_active: boolean
          is_pwa_installed: boolean | null
          p256dh_key: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth_key: string
          created_at?: string
          device?: string | null
          endpoint: string
          id?: string
          is_active?: boolean
          is_pwa_installed?: boolean | null
          p256dh_key: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth_key?: string
          created_at?: string
          device?: string | null
          endpoint?: string
          id?: string
          is_active?: boolean
          is_pwa_installed?: boolean | null
          p256dh_key?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      reactivation_messages: {
        Row: {
          campaign_step: number
          channel: string | null
          created_at: string | null
          id: string
          message_text: string | null
          provider_message_id: string | null
          sent_at: string | null
          status: string | null
          template_key: string | null
          user_id: string
        }
        Insert: {
          campaign_step: number
          channel?: string | null
          created_at?: string | null
          id?: string
          message_text?: string | null
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string | null
          template_key?: string | null
          user_id: string
        }
        Update: {
          campaign_step?: number
          channel?: string | null
          created_at?: string | null
          id?: string
          message_text?: string | null
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string | null
          template_key?: string | null
          user_id?: string
        }
        Relationships: []
      }
      remessa_itens: {
        Row: {
          cor: string | null
          created_at: string
          defeito_padrao: string | null
          id: string
          imei: string | null
          marca: string | null
          modelo: string
          numero_serie: string | null
          os_ids: string[] | null
          remessa_id: string
          status: string | null
          user_id: string
        }
        Insert: {
          cor?: string | null
          created_at?: string
          defeito_padrao?: string | null
          id?: string
          imei?: string | null
          marca?: string | null
          modelo: string
          numero_serie?: string | null
          os_ids?: string[] | null
          remessa_id: string
          status?: string | null
          user_id: string
        }
        Update: {
          cor?: string | null
          created_at?: string
          defeito_padrao?: string | null
          id?: string
          imei?: string | null
          marca?: string | null
          modelo?: string
          numero_serie?: string | null
          os_ids?: string[] | null
          remessa_id?: string
          status?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "remessa_itens_remessa_id_fkey"
            columns: ["remessa_id"]
            isOneToOne: false
            referencedRelation: "remessas_corporativas"
            referencedColumns: ["id"]
          },
        ]
      }
      remessas_corporativas: {
        Row: {
          cliente_id: string | null
          created_at: string
          descricao: string | null
          empresa_id: string | null
          id: string
          nome: string
          status: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          cliente_id?: string | null
          created_at?: string
          descricao?: string | null
          empresa_id?: string | null
          id?: string
          nome: string
          status?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cliente_id?: string | null
          created_at?: string
          descricao?: string | null
          empresa_id?: string | null
          id?: string
          nome?: string
          status?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "remessas_corporativas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessas_corporativas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
        ]
      }
      servicos: {
        Row: {
          aliquota_iss: number | null
          codigo: string | null
          codigo_lc116: string | null
          codigo_municipal: string | null
          created_at: string | null
          custo: number | null
          empresa_id: string | null
          id: string
          iss_retido: boolean | null
          lucro: number | null
          nome: string
          peca_estoque_id: string | null
          peca_id: string | null
          perfil_tributario_id: string | null
          preco: number | null
          produto_estoque_id: string | null
          quantidade: number
          tempo_medio_estimado_horas: number | null
          tipo_servico_id: string | null
          user_id: string
        }
        Insert: {
          aliquota_iss?: number | null
          codigo?: string | null
          codigo_lc116?: string | null
          codigo_municipal?: string | null
          created_at?: string | null
          custo?: number | null
          empresa_id?: string | null
          id?: string
          iss_retido?: boolean | null
          lucro?: number | null
          nome: string
          peca_estoque_id?: string | null
          peca_id?: string | null
          perfil_tributario_id?: string | null
          preco?: number | null
          produto_estoque_id?: string | null
          quantidade?: number
          tempo_medio_estimado_horas?: number | null
          tipo_servico_id?: string | null
          user_id: string
        }
        Update: {
          aliquota_iss?: number | null
          codigo?: string | null
          codigo_lc116?: string | null
          codigo_municipal?: string | null
          created_at?: string | null
          custo?: number | null
          empresa_id?: string | null
          id?: string
          iss_retido?: boolean | null
          lucro?: number | null
          nome?: string
          peca_estoque_id?: string | null
          peca_id?: string | null
          perfil_tributario_id?: string | null
          preco?: number | null
          produto_estoque_id?: string | null
          quantidade?: number
          tempo_medio_estimado_horas?: number | null
          tipo_servico_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "servicos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "servicos_peca_estoque_id_fkey"
            columns: ["peca_estoque_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "servicos_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "servicos_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "servicos_produto_estoque_id_fkey"
            columns: ["produto_estoque_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "servicos_tipo_servico_id_fkey"
            columns: ["tipo_servico_id"]
            isOneToOne: false
            referencedRelation: "tipos_servico"
            referencedColumns: ["id"]
          },
        ]
      }
      servicos_avulsos: {
        Row: {
          created_at: string
          custo: number
          empresa_id: string | null
          funcionario_id: string | null
          id: string
          lucro: number
          nome: string
          observacoes: string | null
          preco: number
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          custo?: number
          empresa_id?: string | null
          funcionario_id?: string | null
          id?: string
          lucro?: number
          nome: string
          observacoes?: string | null
          preco?: number
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          custo?: number
          empresa_id?: string | null
          funcionario_id?: string | null
          id?: string
          lucro?: number
          nome?: string
          observacoes?: string | null
          preco?: number
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "servicos_avulsos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "servicos_avulsos_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "loja_funcionarios"
            referencedColumns: ["id"]
          },
        ]
      }
      taxas_cartao: {
        Row: {
          ativo: boolean | null
          bandeira: string
          created_at: string | null
          empresa_id: string | null
          id: string
          taxa_credito: number | null
          taxa_debito: number | null
          taxas_parcelado: Json | null
          user_id: string
        }
        Insert: {
          ativo?: boolean | null
          bandeira: string
          created_at?: string | null
          empresa_id?: string | null
          id?: string
          taxa_credito?: number | null
          taxa_debito?: number | null
          taxas_parcelado?: Json | null
          user_id: string
        }
        Update: {
          ativo?: boolean | null
          bandeira?: string
          created_at?: string | null
          empresa_id?: string | null
          id?: string
          taxa_credito?: number | null
          taxa_debito?: number | null
          taxas_parcelado?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "taxas_cartao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      tiny_integrations: {
        Row: {
          access_token: string
          auto_refresh_interval: number | null
          connected_at: string | null
          expires_at: string
          id: string
          nome_assistencia: string | null
          refresh_token: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          access_token: string
          auto_refresh_interval?: number | null
          connected_at?: string | null
          expires_at: string
          id?: string
          nome_assistencia?: string | null
          refresh_token: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          access_token?: string
          auto_refresh_interval?: number | null
          connected_at?: string | null
          expires_at?: string
          id?: string
          nome_assistencia?: string | null
          refresh_token?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      tipos_garantia: {
        Row: {
          ativo: boolean
          created_at: string
          empresa_id: string | null
          id: string
          meses: number
          nome: string
          user_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          empresa_id?: string | null
          id?: string
          meses: number
          nome: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          empresa_id?: string | null
          id?: string
          meses?: number
          nome?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tipos_garantia_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      tipos_servico: {
        Row: {
          ativo: boolean
          created_at: string
          empresa_id: string | null
          id: string
          nome: string
          user_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          empresa_id?: string | null
          id?: string
          nome: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          empresa_id?: string | null
          id?: string
          nome?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tipos_servico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      trial_emails_sent: {
        Row: {
          created_at: string | null
          email_type: string
          id: string
          opened_at: string | null
          sent_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          email_type: string
          id?: string
          opened_at?: string | null
          sent_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          email_type?: string
          id?: string
          opened_at?: string | null
          sent_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      trocas_garantia: {
        Row: {
          cliente_nome: string | null
          created_at: string
          empresa_id: string | null
          id: string
          motivo_defeito: string | null
          observacao: string | null
          produto_defeituoso_nome: string
          produto_devolvido_id: string | null
          produto_novo_id: string
          produto_novo_nome: string
          tipo: string
          user_id: string
          venda_id: string | null
        }
        Insert: {
          cliente_nome?: string | null
          created_at?: string
          empresa_id?: string | null
          id?: string
          motivo_defeito?: string | null
          observacao?: string | null
          produto_defeituoso_nome: string
          produto_devolvido_id?: string | null
          produto_novo_id: string
          produto_novo_nome: string
          tipo?: string
          user_id: string
          venda_id?: string | null
        }
        Update: {
          cliente_nome?: string | null
          created_at?: string
          empresa_id?: string | null
          id?: string
          motivo_defeito?: string | null
          observacao?: string | null
          produto_defeituoso_nome?: string
          produto_devolvido_id?: string | null
          produto_novo_id?: string
          produto_novo_nome?: string
          tipo?: string
          user_id?: string
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trocas_garantia_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_produto_devolvido_id_fkey"
            columns: ["produto_devolvido_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_produto_devolvido_id_fkey"
            columns: ["produto_devolvido_id"]
            isOneToOne: false
            referencedRelation: "produtos_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_produto_devolvido_id_fkey"
            columns: ["produto_devolvido_id"]
            isOneToOne: false
            referencedRelation: "produtos_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_produto_novo_id_fkey"
            columns: ["produto_novo_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_produto_novo_id_fkey"
            columns: ["produto_novo_id"]
            isOneToOne: false
            referencedRelation: "produtos_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_produto_novo_id_fkey"
            columns: ["produto_novo_id"]
            isOneToOne: false
            referencedRelation: "produtos_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trocas_garantia_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas_ativas"
            referencedColumns: ["id"]
          },
        ]
      }
      tutoriais_videos: {
        Row: {
          ativo: boolean | null
          capa_url: string | null
          categoria: string
          created_at: string | null
          descricao: string | null
          id: string
          ordem: number | null
          tags: string[] | null
          titulo: string
          video_upload_url: string | null
          youtube_url: string
        }
        Insert: {
          ativo?: boolean | null
          capa_url?: string | null
          categoria: string
          created_at?: string | null
          descricao?: string | null
          id?: string
          ordem?: number | null
          tags?: string[] | null
          titulo: string
          video_upload_url?: string | null
          youtube_url: string
        }
        Update: {
          ativo?: boolean | null
          capa_url?: string | null
          categoria?: string
          created_at?: string | null
          descricao?: string | null
          id?: string
          ordem?: number | null
          tags?: string[] | null
          titulo?: string
          video_upload_url?: string | null
          youtube_url?: string
        }
        Relationships: []
      }
      user_events: {
        Row: {
          created_at: string | null
          event_data: Json | null
          event_type: string
          id: string
          user_id: string
          user_status: string | null
        }
        Insert: {
          created_at?: string | null
          event_data?: Json | null
          event_type: string
          id?: string
          user_id: string
          user_status?: string | null
        }
        Update: {
          created_at?: string | null
          event_data?: Json | null
          event_type?: string
          id?: string
          user_id?: string
          user_status?: string | null
        }
        Relationships: []
      }
      user_notification_preferences: {
        Row: {
          created_at: string | null
          empresa_id: string | null
          id: string
          preferences: Json
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          empresa_id?: string | null
          id?: string
          preferences?: Json
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          empresa_id?: string | null
          id?: string
          preferences?: Json
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_notification_preferences_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      user_onboarding: {
        Row: {
          aha_moment_reached: boolean | null
          aha_moment_reached_at: string | null
          cidade: string | null
          created_at: string | null
          estado: string | null
          id: string
          nome_assistencia: string | null
          objetivo_onboarding: string | null
          onboarding_completed: boolean | null
          onboarding_completed_at: string | null
          onboarding_dismissed: boolean | null
          onboarding_dismissed_at: string | null
          onboarding_obrigatorio_completed: boolean | null
          onboarding_obrigatorio_completed_at: string | null
          onboarding_skipped: boolean | null
          onboarding_skipped_at: string | null
          primeira_os_simulada: boolean | null
          primeira_os_simulada_at: string | null
          primeiro_cliente_id: string | null
          step_cliente_cadastrado: boolean | null
          step_cliente_cadastrado_at: string | null
          step_dispositivo_cadastrado: boolean | null
          step_dispositivo_cadastrado_at: string | null
          step_lucro_visualizado: boolean | null
          step_lucro_visualizado_at: string | null
          step_os_criada: boolean | null
          step_os_criada_at: string | null
          step_peca_cadastrada: boolean | null
          step_peca_cadastrada_at: string | null
          tipo_negocio: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          aha_moment_reached?: boolean | null
          aha_moment_reached_at?: string | null
          cidade?: string | null
          created_at?: string | null
          estado?: string | null
          id?: string
          nome_assistencia?: string | null
          objetivo_onboarding?: string | null
          onboarding_completed?: boolean | null
          onboarding_completed_at?: string | null
          onboarding_dismissed?: boolean | null
          onboarding_dismissed_at?: string | null
          onboarding_obrigatorio_completed?: boolean | null
          onboarding_obrigatorio_completed_at?: string | null
          onboarding_skipped?: boolean | null
          onboarding_skipped_at?: string | null
          primeira_os_simulada?: boolean | null
          primeira_os_simulada_at?: string | null
          primeiro_cliente_id?: string | null
          step_cliente_cadastrado?: boolean | null
          step_cliente_cadastrado_at?: string | null
          step_dispositivo_cadastrado?: boolean | null
          step_dispositivo_cadastrado_at?: string | null
          step_lucro_visualizado?: boolean | null
          step_lucro_visualizado_at?: string | null
          step_os_criada?: boolean | null
          step_os_criada_at?: string | null
          step_peca_cadastrada?: boolean | null
          step_peca_cadastrada_at?: string | null
          tipo_negocio?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          aha_moment_reached?: boolean | null
          aha_moment_reached_at?: string | null
          cidade?: string | null
          created_at?: string | null
          estado?: string | null
          id?: string
          nome_assistencia?: string | null
          objetivo_onboarding?: string | null
          onboarding_completed?: boolean | null
          onboarding_completed_at?: string | null
          onboarding_dismissed?: boolean | null
          onboarding_dismissed_at?: string | null
          onboarding_obrigatorio_completed?: boolean | null
          onboarding_obrigatorio_completed_at?: string | null
          onboarding_skipped?: boolean | null
          onboarding_skipped_at?: string | null
          primeira_os_simulada?: boolean | null
          primeira_os_simulada_at?: string | null
          primeiro_cliente_id?: string | null
          step_cliente_cadastrado?: boolean | null
          step_cliente_cadastrado_at?: string | null
          step_dispositivo_cadastrado?: boolean | null
          step_dispositivo_cadastrado_at?: string | null
          step_lucro_visualizado?: boolean | null
          step_lucro_visualizado_at?: string | null
          step_os_criada?: boolean | null
          step_os_criada_at?: string | null
          step_peca_cadastrada?: boolean | null
          step_peca_cadastrada_at?: string | null
          tipo_negocio?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_os_counters: {
        Row: {
          created_at: string
          ultimo_numero: number
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          ultimo_numero?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          ultimo_numero?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_venda_counters: {
        Row: {
          created_at: string
          ultimo_numero: number
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          ultimo_numero?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          ultimo_numero?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      vendas: {
        Row: {
          cancelada: boolean | null
          cliente_id: string | null
          cupom_codigo: string | null
          custo_unitario: number | null
          data: string | null
          data_cancelamento: string | null
          data_prevista_recebimento: string | null
          data_recebimento: string | null
          deleted_at: string | null
          dispositivo_id: string | null
          empresa_id: string | null
          estorno_estoque: boolean | null
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"]
          funcionario_id: string | null
          grupo_venda: string | null
          id: string
          imei_dispositivo: string | null
          motivo_cancelamento: string | null
          numero_venda: string | null
          observacoes: string | null
          parcela_numero: number | null
          peca_id: string | null
          produto_id: string | null
          quantidade: number | null
          recebido: boolean | null
          segunda_forma_pagamento: string | null
          tempo_garantia: number | null
          tipo: Database["public"]["Enums"]["tipo_produto"]
          total: number
          total_parcelas: number | null
          user_id: string | null
          valor_desconto_cupom: number | null
          valor_desconto_manual: number | null
          valor_segunda_forma: number | null
          valor_troca: number | null
        }
        Insert: {
          cancelada?: boolean | null
          cliente_id?: string | null
          cupom_codigo?: string | null
          custo_unitario?: number | null
          data?: string | null
          data_cancelamento?: string | null
          data_prevista_recebimento?: string | null
          data_recebimento?: string | null
          deleted_at?: string | null
          dispositivo_id?: string | null
          empresa_id?: string | null
          estorno_estoque?: boolean | null
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"]
          funcionario_id?: string | null
          grupo_venda?: string | null
          id?: string
          imei_dispositivo?: string | null
          motivo_cancelamento?: string | null
          numero_venda?: string | null
          observacoes?: string | null
          parcela_numero?: number | null
          peca_id?: string | null
          produto_id?: string | null
          quantidade?: number | null
          recebido?: boolean | null
          segunda_forma_pagamento?: string | null
          tempo_garantia?: number | null
          tipo: Database["public"]["Enums"]["tipo_produto"]
          total: number
          total_parcelas?: number | null
          user_id?: string | null
          valor_desconto_cupom?: number | null
          valor_desconto_manual?: number | null
          valor_segunda_forma?: number | null
          valor_troca?: number | null
        }
        Update: {
          cancelada?: boolean | null
          cliente_id?: string | null
          cupom_codigo?: string | null
          custo_unitario?: number | null
          data?: string | null
          data_cancelamento?: string | null
          data_prevista_recebimento?: string | null
          data_recebimento?: string | null
          deleted_at?: string | null
          dispositivo_id?: string | null
          empresa_id?: string | null
          estorno_estoque?: boolean | null
          forma_pagamento?: Database["public"]["Enums"]["forma_pagamento"]
          funcionario_id?: string | null
          grupo_venda?: string | null
          id?: string
          imei_dispositivo?: string | null
          motivo_cancelamento?: string | null
          numero_venda?: string | null
          observacoes?: string | null
          parcela_numero?: number | null
          peca_id?: string | null
          produto_id?: string | null
          quantidade?: number | null
          recebido?: boolean | null
          segunda_forma_pagamento?: string | null
          tempo_garantia?: number | null
          tipo?: Database["public"]["Enums"]["tipo_produto"]
          total?: number
          total_parcelas?: number | null
          user_id?: string | null
          valor_desconto_cupom?: number | null
          valor_desconto_manual?: number | null
          valor_segunda_forma?: number | null
          valor_troca?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "vendas_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
      vendas_alteracoes: {
        Row: {
          alterado_por: string
          alterado_por_nome: string | null
          caixas_ajustados: number
          campo: string
          created_at: string
          empresa_id: string | null
          grupo_venda: string | null
          id: string
          linhas_afetadas: number
          origem: string
          user_id: string
          valor_antes: string | null
          valor_depois: string | null
          venda_id: string
        }
        Insert: {
          alterado_por?: string
          alterado_por_nome?: string | null
          caixas_ajustados?: number
          campo?: string
          created_at?: string
          empresa_id?: string | null
          grupo_venda?: string | null
          id?: string
          linhas_afetadas?: number
          origem: string
          user_id: string
          valor_antes?: string | null
          valor_depois?: string | null
          venda_id: string
        }
        Update: {
          alterado_por?: string
          alterado_por_nome?: string | null
          caixas_ajustados?: number
          campo?: string
          created_at?: string
          empresa_id?: string | null
          grupo_venda?: string | null
          id?: string
          linhas_afetadas?: number
          origem?: string
          user_id?: string
          valor_antes?: string | null
          valor_depois?: string | null
          venda_id?: string
        }
        Relationships: []
      }
      vendas_avulsas: {
        Row: {
          created_at: string | null
          deleted_at: string | null
          descricao: string
          forma_pagamento: string
          funcionario_id: string | null
          id: string
          observacao: string | null
          updated_at: string | null
          user_id: string
          valor: number
        }
        Insert: {
          created_at?: string | null
          deleted_at?: string | null
          descricao: string
          forma_pagamento: string
          funcionario_id?: string | null
          id?: string
          observacao?: string | null
          updated_at?: string | null
          user_id: string
          valor: number
        }
        Update: {
          created_at?: string | null
          deleted_at?: string | null
          descricao?: string
          forma_pagamento?: string
          funcionario_id?: string | null
          id?: string
          observacao?: string | null
          updated_at?: string | null
          user_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "vendas_avulsas_funcionario_id_fkey"
            columns: ["funcionario_id"]
            isOneToOne: false
            referencedRelation: "loja_funcionarios"
            referencedColumns: ["id"]
          },
        ]
      }
      vendas_cupons: {
        Row: {
          codigo_cupom: string
          created_at: string | null
          cupom_id: string
          id: string
          valor_desconto: number
          venda_id: string
        }
        Insert: {
          codigo_cupom: string
          created_at?: string | null
          cupom_id: string
          id?: string
          valor_desconto: number
          venda_id: string
        }
        Update: {
          codigo_cupom?: string
          created_at?: string | null
          cupom_id?: string
          id?: string
          valor_desconto?: number
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendas_cupons_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_cupons_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas_ativas"
            referencedColumns: ["id"]
          },
        ]
      }
      vendas_trocas: {
        Row: {
          caixa_id: string | null
          cancelada: boolean
          compra_id: string | null
          criado_em: string
          criado_por: string | null
          dispositivo_entrada_id: string | null
          empresa_id: string | null
          forma_devolucao: string | null
          grupo_venda: string
          id: string
          user_id: string
          valor_devolvido: number
          valor_entrada: number
        }
        Insert: {
          caixa_id?: string | null
          cancelada?: boolean
          compra_id?: string | null
          criado_em?: string
          criado_por?: string | null
          dispositivo_entrada_id?: string | null
          empresa_id?: string | null
          forma_devolucao?: string | null
          grupo_venda: string
          id?: string
          user_id: string
          valor_devolvido?: number
          valor_entrada: number
        }
        Update: {
          caixa_id?: string | null
          cancelada?: boolean
          compra_id?: string | null
          criado_em?: string
          criado_por?: string | null
          dispositivo_entrada_id?: string | null
          empresa_id?: string | null
          forma_devolucao?: string | null
          grupo_venda?: string
          id?: string
          user_id?: string
          valor_devolvido?: number
          valor_entrada?: number
        }
        Relationships: [
          {
            foreignKeyName: "vendas_trocas_caixa_id_fkey"
            columns: ["caixa_id"]
            isOneToOne: false
            referencedRelation: "caixas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_trocas_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compras_dispositivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_trocas_dispositivo_entrada_id_fkey"
            columns: ["dispositivo_entrada_id"]
            isOneToOne: false
            referencedRelation: "dispositivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_trocas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      assinantes_ativos: {
        Row: {
          data_fim: string | null
          data_inicio: string | null
          payment_method: string | null
          payment_provider: string | null
          plano_tipo: Database["public"]["Enums"]["plano_tipo"] | null
          status: Database["public"]["Enums"]["status_assinatura"] | null
          user_id: string | null
        }
        Insert: {
          data_fim?: string | null
          data_inicio?: string | null
          payment_method?: string | null
          payment_provider?: string | null
          plano_tipo?: Database["public"]["Enums"]["plano_tipo"] | null
          status?: Database["public"]["Enums"]["status_assinatura"] | null
          user_id?: string | null
        }
        Update: {
          data_fim?: string | null
          data_inicio?: string | null
          payment_method?: string | null
          payment_provider?: string | null
          plano_tipo?: Database["public"]["Enums"]["plano_tipo"] | null
          status?: Database["public"]["Enums"]["status_assinatura"] | null
          user_id?: string | null
        }
        Relationships: []
      }
      avisos_sistema_publico: {
        Row: {
          ativo: boolean | null
          cor_botao: string | null
          cor_fundo: string | null
          cor_icone: string | null
          cor_texto: string | null
          created_at: string | null
          data_fim: string | null
          data_inicio: string | null
          icone: string | null
          id: string | null
          imagem_posicao: string | null
          imagem_url: string | null
          link_texto: string | null
          link_url: string | null
          mensagem: string | null
          prioridade: number | null
          publico_alvo: string[] | null
          tipo: string | null
          titulo: string | null
          updated_at: string | null
        }
        Insert: {
          ativo?: boolean | null
          cor_botao?: string | null
          cor_fundo?: string | null
          cor_icone?: string | null
          cor_texto?: string | null
          created_at?: string | null
          data_fim?: string | null
          data_inicio?: string | null
          icone?: string | null
          id?: string | null
          imagem_posicao?: string | null
          imagem_url?: string | null
          link_texto?: string | null
          link_url?: string | null
          mensagem?: string | null
          prioridade?: number | null
          publico_alvo?: string[] | null
          tipo?: string | null
          titulo?: string | null
          updated_at?: string | null
        }
        Update: {
          ativo?: boolean | null
          cor_botao?: string | null
          cor_fundo?: string | null
          cor_icone?: string | null
          cor_texto?: string | null
          created_at?: string | null
          data_fim?: string | null
          data_inicio?: string | null
          icone?: string | null
          id?: string | null
          imagem_posicao?: string | null
          imagem_url?: string | null
          link_texto?: string | null
          link_url?: string | null
          mensagem?: string | null
          prioridade?: number | null
          publico_alvo?: string[] | null
          tipo?: string | null
          titulo?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      clientes_ativos: {
        Row: {
          cnpj: string | null
          cpf: string | null
          created_at: string | null
          data_nascimento: string | null
          deleted_at: string | null
          endereco: string | null
          id: string | null
          nome: string | null
          telefone: string | null
          user_id: string | null
        }
        Insert: {
          cnpj?: string | null
          cpf?: string | null
          created_at?: string | null
          data_nascimento?: string | null
          deleted_at?: string | null
          endereco?: string | null
          id?: string | null
          nome?: string | null
          telefone?: string | null
          user_id?: string | null
        }
        Update: {
          cnpj?: string | null
          cpf?: string | null
          created_at?: string | null
          data_nascimento?: string | null
          deleted_at?: string | null
          endereco?: string | null
          id?: string | null
          nome?: string | null
          telefone?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      configuracoes_loja_publico: {
        Row: {
          catalogo_ativo: boolean | null
          catalogo_config: Json | null
          catalogo_slug: string | null
          cidade: string | null
          estado: string | null
          facebook: string | null
          id: string | null
          instagram: string | null
          logo_url: string | null
          nome_loja: string | null
          site: string | null
          whatsapp: string | null
        }
        Insert: {
          catalogo_ativo?: boolean | null
          catalogo_config?: Json | null
          catalogo_slug?: string | null
          cidade?: string | null
          estado?: string | null
          facebook?: string | null
          id?: string | null
          instagram?: string | null
          logo_url?: string | null
          nome_loja?: string | null
          site?: string | null
          whatsapp?: string | null
        }
        Update: {
          catalogo_ativo?: boolean | null
          catalogo_config?: Json | null
          catalogo_slug?: string | null
          cidade?: string | null
          estado?: string | null
          facebook?: string | null
          id?: string | null
          instagram?: string | null
          logo_url?: string | null
          nome_loja?: string | null
          site?: string | null
          whatsapp?: string | null
        }
        Relationships: []
      }
      dispositivos_catalogo: {
        Row: {
          capacidade_gb: number | null
          catalogo_slug: string | null
          condicao: string | null
          cor: string | null
          created_at: string | null
          foto_url: string | null
          fotos: Json | null
          garantia: boolean | null
          id: string | null
          marca: string | null
          modelo: string | null
          preco: number | null
          preco_promocional: number | null
          quantidade: number | null
          saude_bateria: number | null
          subtipo_computador: string | null
          tempo_garantia: number | null
          tipo: string | null
          vendido: boolean | null
        }
        Relationships: []
      }
      landing_page_publico: {
        Row: {
          catalogo_config: Json | null
          catalogo_slug: string | null
          cidade: string | null
          endereco: string | null
          estado: string | null
          landing_page_ativa: boolean | null
          landing_page_config: Json | null
          logo_url: string | null
          nome_loja: string | null
          whatsapp: string | null
        }
        Insert: {
          catalogo_config?: Json | null
          catalogo_slug?: string | null
          cidade?: string | null
          endereco?: string | null
          estado?: string | null
          landing_page_ativa?: boolean | null
          landing_page_config?: Json | null
          logo_url?: string | null
          nome_loja?: string | null
          whatsapp?: string | null
        }
        Update: {
          catalogo_config?: Json | null
          catalogo_slug?: string | null
          cidade?: string | null
          endereco?: string | null
          estado?: string | null
          landing_page_ativa?: boolean | null
          landing_page_config?: Json | null
          logo_url?: string | null
          nome_loja?: string | null
          whatsapp?: string | null
        }
        Relationships: []
      }
      novidades_publico: {
        Row: {
          conteudo: Json | null
          created_at: string | null
          data_fim: string | null
          data_inicio: string | null
          descricao: string | null
          id: string | null
          layout_config: Json | null
          prioridade: number | null
          publico_alvo: string[] | null
          thumbnail_url: string | null
          titulo: string | null
        }
        Insert: {
          conteudo?: Json | null
          created_at?: string | null
          data_fim?: string | null
          data_inicio?: string | null
          descricao?: string | null
          id?: string | null
          layout_config?: Json | null
          prioridade?: number | null
          publico_alvo?: string[] | null
          thumbnail_url?: string | null
          titulo?: string | null
        }
        Update: {
          conteudo?: Json | null
          created_at?: string | null
          data_fim?: string | null
          data_inicio?: string | null
          descricao?: string | null
          id?: string | null
          layout_config?: Json | null
          prioridade?: number | null
          publico_alvo?: string[] | null
          thumbnail_url?: string | null
          titulo?: string | null
        }
        Relationships: []
      }
      onboarding_config_public: {
        Row: {
          ativo: boolean | null
          config_passos: Json | null
          mostrar_para_usuarios_ativos: boolean | null
          publico_alvo: string[] | null
          textos_personalizados: Json | null
        }
        Relationships: []
      }
      ordens_servico_ativas: {
        Row: {
          avarias: Json | null
          cliente_id: string | null
          comissao_calculada_snapshot: number | null
          comissao_tipo_snapshot: string | null
          comissao_valor_snapshot: number | null
          created_at: string | null
          data_saida: string | null
          defeito_relatado: string | null
          deleted_at: string | null
          deleted_by: string | null
          dispositivo_cor: string | null
          dispositivo_imei: string | null
          dispositivo_marca: string | null
          dispositivo_modelo: string | null
          dispositivo_numero_serie: string | null
          dispositivo_tipo: string | null
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"] | null
          funcionario_id: string | null
          id: string | null
          is_teste: boolean | null
          numero_os: string | null
          senha_desbloqueio: string | null
          servico_data_pagamento: string | null
          servico_fornecedor_id: string | null
          servico_id: string | null
          servico_status_pagamento: string | null
          status: string | null
          tempo_garantia: number | null
          tipo_servico_id: string | null
          tipo_servico_nome_snapshot: string | null
          total: number | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          avarias?: Json | null
          cliente_id?: string | null
          comissao_calculada_snapshot?: number | null
          comissao_tipo_snapshot?: string | null
          comissao_valor_snapshot?: number | null
          created_at?: string | null
          data_saida?: string | null
          defeito_relatado?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          dispositivo_cor?: string | null
          dispositivo_imei?: string | null
          dispositivo_marca?: string | null
          dispositivo_modelo?: string | null
          dispositivo_numero_serie?: string | null
          dispositivo_tipo?: string | null
          forma_pagamento?:
            | Database["public"]["Enums"]["forma_pagamento"]
            | null
          funcionario_id?: string | null
          id?: string | null
          is_teste?: boolean | null
          numero_os?: string | null
          senha_desbloqueio?: string | null
          servico_data_pagamento?: string | null
          servico_fornecedor_id?: string | null
          servico_id?: string | null
          servico_status_pagamento?: string | null
          status?: string | null
          tempo_garantia?: number | null
          tipo_servico_id?: string | null
          tipo_servico_nome_snapshot?: string | null
          total?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          avarias?: Json | null
          cliente_id?: string | null
          comissao_calculada_snapshot?: number | null
          comissao_tipo_snapshot?: string | null
          comissao_valor_snapshot?: number | null
          created_at?: string | null
          data_saida?: string | null
          defeito_relatado?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          dispositivo_cor?: string | null
          dispositivo_imei?: string | null
          dispositivo_marca?: string | null
          dispositivo_modelo?: string | null
          dispositivo_numero_serie?: string | null
          dispositivo_tipo?: string | null
          forma_pagamento?:
            | Database["public"]["Enums"]["forma_pagamento"]
            | null
          funcionario_id?: string | null
          id?: string | null
          is_teste?: boolean | null
          numero_os?: string | null
          senha_desbloqueio?: string | null
          servico_data_pagamento?: string | null
          servico_fornecedor_id?: string | null
          servico_id?: string | null
          servico_status_pagamento?: string | null
          status?: string | null
          tempo_garantia?: number | null
          tipo_servico_id?: string | null
          tipo_servico_nome_snapshot?: string | null
          total?: number | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ordens_servico_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_servico_fornecedor_id_fkey"
            columns: ["servico_fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_servico_id_fkey"
            columns: ["servico_id"]
            isOneToOne: false
            referencedRelation: "servicos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordens_servico_tipo_servico_id_fkey"
            columns: ["tipo_servico_id"]
            isOneToOne: false
            referencedRelation: "tipos_servico"
            referencedColumns: ["id"]
          },
        ]
      }
      pecas_catalogo: {
        Row: {
          catalogo_slug: string | null
          categoria_cor: string | null
          categoria_id: string | null
          categoria_nome: string | null
          codigo_barras: string | null
          created_at: string | null
          fotos: Json | null
          id: string | null
          nome: string | null
          preco: number | null
          quantidade: number | null
          tipo_item: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pecas_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      produtos_ativos: {
        Row: {
          categoria_id: string | null
          codigo_barras: string | null
          created_at: string | null
          custo: number | null
          deleted_at: string | null
          fornecedor_id: string | null
          fotos: Json | null
          id: string | null
          lucro: number | null
          nome: string | null
          preco: number | null
          quantidade: number | null
          sku: string | null
          user_id: string | null
        }
        Insert: {
          categoria_id?: string | null
          codigo_barras?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          fornecedor_id?: string | null
          fotos?: Json | null
          id?: string | null
          lucro?: number | null
          nome?: string | null
          preco?: number | null
          quantidade?: number | null
          sku?: string | null
          user_id?: string | null
        }
        Update: {
          categoria_id?: string | null
          codigo_barras?: string | null
          created_at?: string | null
          custo?: number | null
          deleted_at?: string | null
          fornecedor_id?: string | null
          fotos?: Json | null
          id?: string | null
          lucro?: number | null
          nome?: string | null
          preco?: number | null
          quantidade?: number | null
          sku?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "produtos_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
        ]
      }
      produtos_catalogo: {
        Row: {
          catalogo_slug: string | null
          categoria_cor: string | null
          categoria_id: string | null
          categoria_nome: string | null
          codigo_barras: string | null
          created_at: string | null
          fotos: Json | null
          id: string | null
          nome: string | null
          preco: number | null
          quantidade: number | null
          sku: string | null
          tipo_item: string | null
        }
        Relationships: [
          {
            foreignKeyName: "produtos_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias_produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      vendas_ativas: {
        Row: {
          cancelada: boolean | null
          cliente_id: string | null
          cupom_codigo: string | null
          custo_unitario: number | null
          data: string | null
          data_cancelamento: string | null
          data_prevista_recebimento: string | null
          data_recebimento: string | null
          deleted_at: string | null
          dispositivo_id: string | null
          estorno_estoque: boolean | null
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"] | null
          funcionario_id: string | null
          grupo_venda: string | null
          id: string | null
          motivo_cancelamento: string | null
          observacoes: string | null
          parcela_numero: number | null
          peca_id: string | null
          produto_id: string | null
          quantidade: number | null
          recebido: boolean | null
          tipo: Database["public"]["Enums"]["tipo_produto"] | null
          total: number | null
          total_parcelas: number | null
          user_id: string | null
          valor_desconto_cupom: number | null
          valor_desconto_manual: number | null
        }
        Insert: {
          cancelada?: boolean | null
          cliente_id?: string | null
          cupom_codigo?: string | null
          custo_unitario?: number | null
          data?: string | null
          data_cancelamento?: string | null
          data_prevista_recebimento?: string | null
          data_recebimento?: string | null
          deleted_at?: string | null
          dispositivo_id?: string | null
          estorno_estoque?: boolean | null
          forma_pagamento?:
            | Database["public"]["Enums"]["forma_pagamento"]
            | null
          funcionario_id?: string | null
          grupo_venda?: string | null
          id?: string | null
          motivo_cancelamento?: string | null
          observacoes?: string | null
          parcela_numero?: number | null
          peca_id?: string | null
          produto_id?: string | null
          quantidade?: number | null
          recebido?: boolean | null
          tipo?: Database["public"]["Enums"]["tipo_produto"] | null
          total?: number | null
          total_parcelas?: number | null
          user_id?: string | null
          valor_desconto_cupom?: number | null
          valor_desconto_manual?: number | null
        }
        Update: {
          cancelada?: boolean | null
          cliente_id?: string | null
          cupom_codigo?: string | null
          custo_unitario?: number | null
          data?: string | null
          data_cancelamento?: string | null
          data_prevista_recebimento?: string | null
          data_recebimento?: string | null
          deleted_at?: string | null
          dispositivo_id?: string | null
          estorno_estoque?: boolean | null
          forma_pagamento?:
            | Database["public"]["Enums"]["forma_pagamento"]
            | null
          funcionario_id?: string | null
          grupo_venda?: string | null
          id?: string | null
          motivo_cancelamento?: string | null
          observacoes?: string | null
          parcela_numero?: number | null
          peca_id?: string | null
          produto_id?: string | null
          quantidade?: number | null
          recebido?: boolean | null
          tipo?: Database["public"]["Enums"]["tipo_produto"] | null
          total?: number | null
          total_parcelas?: number | null
          user_id?: string | null
          valor_desconto_cupom?: number | null
          valor_desconto_manual?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "vendas_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_cliente_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_dispositivo_id_fkey"
            columns: ["dispositivo_id"]
            isOneToOne: false
            referencedRelation: "dispositivos_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas_catalogo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos_ativos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos_catalogo"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _export_auth_users_temp: { Args: never; Returns: Json }
      aplicar_automacao_crm: { Args: { p_user_id: string }; Returns: undefined }
      aplicar_automacao_crm_todos: { Args: never; Returns: number }
      can_insert_client: { Args: { _user_id: string }; Returns: boolean }
      can_insert_device: { Args: { _user_id: string }; Returns: boolean }
      can_insert_order: { Args: { _user_id: string }; Returns: boolean }
      count_user_clients: { Args: { _user_id: string }; Returns: number }
      count_user_devices: { Args: { _user_id: string }; Returns: number }
      count_user_orders: { Args: { _user_id: string }; Returns: number }
      criar_os_remessa_corporativa: {
        Args: { p_defeito: string; p_item_id: string }
        Returns: {
          id: string
          numero_os: string
        }[]
      }
      determinar_condicao_usuario: {
        Args: { p_user_id: string }
        Returns: string
      }
      fiscal_admin_buscar_loja: {
        Args: { p_texto: string }
        Returns: { nome_loja: string | null; user_id: string }[]
      }
      fiscal_admin_definir_global: { Args: { p_ligada: boolean }; Returns: boolean }
      fiscal_admin_definir_limite: {
        Args: { p_limite: number | null; p_user_id: string }
        Returns: number | null
      }
      fiscal_admin_definir_limite_padrao: { Args: { p_limite: number }; Returns: number }
      fiscal_admin_definir_producao_automatica: {
        Args: { p_confirmacao?: string | null; p_ligada: boolean }
        Returns: boolean
      }
      fiscal_admin_definir_producao_loja: {
        Args: { p_decisao: string; p_observacao?: string | null; p_user_id: string }
        Returns: string
      }
      fiscal_admin_definir_sem_limite: { Args: { p_user_id: string }; Returns: boolean }
      fiscal_admin_definir_sem_limite_padrao: { Args: never; Returns: boolean }
      fiscal_admin_definir_vagas: { Args: { p_externas: number; p_teto: number }; Returns: number }
      fiscal_admin_devolver_vaga: { Args: { p_confirmacao: string; p_vaga_id: string }; Returns: boolean }
      fiscal_admin_estado: {
        Args: never
        Returns: {
          alterado_em: string
          alterado_por_email: string | null
          ligada: boolean
          limite_padrao: number
        }[]
      }
      fiscal_admin_estado_v2: {
        Args: never
        Returns: {
          alterado_em: string
          alterado_por_email: string | null
          ligada: boolean
          limite_padrao: number
          sem_limite_padrao: boolean
        }[]
      }
      fiscal_admin_historico: {
        Args: never
        Returns: {
          feito_em: string
          feito_por_email: string | null
          id: number
          ligada: boolean
          limite: number | null
          loja_id: string | null
          nome_loja: string | null
          observacao: string | null
          tipo: string
        }[]
      }
      fiscal_admin_historico_v2: {
        Args: never
        Returns: {
          assunto: string
          detalhe: string | null
          feito_em: string
          feito_por_email: string | null
          id: number
          ligada: boolean
          limite: number | null
          loja_id: string | null
          nome_loja: string | null
          observacao: string | null
          tipo: string
        }[]
      }
      fiscal_admin_liberar_loja: {
        Args: { p_liberada: boolean; p_observacao?: string | null; p_user_id: string }
        Returns: boolean
      }
      fiscal_admin_lojas: {
        Args: never
        Returns: {
          alterado_em: string
          liberada: boolean
          limite_efetivo: number
          limite_notas_mes: number | null
          nome_loja: string | null
          observacao: string | null
          usadas_mes: number
          user_id: string
        }[]
      }
      fiscal_admin_lojas_v2: {
        Args: never
        Returns: {
          alterado_em: string
          liberada: boolean
          limite_efetivo: number | null
          limite_notas_mes: number | null
          nome_loja: string | null
          observacao: string | null
          sem_limite: boolean
          sem_limite_efetivo: boolean
          usadas_mes: number
          user_id: string
        }[]
      }
      fiscal_admin_producao_estado: {
        Args: never
        Returns: {
          automatica: boolean
          externas: number
          incertas: number
          livres: number
          lojas_pela_automatica: number
          teto: number
          usadas: number
        }[]
      }
      fiscal_admin_definir_produtos_producao: {
        Args: { p_decisao: string; p_user_id: string }
        Returns: string
      }
      fiscal_admin_produtos_producao: {
        Args: never
        Returns: {
          csc_enviado: boolean
          decisao: string
          empresa_ativa: boolean
          nfce_numerada: boolean
          nfe_numerada: boolean
          nome_loja: string | null
          titular: boolean
          user_id: string
        }[]
      }
      fiscal_admin_producao_lojas_v2: {
        Args: never
        Returns: {
          certificado_status: string | null
          certificado_validade: string | null
          cnpj_cadastro: string | null
          cnpj_congelado: string | null
          decisao: string
          desde: string | null
          em_andamento: boolean
          empresa_criada: boolean
          nome_loja: string | null
          situacao: string
          teste_autorizado: boolean
          user_id: string
          vaga_estado: string | null
          vaga_id: string | null
        }[]
      }
      fiscal_admin_uso_mes: {
        Args: { p_mes?: string | null }
        Returns: { limite: number; nome_loja: string | null; usadas: number; user_id: string }[]
      }
      fiscal_admin_uso_mes_v2: {
        Args: { p_mes?: string | null }
        Returns: { limite: number | null; nome_loja: string | null; sem_limite: boolean; usadas: number; user_id: string }[]
      }
      fiscal_meu_aceite_termos: {
        Args: never
        Returns: {
          aceito_em: string
          hash_sha256: string
          versao: string
        }[]
      }
      fiscal_prazo_cancelamento: {
        Args: { p_nota_id: string }
        Returns: { agora: string; autorizada_em: string | null; minutos: number | null; tipo: string }[]
      }
      fiscal_minha_producao_produtos: {
        Args: never
        Returns: {
          csc_enviado: boolean
          csc_salvo: boolean
          decisao: string
          nfce_proximo: number | null
          nfce_serie: string | null
          nfe_proximo: number | null
          nfe_serie: string | null
        }[]
      }
      fiscal_minha_producao: {
        Args: never
        Returns: {
          ativada_em: string | null
          certificado_status: string | null
          certificado_validade: string | null
          estado: string | null
          situacao: string
        }[]
      }
      fiscal_meu_uso: {
        Args: never
        Returns: {
          limite: number
          mes: string
          usadas: number
        }[]
      }
      fiscal_meu_uso_v2: {
        Args: never
        Returns: {
          limite: number | null
          mes: string
          sem_limite: boolean
          usadas: number
        }[]
      }
      fiscal_meu_acesso: { Args: never; Returns: boolean }
      fiscal_meu_painel: {
        Args: never
        Returns: {
          acesso: string
          ambiente: string | null
          bloqueado: boolean
          certificado_status: string | null
          certificado_validade: string | null
          conectada: boolean
          csc: boolean
          empresa_real: string | null
          pedido_decidido_em: string | null
          pedido_em: string | null
          pedido_motivo: string | null
          pedido_produtos: boolean | null
          pedido_servico: boolean | null
          pedido_status: string | null
          pedido_tipos: string[] | null
          plano: string | null
          plano_motivo: string | null
          por_plano: boolean
          producao_situacao: string
          tem_nota_real: boolean
          termos_hash: string | null
          termos_versao: string | null
          testes: string[] | null
        }[]
      }
      fiscal_admin_bloquear_loja: { Args: { p_bloqueada: boolean; p_user_id: string }; Returns: boolean }
      fiscal_admin_capacidade: {
        Args: never
        Returns: {
          externas_homologacao: number
          franquia: number
          notas_mes: number
          teto_homologacao: number
          usadas_homologacao: number
        }[]
      }
      fiscal_admin_decidir_pedido: {
        Args: { p_motivo?: string | null; p_pedido_id: string; p_produtos: boolean; p_servico: boolean }
        Returns: string
      }
      fiscal_admin_definir_acesso_por_plano: { Args: { p_ligada: boolean }; Returns: boolean }
      fiscal_admin_definir_capacidade: {
        Args: { p_externas_homologacao: number; p_franquia: number; p_teto_homologacao: number }
        Returns: number
      }
      fiscal_admin_definir_limite_plano: { Args: { p_limite: number | null; p_plano: string }; Returns: number | null }
      fiscal_admin_pedidos: {
        Args: never
        Returns: {
          aprovado_produtos: boolean | null
          aprovado_servico: boolean | null
          certificado_validade: string | null
          cnpj: string
          cnpj_mudou: boolean
          com_acesso: boolean
          decidido_em: string | null
          id: string
          motivo: string | null
          nome_loja: string | null
          plano: string | null
          produtos_liberados: boolean
          servico_liberado: boolean
          solicitado_em: string
          status: string
          testes: string[] | null
          tipos: string[]
          user_id: string
        }[]
      }
      fiscal_admin_planos: {
        Args: never
        Returns: {
          acesso_por_plano: boolean
          bloqueadas: string[] | null
          limite_profissional: number | null
          limite_ultra: number | null
          lojas_profissional: number
          lojas_ultra: number
        }[]
      }
      fn_aplicacoes_resumo: {
        Args: {
          p_data_fim?: string
          p_data_inicio?: string
          p_empresa_id: string
          p_is_filial: boolean
          p_user_id: string
        }
        Returns: {
          aplicado: number
          mes: string
          rendimento_aplicado: number
          rendimento_conta: number
          resgatado: number
          retirado: number
        }[]
      }
      fn_extrato_eventos_raw: {
        Args: {
          p_data_fim?: string
          p_data_inicio?: string
          p_empresa_id: string
          p_is_filial: boolean
          p_user_id: string
        }
        Returns: {
          conta_no_saldo: boolean
          data: string
          descricao: string
          origem: string
          referencia_id: string
          tipo: string
          valor: number
        }[]
      }
      fn_extrato_lista: {
        Args: {
          p_data_fim: string
          p_data_inicio: string
          p_empresa_id: string
          p_is_filial: boolean
          p_limit?: number
          p_offset?: number
          p_origens?: string[]
          p_user_id: string
        }
        Returns: {
          conta_no_saldo: boolean
          data: string
          descricao: string
          origem: string
          referencia_id: string
          tipo: string
          valor: number
        }[]
      }
      fn_extrato_resumo: {
        Args: {
          p_data_fim: string
          p_data_inicio: string
          p_empresa_id: string
          p_is_filial: boolean
          p_user_id: string
        }
        Returns: {
          entradas_periodo: number
          saidas_periodo: number
          saldo_atual: number
        }[]
      }
      generate_os_number:
        | { Args: never; Returns: string }
        | { Args: { p_user_id: string }; Returns: string }
      generate_os_number_safe: { Args: { p_user_id: string }; Returns: string }
      generate_venda_number_safe: {
        Args: { p_user_id: string }
        Returns: string
      }
      gerar_catalogo_slug: { Args: { nome: string }; Returns: string }
      get_cliente_tracking: {
        Args: { p_token: string }
        Returns: {
          cliente_nome: string
          cor_primaria: string
          cores_personalizadas: Json
          data_saida: string
          defeito_relatado: string
          dispositivos_adicionais: Json
          dispositivo_marca: string
          dispositivo_imei: string
          dispositivo_modelo: string
          fotos: Json
          logo_url: string
          loja_endereco: string
          loja_telefone: string
          nome_loja: string
          numero_os: string
          os_created_at: string
          os_id: string
          status: string
          status_nome: string
          total: number
        }[]
      }
      get_cliente_tracking_status: {
        Args: { p_token: string }
        Returns: {
          cliente_nome: string
          cor_primaria: string
          cores_personalizadas: Json
          data_saida: string
          defeito_relatado: string
          dispositivo_marca: string
          dispositivo_imei: string
          dispositivo_modelo: string
          logo_url: string
          loja_endereco: string
          loja_telefone: string
          nome_loja: string
          numero_os: string
          os_created_at: string
          os_id: string
          status: string
          status_nome: string
          total: number
        }[]
      }
      get_loja_owner_id: { Args: never; Returns: string }
      get_next_os_number:
        | { Args: never; Returns: number }
        | { Args: { p_user_id?: string }; Returns: number }
      get_os_tracking: {
        Args: { p_token: string }
        Returns: {
          cliente_nome: string
          cliente_telefone: string
          cor_primaria: string
          cores_personalizadas: Json
          data_saida: string
          defeito_relatado: string
          dispositivos_adicionais: Json
          dispositivo_marca: string
          dispositivo_modelo: string
          fotos: Json
          logo_url: string
          loja_endereco: string
          loja_telefone: string
          nome_loja: string
          numero_os: string
          os_created_at: string
          status: string
          status_nome: string
          total: number
        }[]
      }
      get_os_tracking_status: {
        Args: { p_token: string }
        Returns: {
          cliente_nome: string
          cliente_telefone: string
          cor_primaria: string
          cores_personalizadas: Json
          data_saida: string
          defeito_relatado: string
          dispositivo_marca: string
          dispositivo_modelo: string
          logo_url: string
          loja_endereco: string
          loja_telefone: string
          nome_loja: string
          numero_os: string
          os_created_at: string
          status: string
          status_nome: string
          total: number
        }[]
      }
      get_remessa_item: {
        Args: { p_item_id: string }
        Returns: {
          cor: string
          defeito_padrao: string
          id: string
          imei: string
          marca: string
          modelo: string
          numero_serie: string
          os_ids: string[]
          remessa_cliente_id: string
          remessa_cliente_nome: string
          remessa_id: string
          remessa_nome: string
          remessa_user_id: string
        }[]
      }
      get_user_by_id: {
        Args: { p_user_id: string }
        Returns: {
          celular: string
          crm_stage: string
          nome: string
          plano_tipo: string
          user_id: string
        }[]
      }
      get_user_client_limit: { Args: { _user_id: string }; Returns: number }
      get_user_device_limit: { Args: { _user_id: string }; Returns: number }
      get_user_order_limit: { Args: { _user_id: string }; Returns: number }
      get_users_by_crm_stage: {
        Args: { p_crm_stage: string }
        Returns: {
          celular: string
          created_at: string
          crm_stage: string
          nome: string
          plano_tipo: string
          user_id: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      importar_nfe_compra: { Args: { payload: Json }; Returns: Json }
      incrementar_uso_cupom: { Args: { cupom_id: string }; Returns: undefined }
      indicacao_meu_resumo: {
        Args: never
        Returns: {
          ativos: number
          codigo: string | null
          faixa_percentual: number
          indicados: Json
          total: number
        }[]
      }
      indicacao_vincular: { Args: { p_codigo: string }; Returns: string }
      is_colleague_of: {
        Args: { target_loja_user_id: string }
        Returns: boolean
      }
      is_funcionario_of: { Args: { owner_user_id: string }; Returns: boolean }
      mark_as_client: { Args: { p_user_id: string }; Returns: boolean }
      os_separar_peca_servico: {
        Args: { p_ordem_id: string; p_separacoes: Json }
        Returns: Json
      }
      registrar_entrada_estoque: {
        Args: {
          p_atualizar_custo_medio?: boolean
          p_custo_unitario?: number
          p_forma_pagamento?: string
          p_fornecedor_id?: string
          p_gerar_conta?: boolean
          p_item_id: string
          p_item_tipo: string
          p_observacao?: string
          p_pago?: boolean
          p_quantidade: number
        }
        Returns: {
          conta_id: string
          custo_final: number
          entrada_id: string
          quantidade_final: number
        }[]
      }
      registrar_pontos_fidelidade: {
        Args: {
          p_cliente_id: string
          p_referencia_id: string
          p_tipo: string
          p_user_id: string
          p_valor: number
        }
        Returns: undefined
      }
      set_os_sequence_start:
        | { Args: { novo_inicio: number }; Returns: undefined }
        | {
            Args: { novo_inicio: number; p_user_id: string }
            Returns: undefined
          }
      salvar_tecnicos_os: {
        Args: {
          p_adicionais: string[]
          p_ordem_id: string
          p_principal: string
        }
        Returns: Json
      }
      track_user_event: {
        Args: { _event_data?: Json; _event_type: string }
        Returns: string
      }
      update_crm_stage: {
        Args: { p_crm_stage: string; p_user_id: string }
        Returns: boolean
      }
      update_onboarding_step: {
        Args: { _step: string; _user_id: string }
        Returns: undefined
      }
      zerar_meus_dados_executar: {
        Args: { p_categorias: string[]; p_confirmacao: string; p_impressao: string }
        Returns: Json
      }
      zerar_meus_dados_previa: {
        Args: { p_categorias: string[] }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "tecnico" | "vendedor"
      forma_pagamento:
        | "dinheiro"
        | "pix"
        | "debito"
        | "credito"
        | "credito_parcelado"
        | "a_receber"
        | "a_prazo"
        | "outro"
      plano_tipo:
        | "demonstracao"
        | "trial"
        | "basico_mensal"
        | "intermediario_mensal"
        | "profissional_mensal"
        | "basico_anual"
        | "intermediario_anual"
        | "profissional_anual"
        | "admin"
        | "free"
        | "profissional_ultra_mensal"
        | "profissional_ultra_anual"
      status_assinatura:
        | "active"
        | "canceled"
        | "incomplete"
        | "incomplete_expired"
        | "past_due"
        | "trialing"
        | "unpaid"
      status_conta: "pendente" | "pago" | "recebido"
      status_conversa_suporte:
        | "aberta"
        | "em_atendimento"
        | "resolvida"
        | "fechada"
      status_cupom: "ativo" | "inativo" | "expirado"
      status_feedback: "pendente" | "em_analise" | "resolvido" | "arquivado"
      status_os:
        | "pendente"
        | "em_andamento"
        | "concluida"
        | "cancelada"
        | "aguardando_aprovacao"
        | "finalizado"
        | "entregue"
        | "aguardando_retirada"
        | "garantia"
        | "estornado"
      tipo_conta: "pagar" | "receber"
      tipo_desconto: "percentual" | "valor_fixo"
      tipo_feedback: "sugestao" | "reclamacao" | "melhoria"
      tipo_produto: "produto" | "dispositivo"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: ["admin", "tecnico", "vendedor"],
      forma_pagamento: [
        "dinheiro",
        "pix",
        "debito",
        "credito",
        "credito_parcelado",
        "a_receber",
        "a_prazo",
        "outro",
      ],
      plano_tipo: [
        "demonstracao",
        "trial",
        "basico_mensal",
        "intermediario_mensal",
        "profissional_mensal",
        "basico_anual",
        "intermediario_anual",
        "profissional_anual",
        "admin",
        "free",
        "profissional_ultra_mensal",
        "profissional_ultra_anual",
      ],
      status_assinatura: [
        "active",
        "canceled",
        "incomplete",
        "incomplete_expired",
        "past_due",
        "trialing",
        "unpaid",
      ],
      status_conta: ["pendente", "pago", "recebido"],
      status_conversa_suporte: [
        "aberta",
        "em_atendimento",
        "resolvida",
        "fechada",
      ],
      status_cupom: ["ativo", "inativo", "expirado"],
      status_feedback: ["pendente", "em_analise", "resolvido", "arquivado"],
      status_os: [
        "pendente",
        "em_andamento",
        "concluida",
        "cancelada",
        "aguardando_aprovacao",
        "finalizado",
        "entregue",
        "aguardando_retirada",
        "garantia",
        "estornado",
      ],
      tipo_conta: ["pagar", "receber"],
      tipo_desconto: ["percentual", "valor_fixo"],
      tipo_feedback: ["sugestao", "reclamacao", "melhoria"],
      tipo_produto: ["produto", "dispositivo"],
    },
  },
} as const
