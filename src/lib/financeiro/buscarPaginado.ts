/**
 * O Supabase devolve no máximo 1000 linhas por consulta e corta o resto sem
 * avisar. Estes ajudantes trazem todas, página por página, ou lançam o erro.
 *
 * A consulta precisa ter uma ordem estável (terminar em `.order("id")`): sem
 * isso o banco pode repetir ou pular linhas entre uma página e outra.
 * Arquivo sem imports: roda direto no Deno/Node.
 */
export const LINHAS_POR_PAGINA = 1000;

/** Nº de OS por consulta em `.in("os_numero", ...)`: a lista vai na URL, que tem limite de tamanho. */
export const OS_POR_CONSULTA = 200;

interface RespostaPagina<T> {
  data: T[] | null;
  error: unknown;
}

interface ConsultaPaginavel<T> {
  range(de: number, ate: number): PromiseLike<RespostaPagina<T>>;
}

export async function buscarTodasAsLinhas<T>(consulta: ConsultaPaginavel<T>): Promise<T[]> {
  const linhas: T[] = [];
  for (;;) {
    // Uma página por vez: o mesmo objeto de consulta é reaproveitado, só muda o intervalo.
    const { data, error } = await consulta.range(linhas.length, linhas.length + LINHAS_POR_PAGINA - 1);
    if (error) throw error;
    const pagina = data ?? [];
    for (const linha of pagina) linhas.push(linha);
    if (pagina.length < LINHAS_POR_PAGINA) return linhas;
  }
}

export function emLotes<T>(itens: readonly T[], tamanho: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}
