import { origemArquivoNota } from "./copiaNota.ts";
import {
  type AbaNotas, type NotaEntrada, type NotaSaida, passaDoLimite, type PlanoZip, planejarZipEntrada, planejarZipSaida,
} from "./listaNotas.ts";

/**
 * Regras puras da seleção de notas em /notas-fiscais. Sem React, sem rede e sem imports "@/"
 * (testado com node --test em scripts/testes-notas-fiscais/).
 *
 * A seleção guarda a NOTA, e não só o id: uma nota marcada em dezembro continua exportável
 * depois de mudar o período para novembro, sem nenhuma leitura nova no banco.
 */
export type Selecao<T> = ReadonlyMap<string, T>;
export type MotivoSemXml = "processando" | "nao_autorizada" | "sem_copia" | "sem_xml";
type Bloqueio<T> = (nota: T) => MotivoSemXml | null;

/** Por que a nota não pode ser marcada. null = tem o XML e pode. */
export function bloqueioSaida(n: NotaSaida): MotivoSemXml | null {
  if (n.status === "processando") return "processando";
  if (n.status !== "autorizada" && n.status !== "cancelada") return "nao_autorizada";
  return origemArquivoNota(n, n.copias, "xml") ? null : "sem_copia";
}

export const bloqueioEntrada = (n: NotaEntrada): MotivoSemXml | null => (n.xml_path ? null : "sem_xml");

/** Marca ou desmarca uma ou várias. Nota sem XML nunca entra. */
export function marcar<T extends { id: string }>(selecao: Selecao<T>, notas: T[], ligar: boolean, bloqueio: Bloqueio<T>): Selecao<T> {
  const nova = new Map(selecao);
  for (const n of notas) {
    if (!ligar) nova.delete(n.id);
    else if (!bloqueio(n)) nova.set(n.id, n);
  }
  return nova;
}

export interface SituacaoSelecao {
  /** Caixa do cabeçalho. */
  pagina: boolean | "indeterminate";
  /** Notas da página com XML; 0 = caixa do cabeçalho desligada. */
  selecionaveisPagina: number;
  /** Notas do filtro inteiro com XML e sem XML. */
  selecionaveisFiltro: number;
  bloqueadasFiltro: number;
  /** "oferecer": página toda marcada e há mais notas no filtro; "completo": o filtro todo está marcado. */
  filtro: "oferecer" | "completo" | null;
}

export function situacaoSelecao<T extends { id: string }>(selecao: Selecao<T>, pagina: T[], filtradas: T[], bloqueio: Bloqueio<T>): SituacaoSelecao {
  const daPagina = pagina.filter((n) => !bloqueio(n));
  const doFiltro = filtradas.filter((n) => !bloqueio(n));
  const marcadasPagina = daPagina.filter((n) => selecao.has(n.id)).length;
  const paginaCheia = marcadasPagina === daPagina.length;
  const haMais = doFiltro.length > daPagina.length;
  return {
    pagina: marcadasPagina === 0 ? false : paginaCheia ? true : "indeterminate",
    selecionaveisPagina: daPagina.length,
    selecionaveisFiltro: doFiltro.length,
    bloqueadasFiltro: filtradas.length - doFiltro.length,
    filtro: !haMais || !paginaCheia ? null : doFiltro.every((n) => selecao.has(n.id)) ? "completo" : "oferecer",
  };
}

/** Troca a nota guardada pela versão que a tela acabou de ler (ex.: cópia guardada agora). */
export function comDadosAtuais<T extends { id: string }>(selecao: Selecao<T>, lidas: T[]): T[] {
  const atuais = new Map(lidas.map((n) => [n.id, n]));
  return [...selecao.values()].map((n) => atuais.get(n.id) ?? n);
}

// ── Uma seleção por aba, só da loja aberta ──────────────────────────────────

export interface SelecoesNotas {
  loja: string;
  saida: Selecao<NotaSaida>;
  entrada: Selecao<NotaEntrada>;
}

export const selecoesVazias = (loja: string): SelecoesNotas => ({ loja, saida: new Map(), entrada: new Map() });

/** Trocou de loja, filial ou usuário: as duas seleções zeram. */
export const selecoesDaLoja = (s: SelecoesNotas, loja: string): SelecoesNotas => (s.loja === loja ? s : selecoesVazias(loja));

// ── Exportação ──────────────────────────────────────────────────────────────

export interface PacoteZip {
  nome: string;
  plano: PlanoZip;
  /** Só na Saída. */
  teste?: boolean;
}
export type Exportacao<T> =
  | { tipo: "nada" }
  /** Uma nota só: o XML vai direto, sem ZIP. */
  | { tipo: "xml"; nota: T }
  | { tipo: "zip"; pacotes: PacoteZip[] };

/** notas-saida-selecao-2026-12-30.zip; de teste: notas-saida-teste-selecao-2026-12-30.zip. */
export const nomeZipSelecao = (aba: AbaNotas, hoje: string, teste = false): string => `notas-${aba}${teste ? "-teste" : ""}-selecao-${hoje}.zip`;

/** Notas reais e de teste nunca vão no mesmo ZIP. */
export function planejarSelecaoSaida(notas: NotaSaida[], hoje: string): Exportacao<NotaSaida> {
  if (notas.length === 0) return { tipo: "nada" };
  if (notas.length === 1 && !bloqueioSaida(notas[0])) return { tipo: "xml", nota: notas[0] };
  const pacotes = [false, true].flatMap((teste): PacoteZip[] => {
    const grupo = notas.filter((n) => (n.ambiente !== "producao") === teste);
    return grupo.length === 0 ? [] : [{ nome: nomeZipSelecao("saida", hoje, teste), plano: planejarZipSaida(grupo, false), teste }];
  });
  return { tipo: "zip", pacotes };
}

/** Aqui a cancelada vai: a pessoa a marcou. No ZIP do período continuam indo só as concluídas. */
export function planejarSelecaoEntrada(notas: NotaEntrada[], hoje: string): Exportacao<NotaEntrada> {
  if (notas.length === 0) return { tipo: "nada" };
  if (notas.length === 1 && !bloqueioEntrada(notas[0])) return { tipo: "xml", nota: notas[0] };
  return { tipo: "zip", pacotes: [{ nome: nomeZipSelecao("entrada", hoje), plano: planejarZipEntrada(notas, true) }] };
}

/** O limite é por ZIP, como no do período; um acima do limite segura todos. */
export const algumPassaDoLimite = (pacotes: PacoteZip[]): boolean => pacotes.some((p) => passaDoLimite(p.plano));
