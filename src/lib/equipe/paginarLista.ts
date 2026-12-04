// Paginação da lista do Histórico de OS (Perfil de Desempenho do funcionário).
// Função pura, sem React, para ser testada com `deno test`.

export type TamanhoPagina = 20 | 50 | "todas";

export const TAMANHOS_PAGINA: readonly TamanhoPagina[] = [20, 50, "todas"];

export interface PaginaLista<T> {
  /** Itens da página atual. */
  itens: T[];
  /** Página efetiva (1-based), já trazida para dentro do intervalo válido. */
  pagina: number;
  /** Total de páginas; nunca menor que 1, mesmo com a lista vazia. */
  totalPaginas: number;
  totalItens: number;
  /** Posição (1-based) do primeiro item da página; 0 com a lista vazia. */
  inicio: number;
  /** Posição (1-based) do último item da página; 0 com a lista vazia. */
  fim: number;
}

/**
 * Recorta `lista` na página pedida. Página fora do intervalo (ex.: estava na
 * página 3 e um filtro deixou só 1 página) é trazida para a mais próxima válida.
 */
export function paginarLista<T>(
  lista: readonly T[],
  pagina: number,
  tamanho: TamanhoPagina,
): PaginaLista<T> {
  const totalItens = lista.length;
  const porPagina = tamanho === "todas" ? Math.max(totalItens, 1) : tamanho;
  const totalPaginas = Math.max(1, Math.ceil(totalItens / porPagina));
  const paginaNumero = Number.isFinite(pagina) ? Math.trunc(pagina) : 1;
  const paginaEfetiva = Math.min(Math.max(paginaNumero, 1), totalPaginas);
  const deslocamento = (paginaEfetiva - 1) * porPagina;
  const itens = lista.slice(deslocamento, deslocamento + porPagina);
  return {
    itens,
    pagina: paginaEfetiva,
    totalPaginas,
    totalItens,
    inicio: itens.length > 0 ? deslocamento + 1 : 0,
    fim: deslocamento + itens.length,
  };
}
