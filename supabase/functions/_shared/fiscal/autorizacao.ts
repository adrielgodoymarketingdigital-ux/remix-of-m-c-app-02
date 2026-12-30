// Hora REAL da autorização (authorization.date da Spedy) para notas_fiscais.autorizada_em.
// Vale para NFS-e, NFC-e e NF-e. emitida_em não é alterada por aqui: ela é a hora da consulta.
import type { Linha } from "./acesso.ts";

const COM_FUSO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * ISO em UTC, só se o texto trouxer o fuso explícito (Z ou deslocamento). Sem fuso, data
 * inexistente ou qualquer outra coisa: null. Nunca supõe um fuso.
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

/**
 * Campo a gravar na nota AUTORIZADA; {} quando não há o que gravar. Só a primeira hora
 * vale. Coluna ainda não criada (a linha lida com select "*" não a tem): {}.
 */
export function campoAutorizadaEm(nota: Linha, remota: { autorizadaEm?: string | null }): Linha {
  return "autorizada_em" in nota && !nota.autorizada_em && remota.autorizadaEm ? { autorizada_em: remota.autorizadaEm } : {};
}
