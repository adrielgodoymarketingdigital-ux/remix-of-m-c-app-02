/**
 * Número para o link wa.me do painel admin (TabelaUsuariosAdmin).
 * Sem React e sem alias: testado com Deno em scripts/testes-teste-gratis/.
 *
 * Regra do projeto (n8n, webhook-n8n-cadastro/telefone.ts): só dígitos, com
 * "55" na frente a menos que já comece com 55. Uma exceção: número com 10 ou
 * 11 dígitos é DDD + número sem código do país, então ganha o "55" mesmo
 * começando com 55 (DDD 55, região de Santa Maria/RS). Sem ela, "55 99999-0000"
 * viraria wa.me/5599999... (sem o código do país).
 *
 * Antes o painel fazia `wa.me/55${celular}` com o texto cru: duplicava o 55
 * ("5511...") e deixava máscara/espaços no link ("(11) 9...").
 */
export function numeroWhatsAppAdmin(celular: string | null | undefined): string | null {
  const digitos = (celular ?? "").replace(/\D/g, "");
  if (!digitos) return null;
  if (digitos.length === 10 || digitos.length === 11) return "55" + digitos;
  if (digitos.startsWith("55")) return digitos;
  return "55" + digitos;
}

/** Link completo do WhatsApp; null sem número. */
export function linkWhatsAppAdmin(celular: string | null | undefined, mensagem: string): string | null {
  const numero = numeroWhatsAppAdmin(celular);
  if (!numero) return null;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}
