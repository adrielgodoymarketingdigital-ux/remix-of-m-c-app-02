/**
 * Contador de notas do mês (Parte D, D6): regras puras dos avisos.
 *
 * Quem conta é o banco (fiscal_uso_mes / fiscal_nota_conta_franquia: notas de
 * produção; a rejeitada não conta depois da migration 20261231130000). Quem bloqueia é o
 * servidor (fiscal-nfse-emitir, 429 a 100% para o dono liberado; o admin nunca).
 * Aqui só se decide a cor e o texto do aviso.
 */

/** Franquia mensal da Spedy somando todas as lojas. */
export const FRANQUIA_SPEDY_MES = 1000;
/** A partir de quantos % o aviso amarelo aparece. */
export const PERCENTUAL_ATENCAO = 80;

export type NivelUso = "normal" | "atencao" | "limite";

export interface UsoNotasMes {
  usadas: number;
  /** null quando semLimite. */
  limite: number | null;
  /** Loja sem limite de notas: só a contagem, nenhum aviso. */
  semLimite?: boolean;
}

function valido(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0;
}

/** normal (< 80%), atencao (>= 80%), limite (>= 100%). Limite 0 = já no limite. Sem limite = sempre normal. */
export function nivelUso(uso: UsoNotasMes | null | undefined): NivelUso {
  if (!uso || uso.semLimite === true || !valido(uso.usadas) || !valido(uso.limite)) return "normal";
  if (uso.usadas >= uso.limite) return "limite";
  if (uso.usadas * 100 >= uso.limite * PERCENTUAL_ATENCAO) return "atencao";
  return "normal";
}

/** Nível da franquia total da Spedy (só no painel do admin). */
export function nivelFranquia(totalUsadas: number, franquia = FRANQUIA_SPEDY_MES): NivelUso {
  return nivelUso({ usadas: totalUsadas, limite: franquia });
}

export interface TextoAvisoUso {
  titulo: string;
  texto: string;
}

/**
 * Texto em palavras simples; null quando não há aviso. O admin é avisado, nunca bloqueado.
 * `podeSubir`: loja no limite do plano Profissional, que o Ultra resolve.
 */
export function textoAvisoUso(uso: UsoNotasMes | null | undefined, isAdmin: boolean, podeSubir = false): TextoAvisoUso | null {
  const nivel = nivelUso(uso);
  if (nivel === "normal" || !uso) return null;
  const saida = podeSubir ? "No plano Ultra não há limite de notas." : nivel === "limite" ? "Fale com o suporte." : "";
  const conta = `${uso.usadas} de ${uso.limite} notas`;
  if (nivel === "limite") {
    return isAdmin
      ? { titulo: "Limite de notas do mês atingido", texto: `Você já emitiu ${conta} este mês. Como administrador, você não é bloqueado.` }
      : {
        titulo: "Limite de notas do mês atingido",
        texto: `Sua loja já emitiu ${conta} este mês. Novas notas ficam bloqueadas até o dia 1º do mês que vem. ${saida}`,
      };
  }
  return isAdmin
    ? { titulo: "Perto do limite de notas do mês", texto: `Você já emitiu ${conta} este mês. Como administrador, você não é bloqueado.` }
    : {
      titulo: "Perto do limite de notas do mês",
      texto: `Sua loja já emitiu ${conta} este mês. Ao chegar a ${uso.limite}, novas notas ficam bloqueadas até o dia 1º do mês que vem. ${saida}`.trim(),
    };
}
