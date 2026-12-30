export type ComissaoTipo = "porcentagem" | "valor_fixo";

export type BaseComissao = "criacao" | "entrega";

/**
 * Sobre o que a comissão do funcionário incide:
 * - "faturamento": valor de venda (padrão, comportamento histórico).
 * - "lucro": valor de venda menos o custo (venda − custo).
 * Só afeta a Comissão por Tipo de Serviço (Técnico). Ver comissaoPorTipoServico.ts.
 */
export type ComissaoCalculo = "faturamento" | "lucro";

export type ComissaoEscopo = 
  | "vendas_produtos" 
  | "vendas_dispositivos" 
  | "vendas_todos" 
  | "servicos_os" 
  | "tudo";

export const CARGOS_PADRAO = ["Vendedor", "Técnico", "Estoque"];

export const ESCOPOS_POR_CARGO: Record<string, { value: ComissaoEscopo; label: string; descricao: string }[]> = {
  Vendedor: [
    { value: "vendas_produtos", label: "Produtos/Peças", descricao: "Comissão sobre vendas de produtos e peças" },
    { value: "vendas_dispositivos", label: "Dispositivos", descricao: "Comissão sobre vendas de dispositivos" },
    { value: "vendas_todos", label: "Todas as Vendas", descricao: "Comissão sobre todas as vendas (produtos + dispositivos)" },
  ],
  "Técnico": [
    { value: "servicos_os", label: "Serviços (OS)", descricao: "Comissão sobre o valor dos serviços realizados nas OS" },
  ],
  Estoque: [
    { value: "vendas_produtos", label: "Produtos/Peças", descricao: "Comissão sobre vendas de produtos e peças" },
  ],
  _default: [
    { value: "vendas_produtos", label: "Produtos/Peças", descricao: "Comissão sobre vendas de produtos e peças" },
    { value: "vendas_dispositivos", label: "Dispositivos", descricao: "Comissão sobre vendas de dispositivos" },
    { value: "vendas_todos", label: "Todas as Vendas", descricao: "Comissão sobre todas as vendas" },
    { value: "servicos_os", label: "Serviços (OS)", descricao: "Comissão sobre o valor dos serviços realizados" },
    { value: "tudo", label: "Tudo", descricao: "Comissão sobre vendas e serviços" },
  ],
};

export interface PermissoesModulos {
  dashboard: boolean;
  pdv: boolean;
  ordem_servico: boolean;
  produtos_pecas: boolean;
  servicos: boolean;
  dispositivos: boolean;
  catalogo: boolean;
  origem_dispositivos: boolean;
  fornecedores: boolean;
  clientes: boolean;
  fidelidade: boolean;
  orcamentos: boolean;
  contas: boolean;
  vendas: boolean;
  relatorios: boolean;
  financeiro: boolean;
  configuracoes: boolean;
  equipe: boolean;
  plano: boolean;
  suporte: boolean;
  novidades: boolean;
  tutoriais: boolean;
  precificador: boolean;
  pedidos: boolean;
  remessas_corporativas: boolean;
  /** Página Marketing (/marketing). Padrão: sem acesso até o dono liberar. */
  marketing: boolean;
  /** Relatório do dia (/relatorio-do-dia). Separado de "relatorios": não dá acesso aos outros. Padrão: desligado. */
  relatorio_do_dia: boolean;
}

export interface PermissoesRecursos {
  ver_custos: boolean;
  ver_lucros: boolean;
  criar_servico_os: boolean;
  editar_produtos: boolean;
  ver_tecnicos_os: boolean;
  ver_inventario: boolean;
  ver_todas_os: boolean;
  ver_contas_pagar_receber: boolean;
  ver_analise_lucros: boolean;
  ver_total_vendas: boolean;
  tecnico_obrigatorio_os: boolean;
  compartilhar_link_acompanhamento: boolean;
}

export interface PermissoesDados {
  produtos_pecas: boolean;
  ordens_servico: boolean;
  dispositivos: boolean;
  servicos: boolean;
  clientes: boolean;
}

export interface Permissoes {
  modulos: PermissoesModulos;
  recursos: PermissoesRecursos;
  dados?: PermissoesDados;
}

export interface ComissaoCargo {
  tipo: ComissaoTipo;
  valor: number;
  escopo: ComissaoEscopo;
}

export interface Funcionario {
  id: string;
  loja_user_id: string;
  funcionario_user_id: string | null;
  nome: string;
  email: string;
  ativo: boolean;
  permissoes: Permissoes;
  cargo: string | null;
  comissao_tipo: ComissaoTipo | null;
  comissao_valor: number;
  comissao_escopo: ComissaoEscopo | null;
  comissoes_por_cargo: Record<string, ComissaoCargo> | null;
  base_comissao?: BaseComissao;
  comissao_calculo?: ComissaoCalculo;
  convite_token: string | null;
  convite_expira_em: string | null;
  convite_aceito_em: string | null;
  /** Linha do próprio dono ("Incluir meu usuário como funcionário"): sem login, não conta no limite. */
  eh_dono?: boolean;
  created_at: string;
  updated_at: string;
}

export interface FuncionarioFormData {
  nome: string;
  email: string;
  permissoes: Permissoes;
  cargo?: string | null;
  comissao_tipo?: ComissaoTipo | null;
  comissao_valor?: number;
  comissao_escopo?: ComissaoEscopo | null;
  comissoes_por_cargo?: Record<string, ComissaoCargo> | null;
  base_comissao?: BaseComissao;
  comissao_calculo?: ComissaoCalculo;
}

export const PERMISSOES_DEFAULT: Permissoes = {
  modulos: {
    dashboard: true,
    pdv: false,
    ordem_servico: false,
    produtos_pecas: false,
    servicos: false,
    dispositivos: false,
    catalogo: false,
    origem_dispositivos: false,
    fornecedores: false,
    clientes: false,
    fidelidade: false,
    orcamentos: false,
    contas: false,
    vendas: false,
    relatorios: false,
    financeiro: false,
    configuracoes: false,
    equipe: false,
    plano: false,
    suporte: true,
    novidades: true,
    tutoriais: true,
    precificador: true,
    pedidos: false,
    remessas_corporativas: false,
    marketing: false,
    relatorio_do_dia: false,
  },
  recursos: {
    ver_custos: false,
    ver_lucros: false,
    criar_servico_os: false,
    editar_produtos: false,
    ver_tecnicos_os: false,
    ver_inventario: false,
    ver_todas_os: false,
    ver_contas_pagar_receber: false,
    ver_analise_lucros: false,
    ver_total_vendas: false,
    tecnico_obrigatorio_os: false,
    compartilhar_link_acompanhamento: false,
  },
  dados: {
    produtos_pecas: false,
    ordens_servico: false,
    dispositivos: false,
    servicos: false,
    clientes: false,
  },
};

export const MODULOS_LABELS: Record<keyof PermissoesModulos, string> = {
  dashboard: "Dashboard",
  pdv: "PDV",
  ordem_servico: "Ordem de Serviço",
  produtos_pecas: "Produtos e Peças",
  servicos: "Serviços",
  dispositivos: "Dispositivos",
  catalogo: "Catálogo",
  origem_dispositivos: "Origem de Dispositivos",
  fornecedores: "Fornecedores",
  clientes: "Clientes",
  fidelidade: "Fidelidade",
  orcamentos: "Orçamentos",
  contas: "Contas",
  vendas: "Vendas",
  relatorios: "Relatórios",
  financeiro: "Financeiro",
  configuracoes: "Configurações",
  equipe: "Equipe",
  plano: "Plano",
  suporte: "Suporte",
  novidades: "Novidades",
  tutoriais: "Tutoriais",
  precificador: "Precificador",
  pedidos: "Pedidos/Encomendas",
  remessas_corporativas: "Remessas Corporativas",
  marketing: "Marketing",
  relatorio_do_dia: "Relatório do dia",
};

export const RECURSOS_LABELS: Record<keyof PermissoesRecursos, string> = {
  ver_custos: "Ver custos dos produtos",
  ver_lucros: "Ver lucros das vendas",
  criar_servico_os: "Criar serviço novo na OS",
  editar_produtos: "Editar quantidade e preço de produtos/peças",
  ver_tecnicos_os: "Ver lista de técnicos na Ordem de Serviço",
  ver_inventario: "Ver cards de inventário (estoque valorizado)",
  ver_todas_os: "Ver todas as ordens de serviço (desativado = apenas as próprias)",
  ver_contas_pagar_receber: "Ver seção de Contas a Pagar e Receber (dentro do Financeiro)",
  ver_analise_lucros: "Ver seção de Análise de Lucros e Custos (dentro do Financeiro)",
  ver_total_vendas: "Ver card de total vendido no período (Vendas)",
  tecnico_obrigatorio_os: "Técnico/Funcionário obrigatório na OS (não permite salvar sem preencher)",
  compartilhar_link_acompanhamento: "Compartilhar link de acompanhamento da OS com o cliente",
};

export const DADOS_LABELS: Record<keyof PermissoesDados, string> = {
  produtos_pecas: "Acessar produtos e peças cadastrados",
  ordens_servico: "Acessar ordens de serviço cadastradas",
  dispositivos: "Acessar dispositivos cadastrados",
  servicos: "Acessar serviços cadastrados",
  clientes: "Acessar clientes cadastrados",
};

export const ROTA_PARA_MODULO: Record<string, keyof PermissoesModulos> = {
  "/dashboard": "dashboard",
  "/pdv": "pdv",
  "/os": "ordem_servico",
  "/produtos": "produtos_pecas",
  "/servicos": "servicos",
  "/dispositivos": "dispositivos",
  "/catalogo": "catalogo",
  "/origem-dispositivos": "origem_dispositivos",
  "/fornecedores": "fornecedores",
  "/clientes": "clientes",
  "/fidelidade": "fidelidade",
  "/orcamentos": "orcamentos",
  "/contas": "contas",
  "/vendas": "vendas",
  "/relatorios": "relatorios",
  "/financeiro": "financeiro",
  "/configuracoes": "configuracoes",
  "/equipe": "equipe",
  "/plano": "plano",
  "/indique-e-ganhe": "plano",
  "/suporte": "suporte",
  "/novidades": "novidades",
  "/tutoriais": "tutoriais",
  "/precificador": "precificador",
  "/pedidos": "pedidos",
  "/remessas": "remessas_corporativas",
  "/marketing": "marketing",
  "/relatorio-do-dia": "relatorio_do_dia",
};
