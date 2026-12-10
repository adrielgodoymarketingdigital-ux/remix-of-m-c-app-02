/**
 * Recibo A4 PERSONALIZADO da OS em uma folha: regra pura que escolhe quanto
 * compactar, a partir das alturas MEDIDAS do recibo (mm) em cada nível.
 * Sem import nenhum (testável no Deno).
 *
 * Níveis (cumulativos; o CSS de cada um está em cssReciboPersonalizado.ts):
 *   0 = recibo de sempre (HTML e CSS idênticos aos de antes);
 *   1 = menos espaçamento (fonte igual);
 *   2 = nível 1 + desenhos das avarias menores;
 *   3 = nível 2 + fonte um pouco menor (texto 8 pt, termo 7,5 pt);
 *   4 = nível 3 + fotos menores, todas numa linha só (caixas de 28 a 34 mm).
 * Vale o PRIMEIRO nível cuja altura cabe em LIMITE_UMA_FOLHA_MM. O nível 4 só
 * entra quando nem o nível 3 cabe: até o nível 3 a decisão é a de sempre.
 * Sem a medida do nível 4 (ausente ou inválida), vale a decisão de sempre.
 *
 * Se nem o nível 4 couber: volta ao nível 0 e o recibo sai em 2 folhas, com o
 * bloco final (termo de garantia + assinaturas) inteiro e, quando cabe junto,
 * levando o bloco anterior — para a folha 2 nunca ficar só com a garantia.
 *
 * Qualquer medida ausente ou inválida = recibo de sempre (nível 0, sem
 * agrupamento). Nunca se esconde conteúdo.
 */

/** Folha A4 com 8 mm de margem tem 281 mm; o Android ainda tira 2 × 4 mm (273). Margem de segurança: 270. */
export const LIMITE_UMA_FOLHA_MM = 270;

export const NIVEL_MAXIMO_COMPACTACAO = 4;
export type NivelCompactacao = 0 | 1 | 2 | 3 | 4;
/** Último nível que só mexe em espaçamento e fonte (o recibo de antes do nível 4). */
export const ULTIMO_NIVEL_TEXTO = 3;
/** Nível das fotos menores: só quando nem o ULTIMO_NIVEL_TEXTO cabe. */
export const NIVEL_FOTOS_MENORES = 4;

/** Como o fim do recibo vai para a folha 2 quando nem compactado cabe. */
export type AgrupamentoFinal =
  | "nenhum" // recibo de sempre
  | "final" // termo + assinaturas inteiros, juntos
  | "anteriorEFinal"; // o bloco anterior + termo + assinaturas, juntos

export type MotivoCompactacao =
  | "cabe" // cabe sem compactar
  | "compactado" // cabe num dos níveis 1 a 4
  | "duasFolhas" // nem o nível 4 cabe
  | "medicaoInvalida" // alguma medida faltou ou não faz sentido
  | "finalMaiorQueFolha"; // termo + assinaturas sozinhos não cabem numa folha

export interface DecisaoCompactacao {
  nivel: NivelCompactacao;
  agrupamento: AgrupamentoFinal;
  motivo: MotivoCompactacao;
}

export interface MedidasCompactacao {
  /** Altura total do recibo (mm) nos níveis 0, 1, 2, 3 e 4, nessa ordem. */
  alturasPorNivel: readonly (number | null | undefined)[];
  /** Do topo do termo (ou das assinaturas, sem termo) ao fim do recibo, no nível 0. null = não há bloco final. */
  alturaFinalMm: number | null | undefined;
  /** Do topo do bloco anterior ao bloco final até o fim do recibo, no nível 0. */
  alturaAnteriorEFinalMm: number | null | undefined;
}

/** O recibo de sempre. */
export const SEM_COMPACTACAO: DecisaoCompactacao = Object.freeze({ nivel: 0, agrupamento: "nenhum", motivo: "medicaoInvalida" }) as DecisaoCompactacao;

function valida(mm: number | null | undefined): mm is number {
  return typeof mm === "number" && Number.isFinite(mm) && mm > 0;
}

export function decidirCompactacao(medidas: MedidasCompactacao, limiteMm: number = LIMITE_UMA_FOLHA_MM): DecisaoCompactacao {
  const alturas = medidas.alturasPorNivel;
  if (alturas.length !== NIVEL_MAXIMO_COMPACTACAO + 1) return SEM_COMPACTACAO;
  for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) if (!valida(alturas[nivel])) return SEM_COMPACTACAO;

  for (let nivel = 0; nivel <= ULTIMO_NIVEL_TEXTO; nivel++) {
    if ((alturas[nivel] as number) <= limiteMm) {
      return { nivel: nivel as NivelCompactacao, agrupamento: "nenhum", motivo: nivel === 0 ? "cabe" : "compactado" };
    }
  }

  // Nem o nível 3 cabe: fotos menores, se a medida do nível 4 existir e couber.
  const fotosMenores = alturas[NIVEL_FOTOS_MENORES];
  if (valida(fotosMenores) && fotosMenores <= limiteMm) return { nivel: NIVEL_FOTOS_MENORES, agrupamento: "nenhum", motivo: "compactado" };

  // Nem o nível 4 cabe: 2 folhas, no nível 0.
  const final = medidas.alturaFinalMm;
  if (final === null) return { nivel: 0, agrupamento: "nenhum", motivo: "duasFolhas" }; // sem termo nem assinaturas: nada a proteger
  if (!valida(final)) return SEM_COMPACTACAO;
  if (final > limiteMm) return { nivel: 0, agrupamento: "nenhum", motivo: "finalMaiorQueFolha" };
  const comAnterior = medidas.alturaAnteriorEFinalMm;
  if (!valida(comAnterior) || comAnterior < final) return SEM_COMPACTACAO;
  return { nivel: 0, agrupamento: comAnterior <= limiteMm ? "anteriorEFinal" : "final", motivo: "duasFolhas" };
}

/** A decisão muda alguma coisa no recibo? (nível 0 sem agrupamento = recibo de sempre) */
export function decisaoMudaRecibo(decisao: DecisaoCompactacao | null | undefined): boolean {
  return !!decisao && (decisao.nivel > 0 || decisao.agrupamento !== "nenhum");
}

/**
 * Altura (mm) de uma cópia de medição. A escala px→mm vem da LARGURA DA ÁREA de
 * medição (que tem a largura útil da folha), nunca da largura do próprio recibo:
 * um recibo reduzido (zoom) encolhe na largura e na altura juntas, e dividir por
 * ele daria sempre a altura de antes da redução. null = medida impossível.
 */
export function alturaEmMm(recibo: { width: number; height: number }, larguraAreaPx: number, larguraAreaMm: number): number | null {
  if (!(recibo.width > 0) || !(larguraAreaPx > 0) || !(larguraAreaMm > 0)) return null;
  return recibo.height / (larguraAreaPx / larguraAreaMm);
}
