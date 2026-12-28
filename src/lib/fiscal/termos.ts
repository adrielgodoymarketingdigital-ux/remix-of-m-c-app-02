/**
 * Termos de responsabilidade fiscal na tela (Parte D, D4). O texto e a versão
 * NÃO ficam aqui: vêm do arquivo único do servidor
 * (supabase/functions/_shared/fiscal/termosFiscais.ts), para a tela mostrar
 * exatamente o que a Edge Function fiscal-termos-aceitar confere.
 */
export {
  type AceiteTermos,
  aceiteVale,
  hashTermos,
  TEXTO_TERMOS_FISCAIS,
  VERSAO_TERMOS_FISCAIS,
} from "../../../supabase/functions/_shared/fiscal/termosFiscais";

/** O botão Aceitar só libera com a caixa marcada e sem envio em andamento. Pura. */
export function podeAceitarTermos(e: { marcado: boolean; enviando: boolean; jaAceito: boolean }): boolean {
  return e.marcado && !e.enviando && !e.jaAceito;
}

/** Data (dd/mm/aaaa) de um instante, no horário de Brasília. "" se inválido. */
export function dataBrasilia(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}
