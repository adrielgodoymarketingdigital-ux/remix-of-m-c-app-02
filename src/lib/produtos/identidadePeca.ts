/**
 * Identidade da peça/produto: "é a mesma peça que já está cadastrada?" (lógica pura).
 *
 * Identidade = nome normalizado (sem maiúscula, acento, pontuação nem espaço duplo) +
 * qualidade. A qualidade é o campo do cadastro ou, vazio, a que está escrita no nome:
 * "Tela iPhone 11 Premium" = "tela iphone 11" com qualidade "Premium", e é outra peça
 * que "Tela iPhone 11 Original".
 *
 * Níveis (do mais forte ao mais fraco):
 *   identica       nome, qualidade e código iguais: bloqueia o cadastro;
 *   mesma          nome e qualidade iguais, código vazio ou diferente: avisa;
 *   mesmo_codigo   código igual e nome (ou qualidade) diferente: avisa;
 *   parecida       nome muito parecido, com os MESMOS números e termos de modelo: aviso leve.
 *
 * Só compara itens da lista recebida (a loja já carregada); nunca altera nem mescla nada.
 */
import { normalizarCodigo, normalizarGtin, normalizarNome, similaridadeNomes, TAMANHO_MINIMO_CODIGO } from "../nfe/sugestaoVinculo.ts";

export type NivelDuplicidade = "identica" | "mesma" | "mesmo_codigo" | "parecida";

/** O que a comparação precisa saber de um item (cadastrado ou ainda sendo digitado). */
export interface ItemIdentificavel {
  id?: string;
  nome: string;
  qualidade?: string | null;
  sku?: string | null;
  codigo_barras?: string | null;
}

export interface Duplicidade<T> {
  item: T;
  nivel: NivelDuplicidade;
}

export const QUALIDADE_MAX = 40;
export const SIMILARIDADE_MINIMA_PECA = 0.85;
/** Sugestões do campo Qualidade (texto livre). São nomes do mercado: não se traduzem. */
export const QUALIDADES_SUGERIDAS = ["Original", "Original retirada", "Premium", "Primeira linha", "Nacional", "Paralela", "OLED", "Incell"] as const;

/** Escritas diferentes da mesma qualidade. As de mais palavras vêm primeiro. */
const TERMOS_QUALIDADE: readonly (readonly [escrita: string, qualidade: string])[] = [
  ["original retirada", "original retirada"],
  ["retirada original", "original retirada"],
  ["primeira linha", "primeira linha"],
  ["1a linha", "primeira linha"],
  ["1 linha", "primeira linha"],
  ["segunda linha", "segunda linha"],
  ["2a linha", "segunda linha"],
  ["2 linha", "segunda linha"],
  ["hard oled", "hard oled"],
  ["soft oled", "soft oled"],
  ["in cell", "incell"],
  ["on cell", "oncell"],
  ["service pack", "service pack"],
  ...[
    "original", "retirada", "premium", "nacional", "importada", "china", "genuina", "compativel",
    "recondicionada", "oled", "amoled", "incell", "oncell", "tft", "lcd", "aaa",
  ].map((q) => [q, q] as const),
  ["importado", "importada"],
  ["genuino", "genuina"],
  ["paralela", "paralela"],
  ["paralelo", "paralela"],
  ["recondicionado", "recondicionada"],
  ["retirado", "retirada"],
];

/** Palavras que fazem de dois nomes quase iguais peças diferentes. */
const TERMOS_DE_MODELO = new Set(
  ("pro max plus mini ultra lite fe se neo note edge play power prime core go air fold flip fusion stylus duo zoom "
    + "frontal traseira traseiro superior inferior esquerda esquerdo direita direito interna interno externa externo "
    + "preta preto branca branco azul verde vermelha vermelho rosa roxa roxo lilas dourada dourado gold prata cinza grafite amarela amarelo "
    + "com sem aro").split(" "),
);

/** Nome comparável: "S21+" vira "s21 plus" e "iPhone11 ProMax" vira "iphone 11 pro max". */
export function nomeComparavel(nome: string): string {
  return normalizarNome(String(nome ?? "").replace(/([a-z0-9])\+(?=\s|$)/gi, "$1 plus "))
    .replace(/\b(iphone|ipad|redmi|galaxy|poco|moto)(\d)/g, "$1 $2")
    .replace(/\bpromax\b/g, "pro max");
}

/** Separa a qualidade escrita no nome: "tela iphone 11 premium" → ["tela iphone 11", "premium"]. */
function separarQualidade(nomeNormalizado: string): { base: string; qualidade: string } {
  let base = ` ${nomeNormalizado} `;
  const achadas = new Set<string>();
  for (const [escrita, qualidade] of TERMOS_QUALIDADE) {
    if (!base.includes(` ${escrita} `)) continue;
    achadas.add(qualidade);
    base = base.split(` ${escrita} `).join(" ");
  }
  return { base: base.replace(/\s+/g, " ").trim(), qualidade: [...achadas].sort().join(" ") };
}

export interface IdentidadePeca {
  nome: string;
  /** "" = não informada nem escrita no nome. */
  qualidade: string;
  codigos: ReadonlySet<string>;
  /** Números e termos de modelo, em ordem: têm de ser iguais para o aviso de "parecida". */
  distintivos: string;
}

const codigosDe = (item: ItemIdentificavel): Set<string> => {
  const codigos = new Set<string>();
  for (const bruto of [item.sku, item.codigo_barras]) {
    const codigo = normalizarGtin(bruto) ?? normalizarCodigo(bruto);
    if (codigo.length >= TAMANHO_MINIMO_CODIGO) codigos.add(codigo);
  }
  return codigos;
};

export function identidadePeca(item: ItemIdentificavel): IdentidadePeca {
  const doNome = separarQualidade(nomeComparavel(item.nome));
  const digitada = nomeComparavel(item.qualidade ?? "");
  // O campo manda; termo que não está na lista (marca, por exemplo) vale como foi digitado.
  const doCampo = digitada ? separarQualidade(digitada) : null;
  const qualidade = doCampo ? [doCampo.qualidade, doCampo.base].filter(Boolean).join(" ") : doNome.qualidade;
  // Só o nome da qualidade ("Premium"): sem base, o próprio nome é a identidade.
  const nome = doNome.base || nomeComparavel(item.nome);
  const distintivos = nome.split(" ").filter((t) => /\d/.test(t) || t.length === 1 || TERMOS_DE_MODELO.has(t)).sort().join(" ");
  return { nome, qualidade, codigos: codigosDe(item), distintivos };
}

export function compararPecas(a: IdentidadePeca, b: IdentidadePeca): NivelDuplicidade | null {
  if (!a.nome || !b.nome) return null;
  const mesmoCodigo = [...a.codigos].some((c) => b.codigos.has(c));
  if (a.nome === b.nome && a.qualidade === b.qualidade) return mesmoCodigo ? "identica" : "mesma";
  if (mesmoCodigo) return "mesmo_codigo";
  // Duas qualidades informadas e diferentes: são peças diferentes, sem aviso.
  if (a.qualidade && b.qualidade && a.qualidade !== b.qualidade) return null;
  if (a.distintivos !== b.distintivos) return null;
  return similaridadeNomes(a.nome, b.nome) >= SIMILARIDADE_MINIMA_PECA ? "parecida" : null;
}

export interface IndiceIdentidade<T> {
  entradas: { item: T; identidade: IdentidadePeca }[];
}

export function indexarIdentidades<T extends ItemIdentificavel>(itens: readonly T[]): IndiceIdentidade<T> {
  return { entradas: itens.map((item) => ({ item, identidade: identidadePeca(item) })) };
}

const FORCA: Record<NivelDuplicidade, number> = { identica: 0, mesma: 1, mesmo_codigo: 2, parecida: 3 };

/** Itens da lista que podem ser a mesma peça, do mais forte ao mais fraco (no máximo `limite`). */
export function procurarDuplicadas<T extends ItemIdentificavel>(
  alvo: ItemIdentificavel,
  indice: IndiceIdentidade<T>,
  { limite = 3 }: { limite?: number } = {},
): Duplicidade<T>[] {
  const identidade = identidadePeca(alvo);
  const achadas: Duplicidade<T>[] = [];
  for (const { item, identidade: outra } of indice.entradas) {
    if (alvo.id !== undefined && item.id === alvo.id) continue;
    const nivel = compararPecas(identidade, outra);
    if (nivel) achadas.push({ item, nivel });
  }
  return achadas.sort((a, b) => FORCA[a.nivel] - FORCA[b.nivel]).slice(0, limite);
}

/** Aviso forte (pede decisão antes de criar); "parecida" é só informativo. */
export const exigeDecisao = (d: Pick<Duplicidade<unknown>, "nivel">): boolean => d.nivel !== "parecida";

/** Idêntica não pode ser criada de novo: só usar a que já existe. */
export const bloqueiaCadastro = (d: Pick<Duplicidade<unknown>, "nivel">): boolean => d.nivel === "identica";

/**
 * Editar um item só pede decisão se o que o identifica mudou: salvar o preço de um
 * duplicado antigo continua como sempre foi.
 */
export function identidadeMudou(antes: ItemIdentificavel, depois: ItemIdentificavel): boolean {
  const a = identidadePeca(antes), d = identidadePeca(depois);
  return a.nome !== d.nome || a.qualidade !== d.qualidade || [...d.codigos].some((c) => !a.codigos.has(c));
}

/**
 * Filtro para a consulta de confirmação ao salvar (item criado em outra aba ou por outra
 * pessoa depois que a lista carregou). Traz candidatos a mais; quem decide é
 * procurarDuplicadas. Vogais, C e N viram "_" porque o banco compara com acento.
 */
export function padraoNomeParaBanco(nome: string): string | null {
  const palavras = separarQualidade(nomeComparavel(nome)).base.split(" ").filter((p) => p && p !== "plus");
  if (palavras.join("").length < 3) return null;
  return `%${palavras.map((p) => p.replace(/[aeioucn]/g, "_")).join("%")}%`;
}
