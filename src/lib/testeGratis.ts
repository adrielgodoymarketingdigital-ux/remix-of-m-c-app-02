/**
 * Teste grátis do cadastro (plano free com assinaturas.free_trial_ends_at).
 * Sem React, sem alias e sem navegador: testado com Deno em
 * scripts/testes-teste-gratis/.
 *
 * O FIM do teste vem SEMPRE do banco (free_trial_ends_at). Quem grava esse
 * prazo é a função criar_assinatura_basica_gratuita(); mudar a constante
 * abaixo NÃO muda o banco. Ela serve só para o app mostrar ou calcular o
 * prazo prometido (textos, simulações e testes).
 */
export const PRAZO_TESTE_CADASTRO_DIAS = 14;

/** Acima disso o contador mostra dias ("13 dias e 4h"); até isso, o relógio HH:MM:SS. */
export const LIMITE_HORAS_CONTADOR_EM_DIAS = 48;

const MS_SEGUNDO = 1000;
const MS_MINUTO = 60 * MS_SEGUNDO;
const MS_HORA = 60 * MS_MINUTO;
const MS_DIA = 24 * MS_HORA;

export type TempoRestanteTeste =
  /** Data ausente ou inválida: não mostrar contador. */
  | { tipo: "invalido" }
  /** Chegou a zero ou já passou. */
  | { tipo: "expirado" }
  /** Mais de 48 h: dias inteiros + horas inteiras que sobram (0 a 23). */
  | { tipo: "dias"; dias: number; horas: number }
  /** Até 48 h: relógio (horas podem chegar a 48). */
  | { tipo: "relogio"; horas: number; minutos: number; segundos: number };

/**
 * Quanto falta para o fim do teste. A conta é pela diferença em milissegundos
 * entre dois instantes, então o fuso do aparelho não muda o resultado.
 * Arredonda sempre para baixo (nunca promete tempo a mais).
 */
export function calcularTempoRestanteTeste(
  fim: string | null | undefined,
  agoraMs: number,
): TempoRestanteTeste {
  if (!fim) return { tipo: "invalido" };
  const fimMs = new Date(fim).getTime();
  if (!Number.isFinite(fimMs)) return { tipo: "invalido" };

  const diff = fimMs - agoraMs;
  if (diff <= 0) return { tipo: "expirado" };

  if (diff > LIMITE_HORAS_CONTADOR_EM_DIAS * MS_HORA) {
    return {
      tipo: "dias",
      dias: Math.floor(diff / MS_DIA),
      horas: Math.floor((diff % MS_DIA) / MS_HORA),
    };
  }

  return {
    tipo: "relogio",
    horas: Math.floor(diff / MS_HORA),
    minutos: Math.floor((diff % MS_HORA) / MS_MINUTO),
    segundos: Math.floor((diff % MS_MINUTO) / MS_SEGUNDO),
  };
}

const FORMATO_DIA_MES_BRASILIA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
});

/**
 * Selo do painel de usuários do admin: "Em teste até DD/MM" (dia e mês em
 * Brasília) para conta free com free_trial_ends_at no futuro. Qualquer outro
 * caso devolve null e o painel mostra o plano como sempre.
 */
export function rotuloTesteGratisAdmin(
  planoTipo: string | null | undefined,
  freeTrialEndsAt: string | null | undefined,
  agoraMs: number,
): string | null {
  if (planoTipo !== "free" || !freeTrialEndsAt) return null;
  const fimMs = new Date(freeTrialEndsAt).getTime();
  if (!Number.isFinite(fimMs) || fimMs <= agoraMs) return null;
  return `Em teste até ${FORMATO_DIA_MES_BRASILIA.format(fimMs)}`;
}

// ---------------------------------------------------------------------------
// Aba "Teste acabou" do painel admin: conta free cujo teste grátis do cadastro
// (free_trial_ends_at) já terminou e que não assinou.
// ---------------------------------------------------------------------------

/** Só os campos de UsuarioAdmin que a regra usa (sem importar o hook). */
export interface UsuarioTesteAcabou {
  plano_tipo: string | null | undefined;
  free_trial_ends_at: string | null | undefined;
  is_pagante: boolean;
  status?: string | null;
  is_trial_with_card?: boolean;
}

function fimTesteMs(fim: string | null | undefined): number | null {
  if (!fim) return null;
  const ms = new Date(fim).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Entra na aba: plano free, free_trial_ends_at preenchido e já passado
 * (fim <= agora) e não pagante. Fica de fora também o trial de 7 dias com
 * cartão e conta com status "canceled" (quem já teve assinatura e cancelou).
 * Bloqueado pelo admin ENTRA (a tabela mostra a marca "Bloqueado").
 */
export function testeTerminouSemAssinar(usuario: UsuarioTesteAcabou, agoraMs: number): boolean {
  if (usuario.plano_tipo !== "free") return false;
  if (usuario.is_pagante) return false;
  if (usuario.is_trial_with_card) return false;
  if (usuario.status === "canceled") return false;
  const fimMs = fimTesteMs(usuario.free_trial_ends_at);
  return fimMs !== null && fimMs <= agoraMs;
}

const FORMATO_DATA_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Dia do calendário de Brasília como número de dias desde 1970 (para subtrair). */
function diaBrasilia(ms: number): number {
  const [ano, mes, dia] = FORMATO_DATA_BRASILIA.format(ms).split("-").map(Number);
  return Date.UTC(ano, mes - 1, dia) / MS_DIA;
}

/**
 * Quantos dias do calendário de Brasília se passaram desde o fim do teste:
 * 0 = terminou hoje, 1 = ontem (mesmo que há poucos minutos, se virou o dia).
 * null quando a data falta ou é inválida. Fim no futuro dá número negativo.
 */
export function diasDesdeFimTeste(fim: string | null | undefined, agoraMs: number): number | null {
  const fimMs = fimTesteMs(fim);
  if (fimMs === null) return null;
  return diaBrasilia(agoraMs) - diaBrasilia(fimMs);
}

/** "Terminou em DD/MM (há N dias)", "(há 1 dia)" ou "(hoje)"; null sem data. */
export function rotuloTesteAcabouAdmin(fim: string | null | undefined, agoraMs: number): string | null {
  const fimMs = fimTesteMs(fim);
  const dias = diasDesdeFimTeste(fim, agoraMs);
  if (fimMs === null || dias === null) return null;
  const quando = dias <= 0 ? "hoje" : dias === 1 ? "há 1 dia" : `há ${dias} dias`;
  return `Terminou em ${FORMATO_DIA_MES_BRASILIA.format(fimMs)} (${quando})`;
}

export type PeriodoFimTeste = "todos" | "ultimos_7" | "ultimos_30" | "mais_30";

/** Últimos 7 = 0 a 7 dias; últimos 30 = 0 a 30; há mais de 30 = 31 ou mais. */
export function dentroDoPeriodoFimTeste(dias: number | null, periodo: PeriodoFimTeste): boolean {
  if (periodo === "todos") return true;
  if (dias === null) return false;
  if (periodo === "ultimos_7") return dias <= 7;
  if (periodo === "ultimos_30") return dias <= 30;
  return dias > 30;
}

export interface FiltrosTesteAcabou {
  periodo: PeriodoFimTeste;
  soComCelular: boolean;
  soQuemUsou: boolean;
}

/** Quem usou o sistema: 2 logins ou mais (o 1º é o do próprio cadastro). */
export const MIN_LOGINS_USOU_SISTEMA = 2;

/**
 * Lista da aba: aplica a regra, os filtros da aba e ordena por quem terminou
 * há MENOS tempo primeiro (fim mais recente no topo).
 */
export function listarTesteAcabou<
  T extends UsuarioTesteAcabou & { celular: string | null; login_count: number },
>(usuarios: T[], filtros: FiltrosTesteAcabou, agoraMs: number): T[] {
  return usuarios
    .filter((u) => testeTerminouSemAssinar(u, agoraMs))
    .filter((u) => dentroDoPeriodoFimTeste(diasDesdeFimTeste(u.free_trial_ends_at, agoraMs), filtros.periodo))
    .filter((u) => !filtros.soComCelular || !!u.celular?.replace(/\D/g, ""))
    .filter((u) => !filtros.soQuemUsou || (u.login_count ?? 0) >= MIN_LOGINS_USOU_SISTEMA)
    .sort((a, b) => (fimTesteMs(b.free_trial_ends_at) ?? 0) - (fimTesteMs(a.free_trial_ends_at) ?? 0));
}
