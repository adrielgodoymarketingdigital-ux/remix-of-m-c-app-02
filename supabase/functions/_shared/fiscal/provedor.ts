// Contrato do emissor fiscal, para as Edge Functions não dependerem da Spedy.
// Trocar de provedor = escrever outro adaptador que implemente ProvedorFiscal.
// Hoje só existe spedy.ts (homologação/sandbox).

export type RegimeTributario = "mei" | "simples_nacional" | "lucro_presumido" | "lucro_real";

/** Dados da loja para cadastrar a empresa no emissor (montados de fiscal_config + configuracoes_loja). */
export interface DadosEmpresa {
  nomeFantasia: string;
  razaoSocial: string;
  /** Só dígitos (14). */
  cnpj: string;
  regime: RegimeTributario;
  inscricaoEstadual?: string | null;
  inscricaoMunicipal?: string | null;
  email?: string | null;
  /** CNAE principal, só dígitos (7). */
  cnae?: string | null;
  endereco: {
    /** Código IBGE do município (7 dígitos). */
    codigoIbge: string;
    /** UF em 2 letras. */
    uf?: string | null;
    logradouro?: string | null;
    numero?: string | null;
    complemento?: string | null;
    bairro?: string | null;
    /** Só dígitos. */
    cep?: string | null;
  };
}

/** apiKey é segredo: cifrar e gravar imediatamente; nunca logar nem devolver ao navegador. */
export interface EmpresaCriada {
  id: string;
  apiKey: string;
}

export interface ArquivoCertificado {
  nome: string;
  bytes: Uint8Array;
}

export interface CertificadoInfo {
  /** Data de vencimento (YYYY-MM-DD, calendário de Brasília), ou null se o emissor não informou. */
  validade: string | null;
  ativo: boolean;
  /** CNPJ/CPF do titular, só dígitos. */
  documentoTitular: string | null;
}

export interface EstadoEmpresa {
  /** Certificado próprio em uso, ou null se nenhum foi enviado. */
  certificado: CertificadoInfo | null;
}

/** Empresa titular da conta no emissor, como o PRÓPRIO emissor responde. */
export interface EmpresaTitular {
  id: string;
  /** Só dígitos (14). Segredo de negócio: não logar. */
  cnpj: string;
}

export interface ProvedorFiscal {
  /**
   * Usa a chave da conta titular. Lê a empresa titular pelo id dela (o emissor
   * não tem campo que marque a titular nem consulta "da própria chave"; o id vem
   * do secret SPEDY_SANDBOX_TITULAR_ID). Só leitura, não cria nada.
   */
  lerEmpresaTitular(titularId: string): Promise<EmpresaTitular>;
  /** Usa a chave da conta titular. */
  criarEmpresa(dados: DadosEmpresa): Promise<EmpresaCriada>;
  /** Usa a chave da própria empresa. Arquivo e senha só em memória. */
  enviarCertificado(empresaId: string, chaveEmpresa: string, arquivo: ArquivoCertificado, senha: string): Promise<void>;
  /** Usa a chave da própria empresa. Lê o estado do certificado. */
  lerEmpresa(empresaId: string, chaveEmpresa: string): Promise<EstadoEmpresa>;
}

export type MotivoErroProvedor =
  | "nao_configurado" // chave da titular ausente no servidor
  | "chave_invalida" // 401/403
  | "validacao" // 400/404/422 sem motivo reconhecido
  | "limite" // 429
  | "indisponivel" // 5xx
  | "tempo_esgotado"
  | "rede"
  | "resposta_invalida" // 2xx sem os campos esperados
  | "senha_certificado"
  | "certificado_vencido"
  | "certificado_outro_cnpj"
  | "certificado_invalido"
  | "certificado_ja_cadastrado";

/**
 * Erro do emissor já traduzido. `message` é em português e segura para mostrar
 * ao usuário: nunca contém chave, senha, certificado nem o corpo bruto da resposta.
 * `resultadoIncerto`: a chamada pode ter tido efeito no emissor (tempo esgotado,
 * falha de rede, 5xx, 2xx ilegível). Em criarEmpresa isso significa que a empresa
 * PODE ter sido criada: não repetir sem conferir.
 */
export class ErroProvedor extends Error {
  constructor(
    public readonly motivo: MotivoErroProvedor,
    mensagem: string,
    public readonly resultadoIncerto: boolean,
    public readonly status?: number,
  ) {
    super(mensagem);
    this.name = "ErroProvedor";
  }
}

export type StatusCertificado = "nao_enviado" | "valido" | "vencido" | "inativo";

/** Status gravado em fiscal_config.certificado_status. hoje = YYYY-MM-DD de Brasília. */
export function statusDoCertificado(cert: CertificadoInfo | null, hoje: string): StatusCertificado {
  if (!cert) return "nao_enviado";
  if (cert.validade && cert.validade < hoje) return "vencido";
  if (!cert.ativo) return "inativo";
  return "valido";
}
