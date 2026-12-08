/**
 * Leitura das OS com as colunas do saldo em duas formas
 * (ordens_servico.segunda_forma_pagamento / valor_segunda_forma, migration
 * 20261208120000) sem quebrar antes da migration: se o banco disser que elas
 * não existem, lê de novo sem elas — toda OS fica de uma forma só, como antes.
 * Sem cache entre chamadas: aplicada a migration, a próxima leitura já as traz.
 */
export const COLUNAS_SEGUNDA_FORMA_OS = ", segunda_forma_pagamento, valor_segunda_forma";

/** O erro fala das colunas da 2ª forma (42703 / PGRST204 chegam aqui só como mensagem)? */
export function ehErroColunasSegundaFormaOS(erro: unknown): boolean {
  const mensagem = erro instanceof Error ? erro.message : String(erro ?? "");
  return /segunda_forma_pagamento|valor_segunda_forma/.test(mensagem);
}

export async function buscarOSComSegundaForma<T>(
  selectBase: string,
  buscar: (select: string) => Promise<T[]>,
): Promise<T[]> {
  try {
    return await buscar(selectBase + COLUNAS_SEGUNDA_FORMA_OS);
  } catch (erro) {
    if (!ehErroColunasSegundaFormaOS(erro)) throw erro;
    return buscar(selectBase);
  }
}
