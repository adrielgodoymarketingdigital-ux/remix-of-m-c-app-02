// Partes comuns de fiscal-nfse-emitir, fiscal-nfse-consultar e fiscal-nfse-info
// (fase 4). Estende DependenciasFiscais (acesso.ts) sem alterá-la.
import { type DependenciasFiscais, json, type Linha, MSG as MSG_ACESSO, RespostaPronta } from "./acesso.ts";
import type { ProvedorNfse } from "./nfse.ts";

export interface Armazenamento {
  /** Grava no bucket privado notas-fiscais (service role). Sobrescreve se já existir. */
  gravar(caminho: string, bytes: Uint8Array, tipo: "application/xml" | "application/pdf"): Promise<void>;
}

export type DependenciasNfse = DependenciasFiscais & {
  nfse: ProvedorNfse;
  armazenamento: Armazenamento;
  /** ISO do instante atual (injetável nos testes). */
  agora?: () => string;
  /** Descrição padrão da NFS-e (só os testes trocam; o normal é DESCRICAO_PADRAO_SERVICO). */
  descricaoPadrao?: string;
};

export const MSG_NFSE_FLUXO = {
  corpo: "Envie o identificador da ordem de serviço.",
  corpoNota: "Envie o identificador da nota.",
  faltaDados: "Faltam dados na tela Fiscal para emitir a NFS-e.",
  osNaoEncontrada: "Ordem de serviço não encontrada.",
  notaNaoEncontrada: "Nota não encontrada.",
  filial: "Por enquanto a NFS-e é emitida só pela matriz.",
  semMaoDeObra: "Esta OS não tem mão de obra (serviço) com valor. A NFS-e é só do serviço; peças não entram.",
  pecaEmbutida:
    "Esta OS tem serviço com peça embutida no preço (regra antiga) e não dá para separar a mão de obra. Ajuste a OS antes de emitir.",
  desconto: "Esta OS tem desconto. Nesta fase de testes a NFS-e ainda não trata desconto.",
  descricaoVazia: "A descrição do serviço não pode ficar vazia.",
  issRetido: "Esta nota pode ter ISS retido. Confirme com seu contador antes de emitir.",
  ambienteEmpresa: "O ambiente desta empresa no emissor não está em homologação. Ajuste no painel do emissor.",
  portal: "Este município exige login da prefeitura. Ainda não suportado.",
  soNacional: "Nesta fase a NFS-e só é emitida pelo Emissor Nacional. Ajuste o método de emissão no painel do emissor.",
  ambienteInesperado:
    "Ambiente inesperado: o emissor devolveu a nota fora da homologação. Ela não vale como teste; confira o painel do emissor.",
  incerto: "O emissor não respondeu a tempo. A nota ficou em conferência: clique em Atualizar status em alguns minutos.",
  conferirAntes: "Não foi possível conferir a tentativa anterior no emissor. Tente de novo em instantes.",
  arquivosPendentes: "Nota autorizada, mas o XML/PDF ainda não foi guardado. Clique em Atualizar status.",
} as const;

/**
 * Chave para LER GET /companies/{id}/settings. A Spedy confirmou (2026-12-17) que
 * as rotas /v1/companies recusam a chave da empresa (403) e exigem a chave da
 * TITULAR (Owner), secret SPEDY_SANDBOX_API_KEY. Emissão e consulta da nota
 * continuam com chaveDaEmpresa. Sem o secret: 500 (falha fechada). Nunca logar.
 */
export function chaveTitularParaLeitura(deps: DependenciasFiscais): string {
  const chave = deps.chaveTitular().trim();
  if (!chave) throw new RespostaPronta(json({ error: MSG_ACESSO.titularNaoConfigurada }, 500));
  return chave;
}

/** Nosso regime -> taxRegime da Spedy (mesma tabela de spedy.ts, que não a exporta). */
export const REGIME_SPEDY: Record<string, string> = {
  mei: "simplesNacionalMEI",
  simples_nacional: "simplesNacional",
  lucro_presumido: "regimeNormal",
  lucro_real: "regimeNormal",
};

/** Colunas da nota que podem voltar ao navegador (nada de payload nem retorno). */
export const COLUNAS_PUBLICAS_NOTA =
  "id,origem_id,tipo,status,tentativa,numero,protocolo,motivo_erro,incerto,spedy_status,ambiente_emissor,xml_url,pdf_url,emitida_em,created_at";

export const notaPublica = (n: Linha) =>
  Object.fromEntries(COLUNAS_PUBLICAS_NOTA.split(",").map((c) => [c, n[c] ?? null]));

/**
 * Evento em notas_fiscais_eventos. payload SEM dados pessoais (nada de nome,
 * CPF/CNPJ, e-mail, chave). Só o motivo bruto do emissor (decisão da fase 4).
 * Falha ao registrar não derruba o fluxo (vai para o log sem detalhe sensível).
 */
export async function registrarEvento(
  deps: DependenciasNfse,
  notaId: string | null,
  tipo: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const r = await deps.db.from("notas_fiscais_eventos").insert({
    evento_id: `mecapp:${crypto.randomUUID()}`,
    nota_id: notaId,
    tipo,
    payload,
    assinatura_valida: false,
    processado: true,
  });
  if (r?.error) (deps.log ?? (() => {}))("evento não registrado", { tipo, message: r.error.message });
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lê o corpo { [campo]: uuid }. null se inválido. */
export async function uuidDoCorpo(req: Request, campo: string): Promise<string | null> {
  try {
    const corpo = await req.json();
    const v = corpo && typeof corpo === "object" ? (corpo as Record<string, unknown>)[campo] : null;
    return typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Id da matriz ativa do dono (empresas: proprietario_id = dono, tipo = 'matriz',
 * ativa = true). Mesma consulta de buscarMatrizIdCore (src/lib/multiempresas/
 * identidadeGravacao.core.ts), mais o filtro de ativa. Nunca lança: erro de
 * leitura, nenhuma ou mais de uma matriz = desconhecida = null (falha fechada
 * em quem usa).
 */
export async function matrizIdDoDono(deps: DependenciasFiscais, donoId: string): Promise<string | null> {
  try {
    const r = await deps.db.from("empresas").select("id")
      .eq("proprietario_id", donoId).eq("tipo", "matriz").eq("ativa", true).limit(2);
    if (r.error) return null;
    const linhas = (r.data as Linha[] | null) ?? [];
    if (linhas.length !== 1) return null;
    const id = linhas[0].id;
    return typeof id === "string" && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}
