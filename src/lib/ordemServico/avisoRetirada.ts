/**
 * Retirada prevista da OS + avisos com antecedência — lógica pura (sem React,
 * sem alias @/, sem Supabase), testada em scripts/testes-os-aviso-retirada/.
 *
 * Colunas (aditivas, NULL por padrão): ordens_servico.retirada_prevista_em
 * (timestamptz) e ordens_servico.retirada_avisos_min (integer[], minutos de
 * antecedência; 0 = "na hora").
 *
 * Regras do aviso (popup global):
 * - um aviso de N min "vence" quando agora >= retirada − N min;
 * - só avisa até 30 min DEPOIS do horário da retirada (recuperação de app
 *   fechado/dormindo); depois disso não avisa mais;
 * - vários avisos vencidos da mesma OS viram UM popup (o mais urgente = menor N);
 * - dispensa por (os_id + retirada + minutos): mudar o horário rearma.
 */

/** Chips oferecidos no formulário, do maior para o menor (0 = "na hora"). */
export const OPCOES_AVISO_MIN: readonly number[] = [30, 15, 10, 5, 0];
/** Padrão pré-selecionado quando o usuário ainda não escolheu nada. */
export const AVISOS_PADRAO_MIN: readonly number[] = [10];
export const MAX_AVISOS = 5;
export const MAX_MINUTOS_AVISO = 1440;
/** Até quanto tempo depois do horário da retirada ainda mostramos o aviso. */
export const JANELA_RECUPERACAO_MS = 30 * 60_000;
/** "Adiar" re-dispara depois deste tempo. */
export const ADIAR_MS = 5 * 60_000;
/** Status em que a OS já saiu (ou não vai sair): não avisa. */
export const STATUS_SEM_AVISO: readonly string[] = ["entregue", "cancelada", "estornado"];

const MIN = 60_000;

// ---------------------------------------------------------------------------
// Lista de avisos
// ---------------------------------------------------------------------------

export type MotivoAvisosInvalidos = "duplicado" | "maximo" | "faixa";

/** Validação estrita (mesmas regras dos CHECK do banco). */
export function validarAvisos(lista: readonly number[]): { ok: true } | { ok: false; motivo: MotivoAvisosInvalidos } {
  if (lista.some((m) => !Number.isInteger(m) || m < 0 || m > MAX_MINUTOS_AVISO)) return { ok: false, motivo: "faixa" };
  if (new Set(lista).size !== lista.length) return { ok: false, motivo: "duplicado" };
  if (lista.length > MAX_AVISOS) return { ok: false, motivo: "maximo" };
  return { ok: true };
}

/**
 * Normaliza o que vier (banco, localStorage, tela): só inteiros 0–1440, sem
 * repetidos, do maior para o menor, no máximo 5 (ficam os mais próximos do horário).
 */
export function normalizarAvisos(lista: unknown): number[] {
  if (!Array.isArray(lista)) return [];
  const validos = lista
    .map((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v))
    .filter((v): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_MINUTOS_AVISO);
  const unicos = [...new Set(validos)].sort((a, b) => a - b).slice(0, MAX_AVISOS);
  return unicos.sort((a, b) => b - a);
}

/** Liga/desliga um chip. Não passa de 5 (o 6º é ignorado). */
export function alternarAviso(lista: readonly number[], minutos: number): number[] {
  if (lista.includes(minutos)) return normalizarAvisos(lista.filter((m) => m !== minutos));
  if (lista.length >= MAX_AVISOS) return normalizarAvisos(lista);
  return normalizarAvisos([...lista, minutos]);
}

/** Texto digitado em "Outro (min)" → minutos válidos, ou null. */
export function lerMinutosDigitados(texto: string): number | null {
  const t = texto.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= 0 && n <= MAX_MINUTOS_AVISO ? n : null;
}

// ---------------------------------------------------------------------------
// Data + hora (fuso do aparelho)
// ---------------------------------------------------------------------------

const dois = (n: number) => String(n).padStart(2, "0");

/** "HH:MM" 24 h válido. */
export function horaValida(hora: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(hora);
  return !!m && Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

/** Máscara do campo de hora: só dígitos, "1430" → "14:30". */
export function mascararHora(texto: string): string {
  const d = texto.replace(/\D/g, "").slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}

/**
 * Data "yyyy-MM-dd" + hora "HH:MM" no fuso do APARELHO → ISO (UTC). Inválido → null.
 * Ex.: em America/Sao_Paulo, ("2026-11-29", "14:30") → "2026-11-29T17:30:00.000Z".
 */
export function montarRetiradaISO(data: string, hora: string): string | null {
  const md = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!md || !horaValida(hora)) return null;
  const [ano, mes, dia] = [Number(md[1]), Number(md[2]), Number(md[3])];
  const [h, mi] = hora.split(":").map(Number);
  const d = new Date(ano, mes - 1, dia, h, mi, 0, 0);
  // Rejeita 31/02 etc. (o Date "transborda" para o mês seguinte).
  if (d.getFullYear() !== ano || d.getMonth() !== mes - 1 || d.getDate() !== dia) return null;
  return d.toISOString();
}

/** ISO do banco → { data, hora } no fuso do aparelho (para preencher o formulário). */
export function separarRetirada(iso: string | null | undefined): { data: string; hora: string } {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return { data: "", hora: "" };
  const d = new Date(ms);
  return { data: `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`, hora: `${dois(d.getHours())}:${dois(d.getMinutes())}` };
}

/** Sugestão ao escolher a data sem hora: agora + 2 h (sem os segundos), arredondado para cima em 15 min. */
export function sugerirHora(agoraMs: number): string {
  const passo = 15 * MIN;
  const alvo = Math.floor((agoraMs + 2 * 60 * MIN) / MIN) * MIN;
  const d = new Date(Math.ceil(alvo / passo) * passo);
  return `${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

// ---------------------------------------------------------------------------
// Estado do formulário → payload
// ---------------------------------------------------------------------------

export interface EstadoRetirada {
  /** "yyyy-MM-dd" ou "" (sem retirada). */
  data: string;
  /** "HH:MM" ou "" */
  hora: string;
  /** null = ainda não escolhido (usa o padrão salvo ao escolher a data). */
  avisos: number[] | null;
}

export const ESTADO_RETIRADA_VAZIO: EstadoRetirada = { data: "", hora: "", avisos: null };

/** Data escolhida mas hora vazia/inválida: o formulário não deixa salvar. */
export function retiradaIncompleta(estado: EstadoRetirada | null | undefined): boolean {
  return !!estado?.data && montarRetiradaISO(estado.data, estado.hora) === null;
}

/** OS do banco → estado do formulário. */
export function estadoRetiradaDaOS(os: { retirada_prevista_em?: string | null; retirada_avisos_min?: number[] | null } | null | undefined): EstadoRetirada {
  const { data, hora } = separarRetirada(os?.retirada_prevista_em ?? null);
  if (!data) return ESTADO_RETIRADA_VAZIO;
  return { data, hora, avisos: normalizarAvisos(os?.retirada_avisos_min ?? []) };
}

export function momentoAvisoMs(retiradaMs: number, minutos: number): number {
  return retiradaMs - minutos * MIN;
}

/** O momento deste aviso já passou (chip desabilitado "já passou"). */
export function avisoJaPassou(agoraMs: number, retiradaMs: number, minutos: number): boolean {
  return momentoAvisoMs(retiradaMs, minutos) <= agoraMs;
}

export type CamposRetirada = { retirada_prevista_em?: string | null; retirada_avisos_min?: number[] | null };

/**
 * O que vai no insert/update. SEGURANÇA DE DEPLOY: sem horário e sem valor
 * anterior no banco, devolve {} (nenhuma coluna nova no payload — funciona
 * mesmo sem a migration). Ao limpar uma OS que tinha horário, grava NULL nas duas.
 * Data com hora inválida também devolve {} (o formulário mostra o erro e trava o
 * salvar; isto é a rede de proteção).
 *
 * Avisos cujo momento já passou saem da lista quando o horário é novo/alterado
 * (evita popup imediato logo após salvar); horário igual ao do banco mantém a lista.
 */
export function camposRetiradaParaGravar(
  estadoRecebido: EstadoRetirada | null | undefined,
  original: { retirada_prevista_em?: string | null } | null | undefined,
  agoraMs: number,
): CamposRetirada {
  // formData montado por fora (sem o campo) = sem horário.
  const estado = estadoRecebido ?? ESTADO_RETIRADA_VAZIO;
  const iso = estado.data ? montarRetiradaISO(estado.data, estado.hora) : null;
  const tinhaAntes = !!original?.retirada_prevista_em;
  // Data preenchida com hora incompleta/inválida: não mexe (só "Limpar" apaga).
  if (estado.data && !iso) return {};
  if (!iso) return tinhaAntes ? { retirada_prevista_em: null, retirada_avisos_min: null } : {};
  const retiradaMs = Date.parse(iso);
  const mesmoHorario = tinhaAntes && Date.parse(original!.retirada_prevista_em as string) === retiradaMs;
  let avisos = normalizarAvisos(estado.avisos ?? AVISOS_PADRAO_MIN);
  if (!mesmoHorario) avisos = avisos.filter((m) => !avisoJaPassou(agoraMs, retiradaMs, m));
  return { retirada_prevista_em: iso, retirada_avisos_min: avisos };
}

// ---------------------------------------------------------------------------
// Popup: qual aviso mostrar
// ---------------------------------------------------------------------------

/** Chave de dispensa: muda se o horário mudar (rearma). Usa ms para não depender do formato do ISO. */
export function chaveDispensa(osId: string, retiradaISO: string, minutos: number): string {
  return `${osId}|${Date.parse(retiradaISO)}|${minutos}`;
}

/** Chave do "Adiar 5 min" (por OS + horário). */
export function chaveAdiamento(osId: string, retiradaISO: string): string {
  return `${osId}|${Date.parse(retiradaISO)}`;
}

export interface OSComRetirada {
  id: string;
  retirada_prevista_em: string | null;
  retirada_avisos_min: number[] | null;
  status?: string | null;
}

export interface AvisoVencido {
  osId: string;
  retiradaMs: number;
  /** Aviso mostrado (o mais urgente entre os vencidos não dispensados). */
  minutos: number;
  /** Todas as chaves vencidas desta OS ("Entendi" dispensa todas). */
  chavesVencidas: string[];
}

/** Dispensados/adiados guardados como { chave: timestamp }. */
export type MapaTempo = Record<string, number>;

export function proximoAvisoVencido(
  os: OSComRetirada,
  agoraMs: number,
  dispensados: MapaTempo,
  adiados: MapaTempo = {},
): AvisoVencido | null {
  if (!os.retirada_prevista_em) return null;
  if (os.status && STATUS_SEM_AVISO.includes(os.status)) return null;
  const retiradaMs = Date.parse(os.retirada_prevista_em);
  if (!Number.isFinite(retiradaMs)) return null;
  if (agoraMs > retiradaMs + JANELA_RECUPERACAO_MS) return null;
  const adiadoAte = adiados[chaveAdiamento(os.id, os.retirada_prevista_em)];
  if (adiadoAte && agoraMs < adiadoAte) return null;
  const vencidos = normalizarAvisos(os.retirada_avisos_min ?? []).filter((m) => avisoJaPassou(agoraMs, retiradaMs, m));
  const chaves = vencidos.map((m) => chaveDispensa(os.id, os.retirada_prevista_em as string, m));
  const pendentes = vencidos.filter((_, i) => !(chaves[i] in dispensados));
  if (pendentes.length === 0) return null;
  return { osId: os.id, retiradaMs, minutos: Math.min(...pendentes), chavesVencidas: chaves };
}

/** Todos os avisos a mostrar agora, do mais urgente (horário mais cedo) ao menos. */
export function avisosParaMostrar<T extends OSComRetirada>(
  lista: readonly T[],
  agoraMs: number,
  dispensados: MapaTempo,
  adiados: MapaTempo = {},
): Array<AvisoVencido & { os: T }> {
  return lista
    .map((os) => {
      const a = proximoAvisoVencido(os, agoraMs, dispensados, adiados);
      return a ? { ...a, os } : null;
    })
    .filter((a): a is AvisoVencido & { os: T } => a !== null)
    .sort((a, b) => a.retiradaMs - b.retiradaMs || a.osId.localeCompare(b.osId));
}

/** Tira do mapa o que já não serve (mais de 3 dias). */
export function podarMapa(mapa: MapaTempo, agoraMs: number, idadeMaxMs = 3 * 24 * 60 * MIN): MapaTempo {
  const saida: MapaTempo = {};
  for (const [k, t] of Object.entries(mapa)) if (typeof t === "number" && agoraMs - t <= idadeMaxMs) saida[k] = t;
  return saida;
}

/** localStorage → mapa (tolerante a lixo). */
export function lerMapa(texto: string | null): MapaTempo {
  if (!texto) return {};
  try {
    const v: unknown = JSON.parse(texto);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const saida: MapaTempo = {};
    for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (typeof t === "number" && Number.isFinite(t)) saida[k] = t;
    return saida;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Texto do tempo restante
// ---------------------------------------------------------------------------

export type TempoRestante = { tipo: "faltam"; minutos: number } | { tipo: "agora" } | { tipo: "passou"; minutos: number };

/** Menos de 1 min para qualquer lado = "agora". "faltam" arredonda para cima, "passou" para baixo. */
export function tempoRestante(agoraMs: number, retiradaMs: number): TempoRestante {
  const dif = retiradaMs - agoraMs;
  if (Math.abs(dif) < MIN) return { tipo: "agora" };
  if (dif > 0) return { tipo: "faltam", minutos: Math.ceil(dif / MIN) };
  return { tipo: "passou", minutos: Math.floor(-dif / MIN) };
}

/** "45 min", "1 h", "1 h 20 min". */
export function formatarMinutos(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Texto pt-BR (a tela usa i18n com as mesmas partes). */
export function textoTempoRestante(t: TempoRestante): string {
  if (t.tipo === "agora") return "agora";
  return t.tipo === "faltam" ? `faltam ${formatarMinutos(t.minutos)}` : `passou há ${formatarMinutos(t.minutos)}`;
}

/** Rótulo do chip: "Na hora" para 0, "N min" / "1 h" para o resto. */
export function rotuloAviso(minutos: number): string {
  return minutos === 0 ? "Na hora" : formatarMinutos(minutos);
}

/** Chave do localStorage da última escolha de avisos (por loja + usuário). */
export function chavePreferenciaAvisos(lojaUserId: string | null | undefined, funcionarioId: string | null | undefined): string {
  return `mecapp:os-retirada-avisos:${lojaUserId ?? "loja"}:${funcionarioId ?? "dono"}`;
}

/** Erro do PostgREST de coluna inexistente (migration ainda não aplicada). */
export function ehErroColunaInexistente(erro: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!erro) return false;
  if (erro.code === "42703" || erro.code === "PGRST204") return true;
  return /retirada_(prevista_em|avisos_min)/.test(erro.message ?? "") && /does not exist|não existe|could not find/i.test(erro.message ?? "");
}
