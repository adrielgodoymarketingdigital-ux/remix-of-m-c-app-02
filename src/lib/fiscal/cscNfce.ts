/**
 * CSC da NFC-e (fase 5B): conferência mínima no navegador antes de enviar à
 * fiscal-csc-salvar (que valida de novo). Cada estado gera o CSC de um jeito:
 * só o essencial. ID: 1 a 6 dígitos. Token: aparado, 16 a 64 caracteres, sem
 * espaço. Nunca devolve o token em mensagem.
 *
 * Sem imports "@/": testado com node --test (cscNfce.test.ts).
 */
export type ErroCsc = "id" | "token";

export function conferirCsc(cscId: string, token: string):
  | { ok: true; corpo: { csc_id: string; csc_token: string } }
  | { ok: false; erros: ErroCsc[] } {
  const id = cscId.trim();
  const tk = token.trim();
  const erros: ErroCsc[] = [];
  if (!/^\d{1,6}$/.test(id)) erros.push("id");
  if (tk.length < 16 || tk.length > 64 || /\s/.test(tk)) erros.push("token");
  return erros.length ? { ok: false, erros } : { ok: true, corpo: { csc_id: id, csc_token: tk } };
}
