/**
 * Painel de liberação do fiscal no admin (Parte D, D7): regras puras.
 * Quem decide é o banco (RPCs fiscal_admin_*, só admin); aqui só a tela.
 */
import { FRANQUIA_SPEDY_MES, nivelFranquia, type NivelUso } from "./usoNotas";

/** Palavra que o admin digita para LIGAR a chave geral. */
export const PALAVRA_LIGAR = "LIGAR";

/** Ligar exige digitar LIGAR (maiúsculas, espaços nas pontas ignorados). Desligar só confirma. */
export function podeLigar(texto: string): boolean {
  return texto.trim() === PALAVRA_LIGAR;
}

export const LIMITE_MAXIMO_NOTAS = 100000;

export type LimiteDigitado =
  | { ok: true; valor: number | null }
  | { ok: false; erro: string };

/**
 * Limite digitado no campo. Vazio = sem limite próprio (usa o padrão) quando
 * `vazioVoltaAoPadrao`; senão (limite padrão) vazio é erro. Só inteiro de 0 a 100000.
 */
export function validarLimite(texto: string, vazioVoltaAoPadrao: boolean): LimiteDigitado {
  const t = texto.trim();
  if (t === "") {
    return vazioVoltaAoPadrao ? { ok: true, valor: null } : { ok: false, erro: "Informe um número." };
  }
  if (!/^\d+$/.test(t)) return { ok: false, erro: "Use só números inteiros." };
  const n = Number(t);
  if (n > LIMITE_MAXIMO_NOTAS) return { ok: false, erro: `No máximo ${LIMITE_MAXIMO_NOTAS}.` };
  return { ok: true, valor: n };
}

export interface ResumoFranquia {
  total: number;
  franquia: number;
  percentual: number;
  nivel: NivelUso;
}

/** Soma de todas as lojas contra a franquia da Spedy (alerta a partir de 80%). */
export function resumoFranquia(usos: { usadas: number }[]): ResumoFranquia {
  const total = usos.reduce((s, u) => s + (Number.isFinite(u.usadas) && u.usadas > 0 ? u.usadas : 0), 0);
  return {
    total,
    franquia: FRANQUIA_SPEDY_MES,
    percentual: Math.floor((total * 100) / FRANQUIA_SPEDY_MES),
    nivel: nivelFranquia(total),
  };
}

/** Texto do histórico, em palavras simples. */
export function descreverEvento(e: { tipo: string; ligada: boolean; limite: number | null; nome_loja: string | null }): string {
  const loja = e.nome_loja ?? "loja sem nome";
  switch (e.tipo) {
    case "global":
      return e.ligada ? "Chave geral LIGADA" : "Chave geral desligada";
    case "loja":
      return e.ligada ? `${loja}: liberada` : `${loja}: não liberada`;
    case "limite_padrao":
      return `Limite padrão: ${e.limite ?? "—"} notas/mês`;
    case "limite_loja":
      return e.limite === null ? `${loja}: limite volta ao padrão` : `${loja}: limite de ${e.limite} notas/mês`;
    default:
      return e.tipo;
  }
}
