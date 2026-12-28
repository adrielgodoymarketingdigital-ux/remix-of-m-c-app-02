// Limite de notas por loja por mês (Parte D, fase D6). Regra pura + a chamada
// em fiscal-nfse-emitir. A CONTAGEM (o que entra) fica num único lugar, no
// banco: fiscal_nota_conta_franquia (migration 20261229130000). Aqui só se
// decide o que fazer com o número.
//   - admin do MecApp: nunca bloqueado (nem consulta o uso: emite como antes);
//   - dono liberado: a 100% (usadas >= limite) recusa com 429, antes de
//     qualquer chamada ao emissor; uso ilegível = falha fechada (503).

export interface UsoNotas {
  usadas: number;
  limite: number;
}

export const MSG_LIMITE = {
  atingido: (limite: number) => `Sua loja atingiu o limite de ${limite} notas deste mês. Fale com o suporte.`,
  indisponivel: "Não foi possível conferir o limite de notas da sua loja agora. Tente de novo em instantes.",
} as const;

export type DecisaoLimite =
  | { ok: true }
  | { ok: false; status: number; error: string; motivo: "limite_notas" | "limite_indisponivel" };

const inteiroValido = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Pura. `uso` null = não deu para ler (falha fechada para o dono). */
export function decidirLimiteNotas(papel: "admin" | "dono", uso: UsoNotas | null): DecisaoLimite {
  if (papel === "admin") return { ok: true };
  if (!uso || !inteiroValido(uso.usadas) || !inteiroValido(uso.limite)) {
    return { ok: false, status: 503, error: MSG_LIMITE.indisponivel, motivo: "limite_indisponivel" };
  }
  if (uso.usadas >= uso.limite) return { ok: false, status: 429, error: MSG_LIMITE.atingido(uso.limite), motivo: "limite_notas" };
  return { ok: true };
}
