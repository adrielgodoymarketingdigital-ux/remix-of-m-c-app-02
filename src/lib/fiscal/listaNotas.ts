import { dataBrasiliaISO, limitesDiaBrasilia } from "../dataBrasilia.ts";
import { type CopiaNota, origemArquivoNota, type TipoArquivoNota } from "./copiaNota.ts";

/**
 * Regras puras da tela "Notas fiscais" (/notas-fiscais): abas, período, filtros, totais e o
 * que entra no ZIP do contador. Sem React, sem rede e sem imports "@/" (testado com
 * node --test em scripts/testes-notas-fiscais/).
 */

export const ROTA_NOTAS_FISCAIS = "/notas-fiscais";
export type AbaNotas = "saida" | "entrada";

/** Saída segue o Fiscal; Entrada, a importação de XML de compra. */
export function abasNotasVisiveis(ve: { saida: boolean; entrada: boolean }): AbaNotas[] {
  return (["saida", "entrada"] as const).filter((a) => ve[a]);
}

/** Aba aberta: a pedida na URL, se a pessoa a vê; senão a primeira que vê. null = nenhuma. */
export function abaNotasDaUrl(pedida: string | null, visiveis: AbaNotas[]): AbaNotas | null {
  return visiveis.find((a) => a === pedida) ?? visiveis[0] ?? null;
}

// ── Período ─────────────────────────────────────────────────────────────────

export type TipoPeriodo = "este_mes" | "mes_passado" | "personalizado";
export interface PeriodoNotas {
  tipo: TipoPeriodo;
  /** "AAAA-MM-DD"; só no personalizado. */
  inicio: string;
  fim: string;
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const mesInteiro = (ano: number, mes: number) => ({
  inicio: new Date(Date.UTC(ano, mes - 1, 1)).toISOString().slice(0, 10),
  fim: new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10),
});

/** Primeiro e último dia (calendário de Brasília). null = personalizado incompleto ou invertido. */
export function diasDoPeriodo(p: PeriodoNotas, hoje: string = dataBrasiliaISO()): { inicio: string; fim: string } | null {
  const [ano, mes] = hoje.split("-").map(Number);
  if (p.tipo === "este_mes") return mesInteiro(ano, mes);
  if (p.tipo === "mes_passado") return mesInteiro(ano, mes - 1);
  return DIA.test(p.inicio) && DIA.test(p.fim) && p.inicio <= p.fim ? { inicio: p.inicio, fim: p.fim } : null;
}

/** Limites do período como instantes, para .gte()/.lte() em timestamptz. */
export function instantesDoPeriodo(dias: { inicio: string; fim: string }): { de: string; ate: string } {
  return { de: limitesDiaBrasilia(dias.inicio).inicioISO, ate: limitesDiaBrasilia(dias.fim).fimISO };
}

// ── Notas ───────────────────────────────────────────────────────────────────

export type TipoNota = "nfse" | "nfce" | "nfe";
export type StatusNota = "processando" | "autorizada" | "rejeitada" | "cancelada" | "erro";
export const TIPOS_NOTA: TipoNota[] = ["nfse", "nfce", "nfe"];
export const STATUS_NOTA: StatusNota[] = ["autorizada", "cancelada", "processando", "rejeitada", "erro"];
export const NOME_TIPO: Record<TipoNota, string> = { nfse: "NFS-e", nfce: "NFC-e", nfe: "NF-e" };

export interface NotaSaida {
  id: string;
  tipo: TipoNota;
  numero: string | null;
  serie: string | null;
  status: StatusNota;
  ambiente: "homologacao" | "producao";
  origem: "os" | "venda";
  /** id da OS ou grupo_venda da venda. */
  origem_id: string;
  valor_total: number | null;
  created_at: string;
  xml_url: string | null;
  pdf_url: string | null;
  copias: CopiaNota[];
}

export type StatusEntrada = "concluida" | "cancelada";
export interface NotaEntrada {
  id: string;
  emitente_nome: string;
  emitente_cnpj: string;
  numero: string;
  serie: string;
  chave_acesso: string;
  data_emissao: string;
  valor_total_centavos: number;
  status: StatusEntrada;
  xml_path: string | null;
  itens: number;
}

/** Só nota autorizada ou cancelada tem arquivo para baixar. */
export const temArquivo = (n: Pick<NotaSaida, "status">): boolean => n.status === "autorizada" || n.status === "cancelada";

// ── Filtros ─────────────────────────────────────────────────────────────────

const soDigitos = (s: string) => s.replace(/\D/g, "");
const semZeros = (s: string) => s.replace(/^0+(?=.)/, "");
const simples = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** "123", "000123" e "00123" acham a nota 123. */
function numeroCasa(numero: string | null, busca: string): boolean {
  const d = soDigitos(busca);
  return d !== "" && semZeros(numero ?? "").includes(semZeros(d));
}

export interface FiltroSaida {
  /** Notas de teste (homologação) nunca se misturam com as que têm valor fiscal. */
  teste: boolean;
  tipo: TipoNota | "todos";
  status: StatusNota | "todos";
  busca: string;
}

export function filtrarSaida(notas: NotaSaida[], f: FiltroSaida): NotaSaida[] {
  return notas.filter((n) =>
    (n.ambiente !== "producao") === f.teste &&
    (f.tipo === "todos" || n.tipo === f.tipo) &&
    (f.status === "todos" || n.status === f.status) &&
    (f.busca.trim() === "" || numeroCasa(n.numero, f.busca)));
}

/** O que há no período: só reais, só de teste, as duas (a tela deixa escolher) ou nada. */
export function ambientesNoPeriodo(notas: NotaSaida[]): { reais: boolean; teste: boolean } {
  return { reais: notas.some((n) => n.ambiente === "producao"), teste: notas.some((n) => n.ambiente !== "producao") };
}

export interface FiltroEntrada {
  status: StatusEntrada | "todos";
  busca: string;
}

/** Menos que isto, um pedaço de número casaria com o meio de qualquer chave. */
const MINIMO_BUSCA_CHAVE = 10;

/** Busca por número, fornecedor (sem acento) ou chave de acesso (com ou sem espaços). */
export function filtrarEntrada(notas: NotaEntrada[], f: FiltroEntrada): NotaEntrada[] {
  const texto = simples(f.busca);
  const digitos = soDigitos(f.busca);
  const soNumero = /^[\d\s.\-/]+$/.test(texto);
  return notas.filter((n) =>
    (f.status === "todos" || n.status === f.status) &&
    (texto === "" ||
      simples(n.emitente_nome).includes(texto) ||
      (soNumero && numeroCasa(n.numero, f.busca)) ||
      (soNumero && digitos.length >= MINIMO_BUSCA_CHAVE && n.chave_acesso.includes(digitos))));
}

// ── Totais (em centavos; só informativo) ────────────────────────────────────

/** Soma só as AUTORIZADAS; a quantidade é a do filtro inteiro. */
export function totaisSaida(notas: NotaSaida[]): { quantidade: number; autorizadas: number; centavos: number } {
  const ok = notas.filter((n) => n.status === "autorizada");
  return {
    quantidade: notas.length,
    autorizadas: ok.length,
    centavos: ok.reduce((s, n) => s + Math.round(Number(n.valor_total ?? 0) * 100), 0),
  };
}

export function totaisEntrada(notas: NotaEntrada[]): { quantidade: number; centavos: number } {
  const ok = notas.filter((n) => n.status === "concluida");
  return { quantidade: ok.length, centavos: ok.reduce((s, n) => s + Number(n.valor_total_centavos), 0) };
}

// ── Paginação ───────────────────────────────────────────────────────────────

export const NOTAS_POR_PAGINA = 25;

export function paginar<T>(lista: T[], pagina: number, tamanho = NOTAS_POR_PAGINA): { itens: T[]; pagina: number; paginas: number } {
  const paginas = Math.max(1, Math.ceil(lista.length / tamanho));
  const p = Math.min(Math.max(1, pagina), paginas);
  return { itens: lista.slice((p - 1) * tamanho, p * tamanho), pagina: p, paginas };
}

// ── ZIP para o contador ─────────────────────────────────────────────────────

export const LIMITE_ARQUIVOS_ZIP = 500;
export const BUCKET_XML_COMPRA = "notas-compra-xml";

export interface ArquivoZip {
  nome: string;
  bucket: string;
  caminho: string;
}
export type MotivoFora = "sem_copia" | "sem_xml" | "falha";
export interface ForaDoZip {
  nome: string;
  motivo: MotivoFora;
}
export interface PlanoZip {
  arquivos: ArquivoZip[];
  /** Notas que deveriam ir mas não têm arquivo guardado. */
  fora: ForaDoZip[];
}

const limpo = (s: string | null) => (s ?? "").replace(/[^0-9A-Za-z]/g, "");

/**
 * "nfce-000123-001.xml": tipo, número e série. A NFS-e não tem a série gravada na nota: sai
 * só com o número. Nunca leva dado do cliente.
 */
export function nomeNoZip(n: Pick<NotaSaida, "id" | "tipo" | "numero" | "serie">, tipo: TipoArquivoNota): string {
  const numero = limpo(n.numero);
  const serie = limpo(n.serie);
  const base = numero ? `${numero.padStart(6, "0")}${serie && `-${serie.padStart(3, "0")}`}` : `sem-numero-${limpo(n.id).slice(0, 8)}`;
  return `${n.tipo}-${base}${tipo === "xml_cancelamento" ? "-cancelamento" : ""}.${tipo === "pdf" ? "pdf" : "xml"}`;
}

/** Dois arquivos nunca ficam com o mesmo nome (um apagaria o outro dentro do ZIP). */
function criarNomesUnicos(): (nome: string) => string {
  const usados = new Set<string>();
  return (nome) => {
    const [, base, ext] = /^(.*)(\.\w+)$/.exec(nome)!;
    let final = nome;
    for (let i = 2; usados.has(final); i++) final = `${base}-${i}${ext}`;
    usados.add(final);
    return final;
  };
}

/** Autorizadas e canceladas do filtro. A cancelada leva também o XML do cancelamento, se guardado. */
export function planejarZipSaida(notas: NotaSaida[], comPdf: boolean): PlanoZip {
  const plano: PlanoZip = { arquivos: [], fora: [] };
  const unico = criarNomesUnicos();
  for (const n of notas.filter(temArquivo)) {
    for (const tipo of ["xml", "xml_cancelamento", ...(comPdf ? ["pdf" as const] : [])] as TipoArquivoNota[]) {
      const origem = origemArquivoNota(n, n.copias, tipo);
      if (origem) plano.arquivos.push({ nome: unico(nomeNoZip(n, tipo)), ...origem });
      else if (tipo !== "xml_cancelamento") plano.fora.push({ nome: unico(nomeNoZip(n, tipo)), motivo: "sem_copia" });
    }
  }
  return plano;
}

/**
 * Concluídas do filtro; o nome é a chave de acesso. Com `comCanceladas` (notas escolhidas uma a
 * uma), a mesma chave pode vir duas vezes: importação cancelada e importada de novo.
 */
export function planejarZipEntrada(notas: NotaEntrada[], comCanceladas = false): PlanoZip {
  const plano: PlanoZip = { arquivos: [], fora: [] };
  const unico = criarNomesUnicos();
  for (const n of notas.filter((x) => comCanceladas || x.status === "concluida")) {
    const nome = unico(`${limpo(n.chave_acesso)}.xml`);
    if (n.xml_path) plano.arquivos.push({ nome, bucket: BUCKET_XML_COMPRA, caminho: n.xml_path });
    else plano.fora.push({ nome, motivo: "sem_xml" });
  }
  return plano;
}

export const passaDoLimite = (p: PlanoZip): boolean => p.arquivos.length > LIMITE_ARQUIVOS_ZIP;

/** notas-saida-2026-12.zip; período de vários meses: notas-saida-2026-10-a-2026-12.zip. */
export function nomeDoZip(aba: AbaNotas, dias: { inicio: string; fim: string }, teste = false): string {
  const [de, ate] = [dias.inicio.slice(0, 7), dias.fim.slice(0, 7)];
  return `notas-${aba}${teste ? "-teste" : ""}-${de}${de === ate ? "" : `-a-${ate}`}.zip`;
}
