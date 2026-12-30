// Limite de notas por loja por mês (Parte D, fase D6). Regra pura + a chamada
// em fiscal-nfse-emitir. A CONTAGEM (o que entra) fica num único lugar, no
// banco: fiscal_nota_conta_franquia (migration 20261229130000). Aqui só se
// decide o que fazer com o número.
//   - nota de TESTE (homologação): nunca conta nem é barrada, então nada é lido;
//   - admin do MecApp: nunca bloqueado (nem consulta o uso: emite como antes);
//   - dono liberado: a 100% (usadas >= limite) recusa com 429, antes de
//     qualquer chamada ao emissor; uso ilegível = falha fechada (503);
//   - loja SEM LIMITE (migration 20270101120000): nunca recusa. Com o uso
//     ilegível, só passa se a consulta leve (fiscal_loja_sem_limite) confirmar.

export interface UsoNotas {
  usadas: number;
  /** Só vale quando semLimite não é true (sem limite = null). */
  limite: number | null;
  semLimite?: boolean;
}

export const MSG_LIMITE = {
  atingido: (limite: number) => `Sua loja atingiu o limite de ${limite} notas deste mês. Fale com o suporte.`,
  /** O limite é o do plano Profissional (fiscal_limite_origem). */
  atingidoProfissional: (limite: number) =>
    `Sua loja atingiu o limite de ${limite} notas do plano Profissional neste mês. O limite renova no dia 1º. No plano Ultra não há limite.`,
  indisponivel: "Não foi possível conferir o limite de notas da sua loja agora. Tente de novo em instantes.",
} as const;

export type DecisaoLimite =
  | { ok: true }
  | { ok: false; status: number; error: string; motivo: "limite_notas" | "limite_indisponivel" };

const inteiroValido = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Pura. `uso` null = não deu para ler (falha fechada para o dono). Só o `true` exato dispensa o limite. */
export function decidirLimiteNotas(papel: "admin" | "dono", uso: UsoNotas | null): DecisaoLimite {
  if (papel === "admin") return { ok: true };
  if (uso?.semLimite === true) return { ok: true };
  if (!uso || !inteiroValido(uso.usadas) || !inteiroValido(uso.limite)) {
    return { ok: false, status: 503, error: MSG_LIMITE.indisponivel, motivo: "limite_indisponivel" };
  }
  if (uso.usadas >= uso.limite) return { ok: false, status: 429, error: MSG_LIMITE.atingido(uso.limite), motivo: "limite_notas" };
  return { ok: true };
}

export interface LeiturasLimite {
  usoNotasMes: (userId: string) => Promise<UsoNotas>;
  lojaSemLimite: (userId: string) => Promise<boolean>;
  /** De onde vem o limite (loja, profissional, ultra, padrao). Só escolhe a mensagem; falha = mensagem geral. */
  origemLimite?: (userId: string) => Promise<string>;
}

/** null = a leitura falhou. */
async function tentar<T>(ler: () => Promise<T>): Promise<T | null> {
  try {
    return await ler();
  } catch {
    return null;
  }
}

/**
 * Lê e decide. Admin: nenhuma leitura. A consulta leve só acontece quando o uso
 * não pôde ser lido: "sem limite" confirmado libera; qualquer outra resposta, ou
 * falha, mantém o 503. A nota é gravada antes do envio, então entra na contagem.
 */
export async function conferirLimiteNotas(
  papel: "admin" | "dono",
  userId: string,
  ler: LeiturasLimite,
  ambiente: "homologacao" | "producao" = "producao",
): Promise<DecisaoLimite> {
  if (papel === "admin" || ambiente === "homologacao") return { ok: true };
  const uso = await tentar(() => ler.usoNotasMes(userId));
  const decisao = decidirLimiteNotas(papel, uso);
  if (!decisao.ok && decisao.motivo === "limite_notas") {
    const origem = ler.origemLimite ? await tentar(() => ler.origemLimite!(userId)) : null;
    return origem === "profissional" ? { ...decisao, error: MSG_LIMITE.atingidoProfissional(uso!.limite!) } : decisao;
  }
  if (decisao.ok || decisao.motivo !== "limite_indisponivel") return decisao;
  return (await tentar(() => ler.lojaSemLimite(userId))) === true ? { ok: true } : decisao;
}
