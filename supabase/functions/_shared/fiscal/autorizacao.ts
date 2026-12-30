// Hora REAL da autorização (authorization.date da Spedy) para notas_fiscais.autorizada_em.
// Vale para NFS-e, NFC-e e NF-e. emitida_em não é alterada por aqui: ela é a hora da consulta.
import type { Linha } from "./acesso.ts";

const COM_FUSO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * ISO em UTC, só se o texto trouxer o fuso explícito (Z ou deslocamento). Sem fuso, data
 * inexistente ou qualquer outra coisa: null. Nunca supõe um fuso (NFS-e).
 */
export function dataComFuso(v: unknown): string | null {
  const m = typeof v === "string" ? COM_FUSO.exec(v.trim()) : null;
  if (!m) return null;
  const [, ano, mes, dia, hora, fracao, fuso] = m;
  // 31/02 viraria 03/03 no Date: confere o calendário antes.
  if (new Date(`${ano}-${mes}-${dia}T00:00:00Z`).toJSON()?.slice(0, 10) !== `${ano}-${mes}-${dia}`) return null;
  const deslocamento = /^z$/i.test(fuso) ? "Z" : `${fuso.slice(0, 3)}:${fuso.slice(-2)}`;
  const d = new Date(`${ano}-${mes}-${dia}T${hora}${fracao?.slice(0, 4) ?? ""}${deslocamento}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const SEM_FUSO = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/**
 * NFC-e e NF-e: sem fuso, a hora da Spedy é sempre a de Brasília (-03:00), mesmo para loja
 * do Acre (suporte da Spedy, dez/2026). Com fuso explícito, vale o que veio. NÃO usar na
 * NFS-e: lá depende da prefeitura.
 */
export function dataDaSefaz(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  return dataComFuso(SEM_FUSO.test(t) ? `${t}-03:00` : t);
}

/**
 * Campo a gravar na nota AUTORIZADA; {} quando não há o que gravar. Só a primeira hora
 * vale. Coluna ainda não criada (a linha lida com select "*" não a tem): {}.
 * Com `agora`, hora no futuro (relógios diferentes) não é gravada: a próxima consulta tenta de novo.
 */
export function campoAutorizadaEm(nota: Linha, remota: { autorizadaEm?: string | null }, agora?: string): Linha {
  if (!("autorizada_em" in nota) || nota.autorizada_em || !remota.autorizadaEm) return {};
  if (agora && Date.parse(remota.autorizadaEm) > Date.parse(agora)) return {};
  return { autorizada_em: remota.autorizadaEm };
}
