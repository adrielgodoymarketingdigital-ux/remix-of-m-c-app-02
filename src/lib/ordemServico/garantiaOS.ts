import { dataBrasiliaISO } from "../dataBrasilia.ts";

/**
 * Aba "Garantias" da tela de OS: as OS ENTREGUES com garantia (tempo_garantia
 * em dias) e quantos dias faltam para a garantia acabar. Módulo puro (sem React
 * nem Supabase), testado com Deno em scripts/testes-os-garantias/.
 *
 * Regra do prazo (texto do termo: "garantia de N dias contados a partir da data
 * de entrega"): vencimento = dia da entrega + N dias, em DIAS DE CALENDÁRIO de
 * Brasília. A garantia vale até o fim do dia do vencimento ("Vence hoje") e
 * está encerrada a partir do dia seguinte.
 *
 * Dia da entrega (ordens_servico.data_saida, timestamptz) — a coluna chega em
 * DOIS formatos:
 *  - entrega pelo diálogo de assinatura / mudança de status com "data de
 *    recebimento": grava "AAAA-MM-DDTHH:MM:SS" SEM fuso; o banco (sessão UTC)
 *    guarda a hora de Brasília como se fosse UTC. Nesses caminhos a
 *    data_caixa (DATE) recebe o MESMO AAAA-MM-DD;
 *  - wizard da OS e mudança de status sem data: grava toISOString() (UTC real).
 * Por isso: se data_caixa é igual ao dia UTC da data_saida, o dia é a
 * data_caixa (formato "sem fuso"); senão, o dia de Brasília do instante.
 */

/** Opções do Select de garantia da OS (EtapaInformacoesServico). */
export const PRAZOS_GARANTIA_CONHECIDOS = [7, 15, 30, 60, 90, 180, 365] as const;
/** Prazo fora da lista (importação por planilha etc.): janela de busca larga. */
export const JANELA_PRAZO_DESCONHECIDO_DIAS = 3660;

export type FonteDataEntrega = "data_saida" | "data_caixa" | "historico";
export type SituacaoGarantia = "ativa" | "vence_hoje" | "vencida" | "sem_data";
export type FaixaGarantia = "verde" | "amarelo" | "laranja" | "vermelho" | "cinza" | "neutra";
export type FiltroGarantia = "ativas" | "ate7" | "ate30" | "encerradas";
export type OrdemGarantia = "vencimento" | "entregue_recente";

/** Dias "vencida" em que o selo ainda fica vermelho; depois, cinza discreto. */
export const DIAS_VENCIDA_VERMELHO = 7;

export interface OSParaGarantia {
  id: string;
  numero_os?: string | null;
  tempo_garantia?: number | null;
  data_saida?: string | null;
  data_caixa?: string | null;
}

export interface DataEntrega {
  /** AAAA-MM-DD (calendário de Brasília). */
  dia: string;
  fonte: FonteDataEntrega;
  /** true quando NÃO veio da data_saida (fallback). */
  estimada: boolean;
}

export interface GarantiaCalculada {
  /** Prazo em dias (> 0). */
  prazo: number;
  entrega: DataEntrega | null;
  /** AAAA-MM-DD; null quando não há data de entrega. */
  vencimento: string | null;
  /** vencimento − hoje (0 = vence hoje, negativo = vencida); null sem data. */
  diasRestantes: number | null;
  situacao: SituacaoGarantia;
  faixa: FaixaGarantia;
}

const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_DIA = 86_400_000;

function diaValido(dia: string | null | undefined): dia is string {
  if (!dia) return false;
  const m = DIA.exec(dia);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  // eslint-disable-next-line no-restricted-syntax -- aritmética de calendário em Date.UTC (meia-noite UTC), sem fuso envolvido
  return d.toISOString().slice(0, 10) === dia;
}

function instanteValido(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** dd/mm/aaaa a partir de AAAA-MM-DD (sem passar por Date: nada de fuso). */
export function diaParaTela(dia: string | null | undefined): string {
  if (!dia || !DIA.test(dia)) return "—";
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

/** Prazo válido (inteiro > 0) ou null: 0, nulo, negativo e lixo = sem garantia. */
export function prazoGarantiaValido(tempo: unknown): number | null {
  if (typeof tempo !== "number" || !Number.isFinite(tempo)) return null;
  const n = Math.floor(tempo);
  return n > 0 ? n : null;
}

/** AAAA-MM-DD + n dias (n pode ser negativo). */
export function somarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  // eslint-disable-next-line no-restricted-syntax -- aritmética de calendário em Date.UTC (meia-noite UTC), sem fuso envolvido
  return new Date(Date.UTC(a, m - 1, d) + n * MS_DIA).toISOString().slice(0, 10);
}

/** b − a em dias de calendário (AAAA-MM-DD). */
export function diferencaDias(a: string, b: string): number {
  const [a1, m1, d1] = a.split("-").map(Number);
  const [a2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / MS_DIA);
}

/** "Hoje" no calendário de Brasília, independente do fuso do aparelho. */
export function hojeBrasilia(agora: Date = new Date()): string {
  return dataBrasiliaISO(agora);
}

/**
 * Dia da entrega. Ordem: data_saida → data_caixa ("data no caixa", gravada na
 * entrega) → última mudança para "entregue" no histórico da OS (os_audit_log,
 * instante UTC real). Sem nenhuma: null (a tela não inventa data).
 */
export function diaEntregaDaOS(
  os: Pick<OSParaGarantia, "data_saida" | "data_caixa">,
  instanteHistorico?: string | null,
): DataEntrega | null {
  const saida = instanteValido(os.data_saida);
  const caixa = diaValido(os.data_caixa) ? os.data_caixa : null;
  if (saida) {
    // eslint-disable-next-line no-restricted-syntax -- dia UTC de propósito: comparado com a data_caixa (formato "sem fuso")
    const diaUTC = saida.toISOString().slice(0, 10);
    if (caixa && caixa === diaUTC) return { dia: caixa, fonte: "data_saida", estimada: false };
    return { dia: dataBrasiliaISO(saida), fonte: "data_saida", estimada: false };
  }
  if (caixa) return { dia: caixa, fonte: "data_caixa", estimada: true };
  const hist = instanteValido(instanteHistorico);
  if (hist) return { dia: dataBrasiliaISO(hist), fonte: "historico", estimada: true };
  return null;
}

export function faixaDaGarantia(diasRestantes: number | null): FaixaGarantia {
  if (diasRestantes === null) return "neutra";
  if (diasRestantes > 15) return "verde";
  if (diasRestantes > 7) return "amarelo";
  if (diasRestantes > 0) return "laranja";
  if (diasRestantes >= -DIAS_VENCIDA_VERMELHO) return "vermelho";
  return "cinza";
}

/** null = OS sem garantia (tempo_garantia nulo/0/negativo): sem contador. */
export function calcularGarantiaOS(
  os: OSParaGarantia,
  hoje: string,
  instanteHistorico?: string | null,
): GarantiaCalculada | null {
  const prazo = prazoGarantiaValido(os.tempo_garantia);
  if (prazo === null) return null;
  const entrega = diaEntregaDaOS(os, instanteHistorico);
  if (!entrega) {
    return { prazo, entrega: null, vencimento: null, diasRestantes: null, situacao: "sem_data", faixa: "neutra" };
  }
  const vencimento = somarDias(entrega.dia, prazo);
  const diasRestantes = diferencaDias(hoje, vencimento);
  const situacao: SituacaoGarantia = diasRestantes > 0 ? "ativa" : diasRestantes === 0 ? "vence_hoje" : "vencida";
  return { prazo, entrega, vencimento, diasRestantes, situacao, faixa: faixaDaGarantia(diasRestantes) };
}

/** Texto do contador como chave de tradução + número (o texto nunca depende só da cor). */
export type TextoContador =
  | { chave: "faltam"; count: number }
  | { chave: "venceHoje" }
  | { chave: "venceu"; count: number }
  | { chave: "encerrada"; data: string }
  | { chave: "semData" };

export function textoContador(g: GarantiaCalculada): TextoContador {
  if (g.diasRestantes === null || !g.vencimento) return { chave: "semData" };
  if (g.diasRestantes > 0) return { chave: "faltam", count: g.diasRestantes };
  if (g.diasRestantes === 0) return { chave: "venceHoje" };
  if (g.diasRestantes >= -DIAS_VENCIDA_VERMELHO) return { chave: "venceu", count: -g.diasRestantes };
  return { chave: "encerrada", data: g.vencimento };
}

/** A OS entra no filtro? "sem_data" fica no fim de "Todas ativas" (não dá para dizer que acabou). */
export function passaNoFiltro(g: GarantiaCalculada, filtro: FiltroGarantia): boolean {
  const d = g.diasRestantes;
  switch (filtro) {
    case "ativas":
      return d === null || d >= 0;
    case "ate7":
      return d !== null && d >= 0 && d <= 7;
    case "ate30":
      return d !== null && d >= 0 && d <= 30;
    case "encerradas":
      return d !== null && d < 0;
  }
}

export interface ItemGarantia<T extends OSParaGarantia = OSParaGarantia> {
  os: T;
  garantia: GarantiaCalculada;
}

export function contarPorFiltro(itens: readonly ItemGarantia[]): Record<FiltroGarantia, number> {
  const c: Record<FiltroGarantia, number> = { ativas: 0, ate7: 0, ate30: 0, encerradas: 0 };
  for (const it of itens) {
    for (const f of Object.keys(c) as FiltroGarantia[]) if (passaNoFiltro(it.garantia, f)) c[f]++;
  }
  return c;
}

const numeroOS = (n: string | null | undefined): number => {
  const dig = (n ?? "").replace(/\D/g, "");
  return dig ? Number(dig) : 0;
};

/**
 * "vencimento": mais perto de hoje primeiro — nas ativas, a que vence primeiro;
 * nas encerradas, a que acabou de vencer. "entregue_recente": entrega mais nova
 * primeiro. Sem data sempre no fim. Desempate: nº da OS maior primeiro.
 */
export function ordenarGarantias<T extends OSParaGarantia>(itens: readonly ItemGarantia<T>[], ordem: OrdemGarantia): ItemGarantia<T>[] {
  const chave = (it: ItemGarantia<T>): number | null => {
    const g = it.garantia;
    if (g.diasRestantes === null || !g.entrega) return null;
    return ordem === "vencimento" ? Math.abs(g.diasRestantes) : -diferencaDias("2000-01-01", g.entrega.dia);
  };
  return [...itens].sort((a, b) => {
    const ka = chave(a);
    const kb = chave(b);
    if (ka === null && kb !== null) return 1;
    if (kb === null && ka !== null) return -1;
    if (ka !== null && kb !== null && ka !== kb) return ka - kb;
    return numeroOS(b.os.numero_os) - numeroOS(a.os.numero_os);
  });
}

// ── Filtros da consulta (PostgREST) ──────────────────────────────────────────
// Corte de cada prazo g: meia-noite UTC do dia (hoje − g). Como Brasília está
// atrás do UTC, uma data_saida antes desse corte cai no dia (hoje − g − 1) ou
// antes em QUALQUER leitura (UTC ou Brasília) → certamente vencida. Do corte em
// diante a OS PODE estar vigente (o cálculo exato é na tela). As duas consultas
// são complementares: nenhuma OS com data_saida fica de fora nem aparece duas vezes.

function corte(hoje: string, prazo: number): string {
  return `"${somarDias(hoje, -prazo)}T00:00:00Z"`;
}

const listaConhecidos = `(${PRAZOS_GARANTIA_CONHECIDOS.join(",")})`;

/** .or() da consulta das possivelmente vigentes (inclui data_saida nula). */
export function filtroOrVigentes(hoje: string): string {
  const partes = ["data_saida.is.null"];
  for (const g of PRAZOS_GARANTIA_CONHECIDOS) partes.push(`and(tempo_garantia.eq.${g},data_saida.gte.${corte(hoje, g)})`);
  partes.push(`and(tempo_garantia.not.in.${listaConhecidos},data_saida.gte.${corte(hoje, JANELA_PRAZO_DESCONHECIDO_DIAS)})`);
  return partes.join(",");
}

/** .or() da consulta das certamente vencidas (com data_saida). */
export function filtroOrEncerradas(hoje: string): string {
  const partes: string[] = [];
  for (const g of PRAZOS_GARANTIA_CONHECIDOS) partes.push(`and(tempo_garantia.eq.${g},data_saida.lt.${corte(hoje, g)})`);
  partes.push(`and(tempo_garantia.not.in.${listaConhecidos},data_saida.lt.${corte(hoje, JANELA_PRAZO_DESCONHECIDO_DIAS)})`);
  return partes.join(",");
}

// ── Histórico (fallback da data de entrega) ──────────────────────────────────

/** Linha de os_audit_log com status antes/depois já extraídos. */
export interface LinhaHistoricoEntrega {
  os_id: string;
  acao: string;
  created_at: string;
  status_antes: string | null;
}

/**
 * Última vez que cada OS PASSOU a "entregue": UPDATE vindo de outro status, ou
 * CREATE já como entregue. (A consulta já filtra dados_depois.status = entregue.)
 */
export function ultimaEntregaPorOS(linhas: readonly LinhaHistoricoEntrega[]): Record<string, string> {
  const r: Record<string, string> = {};
  for (const l of linhas) {
    const transicao = l.acao === "CREATE" || (l.acao === "UPDATE" && l.status_antes !== "entregue");
    if (!transicao || !instanteValido(l.created_at)) continue;
    const atual = r[l.os_id];
    if (!atual || new Date(l.created_at).getTime() > new Date(atual).getTime()) r[l.os_id] = l.created_at;
  }
  return r;
}

// ── Escopo de leitura (o MESMO de useOrdensServico.carregarOrdens) ───────────

export interface ContextoEscopoOS {
  isFuncionario: boolean;
  empresaFiltro: string | null;
  isFilial: boolean;
  isProprietario: boolean;
  mostrarOsFiliais: boolean;
  verTodasOS: boolean;
  funcionarioId: string | null;
}

export type FiltroLoja =
  | { tipo: "nenhum" }
  | { tipo: "so_empresa"; empresaId: string }
  | { tipo: "empresa_ou_sem"; empresaId: string }
  | { tipo: "so_sem_empresa" };

export interface EscopoOS {
  loja: FiltroLoja;
  /** Funcionário sem "ver todas as OS": só as dele. */
  funcionarioId: string | null;
}

export function escopoLeituraOS(c: ContextoEscopoOS): EscopoOS {
  let loja: FiltroLoja = { tipo: "nenhum" };
  if (!c.isFuncionario) {
    if (c.empresaFiltro) {
      loja = c.isFilial ? { tipo: "so_empresa", empresaId: c.empresaFiltro } : { tipo: "empresa_ou_sem", empresaId: c.empresaFiltro };
    } else if (c.isProprietario && !c.isFilial && !c.mostrarOsFiliais) {
      loja = { tipo: "so_sem_empresa" };
    }
  } else if (c.empresaFiltro) {
    loja = c.isFilial ? { tipo: "so_empresa", empresaId: c.empresaFiltro } : { tipo: "empresa_ou_sem", empresaId: c.empresaFiltro };
  }
  const funcionarioId = c.isFuncionario && !c.verTodasOS && c.funcionarioId ? c.funcionarioId : null;
  return { loja, funcionarioId };
}

/**
 * Junta o .or() da consulta com o filtro "esta loja OU sem loja" (que também é
 * um .or) numa expressão só — dois parâmetros `or` na mesma requisição não são
 * garantidos no PostgREST. Os outros tipos de loja viram .eq/.is na consulta.
 */
export function orComEscopoLoja(orBase: string, loja: FiltroLoja): string {
  if (loja.tipo !== "empresa_ou_sem") return orBase;
  return `and(or(empresa_id.eq.${loja.empresaId},empresa_id.is.null),or(${orBase}))`;
}
