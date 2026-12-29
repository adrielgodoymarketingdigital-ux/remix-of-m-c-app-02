import { dataBrasiliaISO } from "../dataBrasilia.ts";
import { diasAte } from "./conexaoEmissor.ts";

/**
 * Validade do certificado digital A1, só para AVISAR (quem bloqueia a emissão com
 * certificado vencido é o servidor). Imports relativos: testado com deno test.
 */
export type SituacaoValidadeCertificado = "ok" | "vence_em_breve" | "vence_esta_semana" | "vencido";

/** Dias até a validade, no calendário de Brasília (negativo = vencido). null = sem data válida. */
export function diasValidadeCertificado(dataValidade: string | null | undefined, hoje: Date | string): number | null {
  const data = /^\d{4}-\d{2}-\d{2}/.exec(dataValidade ?? "")?.[0];
  if (!data) return null;
  const dias = diasAte(data, typeof hoje === "string" ? hoje : dataBrasiliaISO(hoje));
  return Number.isFinite(dias) ? dias : null;
}

/**
 * ok = mais de 30 dias; vence_em_breve = 30 a 8; vence_esta_semana = 7 a 0 (no dia
 * da validade ainda vale); vencido = já passou. null = sem certificado: nenhum aviso.
 * `hoje`: YYYY-MM-DD de Brasília ou um instante.
 */
export function situacaoValidadeCertificado(
  dataValidade: string | null | undefined,
  hoje: Date | string,
): SituacaoValidadeCertificado | null {
  const dias = diasValidadeCertificado(dataValidade, hoje);
  if (dias === null) return null;
  if (dias < 0) return "vencido";
  if (dias <= 7) return "vence_esta_semana";
  return dias <= 30 ? "vence_em_breve" : "ok";
}
