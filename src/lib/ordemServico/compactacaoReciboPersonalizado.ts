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
 *   4 = nível 3 + fotos menores, todas numa linha só (caixas de 28 a 34 mm);
 *   5 = nível 4 reduzido por inteiro (zoom) pelo fator de fatorZoom, nunca
 *       abaixo de PISO_ZOOM. Não tem cópia própria: parte da altura do nível 4 e
 *       só vale depois de CONFERIDO (confirmarZoom) com o recibo já reduzido.
 * Vale o PRIMEIRO nível cuja altura cabe em LIMITE_UMA_FOLHA_MM. O nível 4 só
 * entra quando nem o nível 3 cabe, e o 5 quando nem o 4 cabe: até o nível
 * anterior a decisão é a de sempre. Sem a medida do nível 4 (ausente ou
 * inválida), vale a decisão de sempre.
 *
 * Se nem o nível 5 servir (fator abaixo do piso, ou a conferência passou do
 * limite): volta ao nível 0 e o recibo sai em 2 folhas, com o
 * bloco final (termo de garantia + assinaturas) inteiro e, quando cabe junto,
 * levando o bloco anterior — para a folha 2 nunca ficar só com a garantia.
 *
 * Qualquer medida ausente ou inválida = recibo de sempre (nível 0, sem
 * agrupamento). Nunca se esconde conteúdo.
 */

/** Folha A4 com 8 mm de margem tem 281 mm; o Android ainda tira 2 × 4 mm (273). Margem de segurança: 270. */
export const LIMITE_UMA_FOLHA_MM = 270;

/** Último nível MEDIDO (uma cópia escondida por nível, de 0 até ele). */
export const NIVEL_MAXIMO_COMPACTACAO = 4;
export type NivelCompactacao = 0 | 1 | 2 | 3 | 4 | 5;
/** Último nível que só mexe em espaçamento e fonte (o recibo de antes do nível 4). */
export const ULTIMO_NIVEL_TEXTO = 3;
/** Nível das fotos menores: só quando nem o ULTIMO_NIVEL_TEXTO cabe. */
export const NIVEL_FOTOS_MENORES = 4;
/** Nível do zoom: o nível 4 reduzido por inteiro. */
export const NIVEL_ZOOM = 5;
/**
 * Menor redução aceita no zoom. 0,70 e não 0,60 (combinado antes): o texto de
 * 8 pt sai com 8 × 0,70 = 5,6 pt no papel; a 0,60 seriam 4,8 pt, ilegível.
 * Abaixo do piso não se reduz: o recibo sai em 2 folhas, como antes.
 */
export const PISO_ZOOM = 0.7;

/** Como o fim do recibo vai para a folha 2 quando nem compactado cabe. */
export type AgrupamentoFinal =
  | "nenhum" // recibo de sempre
  | "final" // termo + assinaturas inteiros, juntos
  | "anteriorEFinal"; // o bloco anterior + termo + assinaturas, juntos

export type MotivoCompactacao =
  | "cabe" // cabe sem compactar
  | "compactado" // cabe num dos níveis 1 a 4
  | "reduzido" // nível 5: o nível 4 reduzido (zoom) cabe
  | "duasFolhas" // nem o nível 5 serve
  | "medicaoInvalida" // alguma medida faltou ou não faz sentido
  | "finalMaiorQueFolha"; // termo + assinaturas sozinhos não cabem numa folha

export interface DecisaoCompactacao {
  nivel: NivelCompactacao;
  agrupamento: AgrupamentoFinal;
  motivo: MotivoCompactacao;
  /** Só no nível 5: a redução (PISO_ZOOM a 1, duas casas). */
  fator?: number;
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

  // Nem o nível 4 cabe: reduzido por inteiro, se o fator não passar do piso.
  const fator = fatorZoom(fotosMenores, limiteMm);
  if (fator !== null) return { nivel: NIVEL_ZOOM, agrupamento: "nenhum", motivo: "reduzido", fator };

  return decidirDuasFolhas(medidas, limiteMm);
}

/** Nem compactado nem reduzido cabe: 2 folhas, no nível 0, com o fim agrupado. */
function decidirDuasFolhas(medidas: MedidasCompactacao, limiteMm: number): DecisaoCompactacao {
  const final = medidas.alturaFinalMm;
  if (final === null) return { nivel: 0, agrupamento: "nenhum", motivo: "duasFolhas" }; // sem termo nem assinaturas: nada a proteger
  if (!valida(final)) return SEM_COMPACTACAO;
  if (final > limiteMm) return { nivel: 0, agrupamento: "nenhum", motivo: "finalMaiorQueFolha" };
  const comAnterior = medidas.alturaAnteriorEFinalMm;
  if (!valida(comAnterior) || comAnterior < final) return SEM_COMPACTACAO;
  return { nivel: 0, agrupamento: comAnterior <= limiteMm ? "anteriorEFinal" : "final", motivo: "duasFolhas" };
}

/**
 * Fator do zoom para a altura do nível 4: limite / altura, em centésimos e
 * SEMPRE arredondado para baixo, nunca acima de 1. null = não reduz (medida
 * inválida ou fator abaixo de PISO_ZOOM).
 */
export function fatorZoom(alturaMm: number | null | undefined, limiteMm: number = LIMITE_UMA_FOLHA_MM): number | null {
  if (!valida(alturaMm) || !valida(limiteMm)) return null;
  const fator = Math.min(1, Math.floor((limiteMm * 100) / alturaMm) / 100);
  if (!(fator >= PISO_ZOOM)) return null;
  return fator;
}

/** O fator é um zoom aceitável? (número entre PISO_ZOOM e 1) */
export function fatorValido(fator: number | null | undefined): fator is number {
  return typeof fator === "number" && Number.isFinite(fator) && fator >= PISO_ZOOM && fator <= 1;
}

/**
 * Conferência do nível 5: a cópia do nível 4 é reduzida pelo fator e medida DE
 * NOVO (alturaEmMm, pela largura da área). Só vale se a altura real, já
 * reduzida, couber no limite; senão (ou sem medida, ou navegador que não reduz)
 * o recibo sai em 2 folhas, como antes. Outras decisões passam sem mudar.
 */
export function confirmarZoom(
  decisao: DecisaoCompactacao,
  alturaReduzidaMm: number | null | undefined,
  medidas: MedidasCompactacao,
  limiteMm: number = LIMITE_UMA_FOLHA_MM,
): DecisaoCompactacao {
  if (decisao.nivel !== NIVEL_ZOOM) return decisao;
  if (fatorValido(decisao.fator) && valida(alturaReduzidaMm) && alturaReduzidaMm <= limiteMm) return decisao;
  return decidirDuasFolhas(medidas, limiteMm);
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
