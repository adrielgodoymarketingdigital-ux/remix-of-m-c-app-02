/**
 * Decide se a gravação da OS pode atualizar o cadastro de um cliente que JÁ
 * existe sem perguntar. Módulo puro (sem Supabase), testado com Deno em
 * scripts/testes-cliente-sobrescrito/.
 *
 * Origem: na edição de OS, mexer no Nome (ou o autopreenchimento do navegador
 * colar o endereço salvo de outra pessoa) atualizava o cadastro do cliente da
 * OS em silêncio, e todas as outras OS dele passavam a mostrar os dados novos.
 * Agora, se algum campo do cadastro mudou de verdade e o cliente tem outras OS,
 * a tela pergunta antes de gravar (DialogConfirmarAlteracaoCliente).
 */

/** Campos do cadastro cuja mudança, vinda da OS, pede confirmação. */
export const CAMPOS_CONFIRMACAO_CLIENTE = [
  "nome",
  "endereco",
  "numero",
  "bairro",
  "cidade",
  "estado",
  "cep",
  "cpf",
  "telefone",
] as const;

export type CampoConfirmacaoCliente = (typeof CAMPOS_CONFIRMACAO_CLIENTE)[number];

export const ROTULO_CAMPO_CLIENTE: Record<CampoConfirmacaoCliente, string> = {
  nome: "Nome",
  endereco: "Endereço (Rua)",
  numero: "Número",
  bairro: "Bairro",
  cidade: "Cidade",
  estado: "Estado",
  cep: "CEP",
  cpf: "CPF / CNPJ",
  telefone: "Telefone",
};

export type ClienteComparavel = Partial<Record<CampoConfirmacaoCliente, string | null>>;

export interface DiferencaCampoCliente {
  campo: CampoConfirmacaoCliente;
  rotulo: string;
  /** Como está no cadastro hoje ("" = vazio). */
  antes: string;
  /** Como vai ficar se o cadastro for atualizado ("" = vazio). */
  depois: string;
}

export interface DecisaoConfirmacaoCliente {
  precisa: boolean;
  /** Campos que mudaram de verdade (na ordem de CAMPOS_CONFIRMACAO_CLIENTE). */
  camposAlterados: CampoConfirmacaoCliente[];
  /** Antes → depois de cada campo alterado, para a lista do diálogo. */
  diferencas: DiferencaCampoCliente[];
}

const CAMPOS_SO_DIGITOS: ReadonlySet<CampoConfirmacaoCliente> = new Set(["cep", "cpf", "telefone"]);

/**
 * Forma comparável de um valor: máscara não conta em CEP/CPF/telefone, e caixa
 * e espaços extras não contam nos campos de texto.
 */
export function normalizarCampoCliente(campo: CampoConfirmacaoCliente, valor: string | null | undefined): string {
  const texto = (valor ?? "").toString();
  if (CAMPOS_SO_DIGITOS.has(campo)) return texto.replace(/\D/g, "");
  return texto.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

/**
 * Campos que mudaram de verdade entre o cadastro e o que a OS vai gravar.
 * Só olha os campos presentes no payload: a tela que não tem o campo (ausente)
 * não o altera. Campo apagado no formulário (vazio) com valor no cadastro conta
 * como mudança.
 */
export function diferencasCliente(atual: ClienteComparavel, payload: ClienteComparavel): DiferencaCampoCliente[] {
  const diferencas: DiferencaCampoCliente[] = [];
  for (const campo of CAMPOS_CONFIRMACAO_CLIENTE) {
    if (!(campo in payload) || payload[campo] === undefined) continue;
    if (normalizarCampoCliente(campo, atual[campo]) === normalizarCampoCliente(campo, payload[campo])) continue;
    diferencas.push({
      campo,
      rotulo: ROTULO_CAMPO_CLIENTE[campo],
      antes: (atual[campo] ?? "").toString().trim(),
      depois: (payload[campo] ?? "").toString().trim(),
    });
  }
  return diferencas;
}

/**
 * Precisa perguntar antes de atualizar o cadastro? Sim quando algum campo mudou
 * de verdade E o cliente tem outras OS (além da que está sendo salva).
 */
export function precisaConfirmarAlteracaoCliente(
  atual: ClienteComparavel,
  payload: ClienteComparavel,
  qtdOutrasOS: number,
): DecisaoConfirmacaoCliente {
  const diferencas = diferencasCliente(atual, payload);
  return {
    precisa: qtdOutrasOS > 0 && diferencas.length > 0,
    camposAlterados: diferencas.map((d) => d.campo),
    diferencas,
  };
}

/** O que o usuário escolheu no diálogo. */
export type DecisaoAlteracaoCliente = "atualizar" | "novo";

/** Dados para o diálogo de confirmação. */
export interface InfoConfirmacaoCliente {
  clienteId: string;
  nomeAtual: string;
  qtdOutrasOS: number;
  diferencas: DiferencaCampoCliente[];
}

/**
 * Lançado por criarOuAtualizarCliente quando é preciso perguntar: nada foi
 * gravado ainda (o cliente é a primeira escrita da OS).
 */
export class ConfirmacaoClienteNecessaria extends Error {
  readonly info: InfoConfirmacaoCliente;
  constructor(info: InfoConfirmacaoCliente) {
    super("CONFIRMACAO_CLIENTE_NECESSARIA");
    this.name = "ConfirmacaoClienteNecessaria";
    this.info = info;
  }
}

/** Texto principal do diálogo. */
export function textoConfirmacaoCliente(nomeAtual: string, qtdOutrasOS: number): string {
  const nome = nomeAtual.trim() || "sem nome";
  const outras = qtdOutrasOS === 1 ? "1 outra OS" : `${qtdOutrasOS} outras OS`;
  const todas = qtdOutrasOS === 1 ? "ela passará" : "todas passarão";
  return `Você alterou dados do cadastro do cliente ${nome}. Esse cliente tem ${outras}, e ${todas} a mostrar os dados novos.`;
}
