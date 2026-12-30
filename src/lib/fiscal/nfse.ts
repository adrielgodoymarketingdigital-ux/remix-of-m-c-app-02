/**
 * NFS-e da OS (fase 4) no navegador: checklist da tela Fiscal e o que a tela da
 * OS mostra. A regra que vale é a do servidor (supabase/functions/_shared/fiscal/
 * nfseRegras.ts › pendenciasNfse); esta cópia só desenha a lista. Se mudar uma,
 * mude a outra.
 */
import { atividadeSimplesValida, regimeMeEpp } from "./reformaTributaria.ts";

export interface CamposChecklistNfse {
  spedy_company_id?: string | null;
  /** fiscal_config.ambiente ('homologacao' | 'producao'); só para coerência com o emissor. */
  ambiente?: string | null;
  certificado_status?: string | null;
  certificado_validade?: string | null;
  regime_tributario?: string | null;
  nfse_codigo_tributacao_nacional?: string | null;
  nfse_aliquota_simples?: number | string | null;
  nfse_revisado_contador?: boolean | null;
  nfse_atividade_simples?: string | null;
}

/**
 * Códigos da NFS-e (formato confirmado pela Spedy em 2026-12-17): tributação
 * nacional = 6 dígitos; serviço no município = 3 dígitos (opcional). A loja pode
 * digitar com pontos/espaços; o servidor (fiscal-config-salvar › validarCorpo)
 * grava só os dígitos. Mesma regra lá; se mudar uma, mude a outra.
 */
export const codigoSoDigitos = (v: string | null | undefined): string => String(v ?? "").replace(/[.\s\-/]/g, "");

export const MSG_CODIGO_TRIBUTACAO = "Código de tributação nacional: deve ter 6 dígitos, só números.";
export const MSG_CODIGO_MUNICIPAL = "Código do serviço no município: deve ter 3 dígitos, só números.";

export const codigoTributacaoValido = (v: string | null | undefined): boolean => /^\d{6}$/.test(codigoSoDigitos(v));

/** Erro de um campo de código (texto vazio não é erro aqui: obrigatoriedade fica no checklist). */
export function erroCodigoNfse(
  campo: "nfse_codigo_tributacao_nacional" | "nfse_codigo_servico_municipal",
  valor: string,
): string | null {
  if (!valor.trim()) return null;
  if (campo === "nfse_codigo_tributacao_nacional") return codigoTributacaoValido(valor) ? null : MSG_CODIGO_TRIBUTACAO;
  return /^\d{3}$/.test(codigoSoDigitos(valor)) ? null : MSG_CODIGO_MUNICIPAL;
}

/** Primeiro erro dos códigos do formulário, ou null. */
export function erroCodigosNfse(f: { nfse_codigo_tributacao_nacional: string; nfse_codigo_servico_municipal: string }): string | null {
  return erroCodigoNfse("nfse_codigo_tributacao_nacional", f.nfse_codigo_tributacao_nacional)
    ?? erroCodigoNfse("nfse_codigo_servico_municipal", f.nfse_codigo_servico_municipal);
}

export type ItemChecklistNfse = "conexao" | "certificado" | "codigos" | "aliquota" | "atividade" | "revisado";

/**
 * Itens do checklist com ok/pendente. "aliquota" e "atividade" só aparecem no
 * Simples Nacional (ME/EPP). A atividade é exigida pelo servidor a partir de
 * 25/12/2026 (reformaTributaria.ts); o item aparece antes para a loja se preparar.
 * hoje = YYYY-MM-DD.
 */
export function checklistNfse(c: CamposChecklistNfse | null, hoje: string): { item: ItemChecklistNfse; ok: boolean }[] {
  const validade = c?.certificado_validade ?? "";
  const itens: { item: ItemChecklistNfse; ok: boolean }[] = [
    { item: "conexao", ok: !!c?.spedy_company_id },
    { item: "certificado", ok: c?.certificado_status === "valido" && !(validade && validade < hoje) },
    { item: "codigos", ok: codigoTributacaoValido(c?.nfse_codigo_tributacao_nacional) },
  ];
  if (c?.regime_tributario === "simples_nacional") itens.push({ item: "aliquota", ok: Number(c?.nfse_aliquota_simples) > 0 });
  if (regimeMeEpp(c?.regime_tributario)) itens.push({ item: "atividade", ok: atividadeSimplesValida(c?.nfse_atividade_simples) });
  itens.push({ item: "revisado", ok: c?.nfse_revisado_contador === true });
  return itens;
}

/** Fiscal pronto para mostrar o botão na OS: conectado e em homologação. */
export function fiscalConectado(c: { spedy_company_id?: string | null; ambiente?: string | null } | null): boolean {
  return !!c?.spedy_company_id && c?.ambiente === "homologacao";
}

export type AmbienteNfse = "homologacao" | "producao";

/**
 * Ambiente da NFS-e na tela da OS: null = não mostra a caixa. Homologação como
 * antes (fiscalConectado); produção só com 'producao' explícito e conectado.
 * Quem pode emitir de verdade é o servidor (lista FISCAL_PRODUCAO_USER_IDS).
 */
export function ambienteNfseOS(c: { spedy_company_id?: string | null; ambiente?: string | null } | null): AmbienteNfse | null {
  if (fiscalConectado(c)) return "homologacao";
  if (!!c?.spedy_company_id && c?.ambiente === "producao") return "producao";
  return null;
}

/**
 * Ambiente gravado na config fiscal, para a tela Fiscal (só leitura; a tela
 * nunca troca). Só 'producao' explícito é produção; o resto, inclusive sem
 * config ainda, é homologação (toda config nasce assim em fiscal-config-salvar).
 */
export function ambienteConfigFiscal(ambiente: string | null | undefined): AmbienteNfse {
  return ambiente === "producao" ? "producao" : "homologacao";
}

/** environmentType que o emissor deve mostrar para cada ambiente da config (mesma tabela do servidor). */
export const AMBIENTE_EMISSOR_ESPERADO: Record<AmbienteNfse, string> = {
  homologacao: "development",
  producao: "production",
};

/** O ambiente da empresa no emissor bate com o da config? (development x homologação, production x produção). */
export function ambienteEmissorCoerente(ambienteConfig: string | null | undefined, ambienteEmissor: string | null | undefined): boolean {
  return ambienteEmissor === AMBIENTE_EMISSOR_ESPERADO[ambienteConfigFiscal(ambienteConfig)];
}

/** Botão de confirmar do diálogo: em produção só com o checkbox "Entendo que é uma nota fiscal real". */
export function podeConfirmarEmissao(ambiente: AmbienteNfse, entendeNotaReal: boolean): boolean {
  return ambiente === "homologacao" || entendeNotaReal === true;
}

/** Corpo de fiscal-nfse-emitir: confirmarNotaReal só vai (true) em produção depois do checkbox. */
export function corpoEmissaoNfse(ordemId: string, ambiente: AmbienteNfse, entendeNotaReal: boolean): Record<string, unknown> {
  if (ambiente === "producao" && entendeNotaReal === true) return { ordem_servico_id: ordemId, confirmarNotaReal: true };
  return { ordem_servico_id: ordemId };
}

/** CPF/CNPJ mascarado para o resumo da nota real (só os dígitos do meio aparecem). */
export function mascararDocumento(doc: string | null | undefined): string | null {
  const d = String(doc ?? "").replace(/\D/g, "");
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  if (d.length === 14) return `**.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-**`;
  return null;
}

/**
 * Valor da NFS-e (só mão de obra) para o resumo. Mesma regra do servidor
 * (supabase/functions/_shared/fiscal/nfseRegras.ts › maoDeObraDaOS); se mudar
 * uma, mude a outra. null quando o servidor vai recusar (sem mão de obra, peça
 * embutida ou desconto). Só informativo: quem decide é o servidor.
 */
export function valorMaoDeObraNfse(avarias: unknown): number | null {
  const a = (avarias && typeof avarias === "object" ? avarias : {}) as {
    servicos_realizados?: unknown;
    dados_pagamento?: { desconto?: unknown } | null;
  };
  const num = (v: unknown) => {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const servicos = Array.isArray(a.servicos_realizados) ? (a.servicos_realizados as Record<string, unknown>[]) : [];
  let total = 0;
  for (const s of servicos) {
    if (!s || typeof s !== "object") continue;
    const temPeca = !!s.peca_id || num(s.peca_valor) > 0;
    if (temPeca && s.peca_repassada !== true) return null;
    const valor = num(s.preco);
    if (valor > 0) total += valor;
  }
  const valor = Math.round(total * 100) / 100;
  if (valor <= 0) return null;
  if (num(a.dados_pagamento?.desconto) > 0) return null;
  return valor;
}

export type StatusNfse = "processando" | "autorizada" | "rejeitada" | "cancelada" | "erro";

export interface NotaNfseOS {
  id: string;
  status: StatusNfse;
  tentativa: number;
  numero: string | null;
  motivo_erro: string | null;
  incerto: boolean;
  xml_url: string | null;
  pdf_url: string | null;
  created_at: string;
  ambiente?: string | null;
  /** Gravado quando o cancelamento é pedido (fiscal-nfse-cancelar); fica depois de cancelada. */
  motivo_cancelamento?: string | null;
  /** Quando o emissor confirmou o cancelamento. */
  cancelada_em?: string | null;
  /** Hora do pedido de cancelamento (retorno->>cancelamento_solicitado_em). */
  cancelamento_solicitado_em?: string | null;
  /** NFS-e: quando o município recusou o pedido (retorno->>cancelamento_recusado_em). O motivo está em motivo_erro. */
  cancelamento_recusado_em?: string | null;
}

/**
 * O que a tela da OS oferece para a nota mais recente (ou nenhuma). Cancelada:
 * "Emitir NFS-e" volta (o servidor cria nova tentativa com integrationId novo).
 */
export function acoesNfse(nota: NotaNfseOS | null): { emitir: boolean; atualizar: boolean; tentarDeNovo: boolean; baixar: boolean } {
  if (!nota) return { emitir: true, atualizar: false, tentarDeNovo: false, baixar: false };
  const arquivos = !!nota.xml_url && !!nota.pdf_url;
  return {
    emitir: nota.status === "cancelada",
    atualizar: nota.status === "processando" || (nota.status === "autorizada" && !arquivos),
    tentarDeNovo: nota.status === "rejeitada" || nota.status === "erro",
    baixar: nota.status === "autorizada" && (!!nota.xml_url || !!nota.pdf_url),
  };
}

// ---------------------------------------------------------------------------
// Cancelamento (fiscal-nfse-cancelar). A regra que vale é a do servidor
// (supabase/functions/_shared/fiscal/nfse.ts › validarMotivoCancelamento);
// mesmos limites aqui. Se mudar um, mude o outro.
// ---------------------------------------------------------------------------

/** A Spedy só exige 1 caractere e recomenda 15+ para NFS-e; adotamos 15 a 255. */
export const MOTIVO_CANCELAMENTO_MIN = 15;
export const MOTIVO_CANCELAMENTO_MAX = 255;

export type ErroMotivoCancelamento = "vazio" | "curto" | "longo" | "quebra_linha";

export function validarMotivoCancelamento(v: string): { ok: true; motivo: string } | { ok: false; erro: ErroMotivoCancelamento } {
  const motivo = v.trim();
  if (!motivo) return { ok: false, erro: "vazio" };
  if (/[\r\n]/.test(motivo)) return { ok: false, erro: "quebra_linha" };
  if (motivo.length < MOTIVO_CANCELAMENTO_MIN) return { ok: false, erro: "curto" };
  if (motivo.length > MOTIVO_CANCELAMENTO_MAX) return { ok: false, erro: "longo" };
  return { ok: true, motivo };
}

/** Botão do diálogo: motivo válido E checkbox marcado. */
export function podeConfirmarCancelamento(motivo: string, entende: boolean): boolean {
  return entende && validarMotivoCancelamento(motivo).ok;
}

/** Corpo de fiscal-nfse-cancelar. confirmarCancelamento só vai true depois do checkbox. */
export function corpoCancelamentoNfse(notaId: string, motivo: string): Record<string, unknown> {
  return { nota_id: notaId, motivo: motivo.trim(), confirmarCancelamento: true };
}

/**
 * Situação do cancelamento da nota mais recente:
 *   "pode_cancelar": autorizada e nada pedido ainda (mostra o botão);
 *   "aguardando": pedido feito, o emissor ainda não confirmou;
 *   "recusado": o município não aceitou; a nota continua valendo e dá para pedir de novo;
 *   "cancelada": confirmada pelo emissor;
 *   null: sem nota, processando, rejeitada ou erro (nada a mostrar).
 */
export type EstadoCancelamentoNfse = "pode_cancelar" | "aguardando" | "recusado" | "cancelada";

export function estadoCancelamentoNfse(nota: NotaNfseOS | null): EstadoCancelamentoNfse | null {
  if (!nota) return null;
  if (nota.status === "cancelada") return "cancelada";
  if (nota.status !== "autorizada") return null;
  if (!nota.motivo_cancelamento) return "pode_cancelar";
  return nota.cancelamento_recusado_em ? "recusado" : "aguardando";
}

/** Depois disso sem confirmação do emissor, a caixa sugere falar com o suporte ou o contador. */
export const PRAZO_CANCELAMENTO_SEM_RESPOSTA_MS = 24 * 60 * 60 * 1000;

/**
 * Pedido de cancelamento "aguardando" há mais de 24 horas. Só informa: nenhum
 * pedido novo é feito automaticamente. Sem hora do pedido (linhas antigas): false.
 */
export function cancelamentoSemResposta(nota: NotaNfseOS | null, agoraMs: number): boolean {
  if (estadoCancelamentoNfse(nota) !== "aguardando") return false;
  const t = Date.parse(String(nota?.cancelamento_solicitado_em ?? ""));
  return Number.isFinite(t) && agoraMs - t > PRAZO_CANCELAMENTO_SEM_RESPOSTA_MS;
}

/** Mesmo prazo do servidor (fiscal-produtos-cancelar › PRAZO_REPETIR_MS): se mudar um, mude o outro. */
export const PRAZO_REPETIR_CANCELAMENTO_MS = 10 * 60 * 1000;

/**
 * Nota de produtos: mostra o botão de cancelar se nada foi pedido, se o pedido foi recusado
 * (motivo_erro), ou se já passaram 10 minutos sem resposta. O servidor confere no emissor
 * antes de pedir de novo.
 */
export function podePedirCancelamentoProdutos(nota: NotaNfseOS | null, agoraMs: number): boolean {
  if (nota?.status !== "autorizada") return false;
  if (!nota.motivo_cancelamento || nota.motivo_erro) return true;
  const t = Date.parse(String(nota.cancelamento_solicitado_em ?? ""));
  return !(agoraMs - t < PRAZO_REPETIR_CANCELAMENTO_MS);
}

/** dd/mm/aaaa no calendário de Brasília (cancelada_em é timestamptz). */
export function dataCancelamentoNfse(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}
