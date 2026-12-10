// Programa de indicação: guarda o ?ref=CODIGO do link de quem indicou até o
// cadastro terminar e a conta ser vinculada (VincularIndicacaoPendente chama a
// RPC indicacao_vincular). Funções puras recebem o "agora" por parâmetro para
// dar para testar (node --test src/lib/indicacao/refPendente.test.ts); as que
// mexem no localStorage nunca lançam erro (aba privada / armazenamento
// bloqueado = só não guarda).

/** Chave do localStorage com { codigo, salvoEm }. */
export const CHAVE_REF_PENDENTE = "mecapp_indicacao_ref";
/** Por quantos dias o ?ref= guardado vale. */
export const VALIDADE_REF_DIAS = 30;

const VALIDADE_MS = VALIDADE_REF_DIAS * 24 * 60 * 60 * 1000;

/** 6 caracteres sem 0/O/1/I/L — o mesmo CHECK da tabela indicacao_codigos. */
const FORMATO_CODIGO = /^[2-9A-HJKMNP-Z]{6}$/;

export interface RefPendente {
  codigo: string;
  /** Instante (ms) em que o ref foi guardado. */
  salvoEm: number;
}

/** Código em maiúsculas se o formato for válido; senão null. */
export function normalizarCodigo(bruto: string | null | undefined): string | null {
  if (typeof bruto !== "string") return null;
  const codigo = bruto.trim().toUpperCase();
  return FORMATO_CODIGO.test(codigo) ? codigo : null;
}

/** Código do ?ref= de uma query string ("?ref=abc234&x=1"); null se não houver ou for inválido. */
export function codigoDaQuery(search: string): string | null {
  try {
    return normalizarCodigo(new URLSearchParams(search).get("ref"));
  } catch {
    return null;
  }
}

/** Lê o valor guardado; null se ausente, corrompido, inválido ou vencido. */
export function interpretarGuardado(texto: string | null, agora: number): RefPendente | null {
  if (!texto) return null;
  let dado: unknown;
  try {
    dado = JSON.parse(texto);
  } catch {
    return null;
  }
  if (!dado || typeof dado !== "object") return null;
  const { codigo, salvoEm } = dado as Record<string, unknown>;
  const codigoOk = normalizarCodigo(typeof codigo === "string" ? codigo : null);
  if (!codigoOk || typeof salvoEm !== "number" || !Number.isFinite(salvoEm)) return null;
  if (salvoEm > agora || agora - salvoEm >= VALIDADE_MS) return null;
  return { codigo: codigoOk, salvoEm };
}

function lerArmazenado(): string | null {
  try {
    return window.localStorage.getItem(CHAVE_REF_PENDENTE);
  } catch {
    return null;
  }
}

/**
 * Chamado uma vez na abertura do app (main.tsx), antes de qualquer
 * redirecionamento do roteador. Vale o ÚLTIMO link clicado.
 */
export function capturarRefDaUrl(): void {
  if (typeof window === "undefined") return;
  const codigo = codigoDaQuery(window.location?.search ?? "");
  if (!codigo) return;
  const valor: RefPendente = { codigo, salvoEm: Date.now() };
  try {
    window.localStorage.setItem(CHAVE_REF_PENDENTE, JSON.stringify(valor));
  } catch {
    // armazenamento bloqueado: o ref não sobrevive ao cadastro
  }
}

/** Ref guardado e ainda válido (o vencido é apagado aqui). */
export function lerRefPendente(): RefPendente | null {
  if (typeof window === "undefined") return null;
  const texto = lerArmazenado();
  const ref = interpretarGuardado(texto, Date.now());
  if (!ref && texto) limparRefPendente();
  return ref;
}

export function limparRefPendente(): void {
  try {
    window.localStorage.removeItem(CHAVE_REF_PENDENTE);
  } catch {
    // nada a fazer
  }
}

/** Respostas da RPC indicacao_vincular (ver a migration 20261210120000). */
export type RespostaVinculo = "ok" | "ja_vinculado" | "nao_vinculado" | "nao_autenticado";

/**
 * O ref guardado deve ser apagado? Sim em toda resposta definitiva; não em
 * 'nao_autenticado' (sessão ainda não chegou) nem em resposta desconhecida
 * (ex.: falha de rede vira null) — tenta de novo na próxima abertura.
 */
export function respostaEncerraRef(resposta: string | null | undefined): boolean {
  return resposta === "ok" || resposta === "ja_vinculado" || resposta === "nao_vinculado";
}
