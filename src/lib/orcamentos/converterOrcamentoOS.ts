/**
 * Regras puras da conversão de orçamento em OS (DialogConverterOrcamentoOS).
 * Sem banco e sem React: testável com `deno test`.
 */

/** Mesmo status inicial do fluxo normal (wizard e OS Simplificada). */
export const STATUS_INICIAL_OS_CONVERTIDA = "aguardando_aprovacao";

/** Rota da lista de OS (App.tsx). */
export const ROTA_LISTA_OS = "/os";

export interface ItemOrcamentoConversao {
  tipo: string;
  descricao: string;
}

export interface OrcamentoConversao {
  numero_orcamento: string;
  cliente_id?: string | null;
  cliente_nome?: string | null;
  itens: ItemOrcamentoConversao[];
  valor_total: number;
  tipo_dispositivo?: string | null;
  fabricante?: string | null;
  marca_dispositivo?: string | null;
  modelo_dispositivo?: string | null;
  cor_dispositivo?: string | null;
}

/**
 * Texto gravado em avarias.observacoes_internas da OS. Também é a marca usada
 * para saber se o orçamento já virou OS (proteção contra OS duplicada).
 */
export const marcadorConversao = (numeroOrcamento: string): string =>
  `Convertido do orçamento ${numeroOrcamento}`;

/** Defeito relatado: os serviços do orçamento; sem serviço, todos os itens. */
export function defeitoRelatadoDoOrcamento(itens: ItemOrcamentoConversao[]): string {
  const servicos = itens.filter((i) => i.tipo === "servico");
  const base = servicos.length > 0 ? servicos : itens;
  return base.map((i) => (i.descricao ?? "").trim()).filter(Boolean).join(", ");
}

/** Nome do cliente pronto para busca/cadastro (sem espaços sobrando). */
export const nomeClienteDoOrcamento = (o: Pick<OrcamentoConversao, "cliente_nome">): string =>
  (o.cliente_nome ?? "").replace(/\s+/g, " ").trim();

/** Escapa % _ e \ para o nome ser comparado literalmente no ilike. */
export const escaparIlike = (texto: string): string => texto.replace(/[\\%_]/g, (c) => `\\${c}`);

export type CodigoErroConversao = "SEM_CLIENTE";

export class ErroConversao extends Error {
  code: CodigoErroConversao;
  constructor(code: CodigoErroConversao) {
    super(code);
    this.code = code;
  }
}

/** Barra antes de qualquer gravação: sem cliente vinculado e sem nome não dá para abrir a OS. */
export function validarOrcamentoParaConversao(o: OrcamentoConversao): ErroConversao | null {
  if (!o.cliente_id && !nomeClienteDoOrcamento(o)) return new ErroConversao("SEM_CLIENTE");
  return null;
}

export interface EntradaPayloadOS {
  orcamento: OrcamentoConversao;
  numeroOS: string;
  userId: string;
  clienteId: string;
  empresaId: string | null;
}

export function montarPayloadOSDoOrcamento(e: EntradaPayloadOS) {
  const o = e.orcamento;
  const total = Number(o.valor_total) || 0;
  return {
    numero_os: e.numeroOS,
    user_id: e.userId,
    cliente_id: e.clienteId,
    dispositivo_tipo: o.tipo_dispositivo || "celular",
    dispositivo_marca: o.marca_dispositivo || o.fabricante || "",
    dispositivo_modelo: o.modelo_dispositivo || "",
    dispositivo_cor: o.cor_dispositivo || "",
    defeito_relatado: defeitoRelatadoDoOrcamento(o.itens ?? []),
    total: total > 0 ? total : null,
    status: STATUS_INICIAL_OS_CONVERTIDA,
    empresa_id: e.empresaId,
    avarias: { observacoes_internas: marcadorConversao(o.numero_orcamento) },
  };
}

/** Campos de diagnóstico de um erro (Supabase/PostgREST ou JS), sem dados de cliente. */
export interface ErroDiagnostico {
  code?: string;
  details?: string;
  hint?: string;
  message?: string;
}

const lerErro = (err: unknown): ErroDiagnostico => {
  if (!err || typeof err !== "object") return { message: typeof err === "string" ? err : undefined };
  const e = err as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  return { code: str(e.code), details: str(e.details), hint: str(e.hint), message: str(e.message) };
};

/** O que vai para o console: só código/detalhe/dica e a etapa (nunca o orçamento ou o cliente). */
export function diagnosticoErro(etapa: string, err: unknown): ErroDiagnostico & { etapa: string } {
  const { code, details, hint } = lerErro(err);
  // "Failing row contains (...)" traz a linha inteira (nome/telefone do cliente).
  const detalheSeguro = details && /failing row/i.test(details) ? "[linha omitida]" : details;
  return { etapa, code, details: detalheSeguro, hint };
}

export interface MensagemErro {
  titulo: string;
  descricao: string;
}

/** Toast em português para cada causa conhecida; nunca o texto técnico cru. */
export function mensagemErroConversao(err: unknown): MensagemErro {
  const { code, message } = lerErro(err);
  const msg = (message ?? "").toLowerCase();

  if (code === "SEM_CLIENTE") {
    return {
      titulo: "Orçamento sem cliente",
      descricao: "Edite o orçamento e informe o nome do cliente antes de converter em OS.",
    };
  }
  if (code === "42501" || msg.includes("row-level security") || msg.includes("permission denied")) {
    return {
      titulo: "Sem permissão",
      descricao: "Seu usuário não tem permissão para abrir OS nesta loja. Fale com o dono da conta.",
    };
  }
  if (code === "PGRST301" || code === "401" || msg.includes("jwt") || msg.includes("não autenticado")) {
    return {
      titulo: "Sessão expirada",
      descricao: "Entre novamente na sua conta e tente converter de novo.",
    };
  }
  if (msg.includes("failed to fetch") || msg.includes("network") || msg.includes("load failed")) {
    return {
      titulo: "Sem conexão",
      descricao: "Não foi possível falar com o servidor. Verifique a internet e tente de novo.",
    };
  }
  if (code === "23505") {
    return {
      titulo: "Número de OS em uso",
      descricao: "Não foi possível reservar um número para a OS. Tente converter de novo.",
    };
  }
  return {
    titulo: "Erro ao converter",
    descricao: "Não foi possível criar a OS. Tente de novo; se continuar, fale com o suporte.",
  };
}
