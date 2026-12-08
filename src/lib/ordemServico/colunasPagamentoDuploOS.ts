/**
 * Leitura das colunas do pagamento em duas formas da OS
 * (ordens_servico.segunda_forma_pagamento / valor_segunda_forma) sem quebrar
 * o front publicado ANTES da migration: a consulta vai com as colunas; se o
 * banco responder que elas não existem (42703 no SELECT, PGRST204 no cache),
 * refaz sem elas e lembra disso até a página recarregar. Sem as colunas, toda
 * OS é de uma forma só — exatamente o comportamento de antes.
 */

import type { Database } from "@/integrations/supabase/types";

type LinhaOrdemServico = Database["public"]["Tables"]["ordens_servico"]["Row"];

/** Colunas novas (opcionais: ausentes antes da migration). */
export interface ColunasSegundaFormaOS {
  segunda_forma_pagamento?: string | null;
  valor_segunda_forma?: number | null;
}

/** Linha de OS com as colunas escolhidas + as da 2ª forma. */
export type LinhaOSComSegundaForma<K extends keyof LinhaOrdemServico> = Pick<LinhaOrdemServico, K> & ColunasSegundaFormaOS;

/** Sufixo para concatenar num select que já lista colunas. */
export const COLUNAS_SEGUNDA_FORMA_OS = ", segunda_forma_pagamento, valor_segunda_forma";

interface ErroBanco {
  code?: string | null;
  message?: string | null;
}

/** true quando o erro é "coluna da 2ª forma não existe" (migration ainda não aplicada). */
export function ehErroColunaSegundaFormaAusente(erro: ErroBanco | null | undefined): boolean {
  if (!erro) return false;
  if (erro.code !== "42703" && erro.code !== "PGRST204") return false;
  return /segunda_forma_pagamento|valor_segunda_forma/.test(erro.message ?? "");
}

let colunasAusentes = false;

/**
 * true quando uma leitura (ou gravação) já mostrou que as colunas não existem:
 * a tela esconde o "Dividir em duas formas" até a página recarregar.
 */
export function colunasSegundaFormaConhecidasAusentes(): boolean {
  return colunasAusentes;
}

/** Uma gravação recebeu o erro de coluna ausente: lembra disso como a leitura faz. */
export function marcarColunasSegundaFormaAusentes(): void {
  colunasAusentes = true;
}

export const MENSAGEM_SEGUNDA_FORMA_INDISPONIVEL =
  "A divisão em duas formas ainda não está disponível. Desligue \"Dividir em duas formas\" e salve de novo.";

/**
 * Gravação que mandou as colunas da 2ª forma num banco sem elas: devolve um
 * Error com a mensagem acima (e esconde a opção até recarregar). Qualquer outro
 * erro volta exatamente como veio.
 */
export function traduzirErroGravacaoSegundaFormaOS<E>(erro: E): E | Error {
  if (!ehErroColunaSegundaFormaAusente(erro as ErroBanco | null)) return erro;
  colunasAusentes = true;
  return new Error(MENSAGEM_SEGUNDA_FORMA_INDISPONIVEL);
}

/** Só para testes: volta ao estado inicial (colunas presumidas presentes). */
export function reiniciarDeteccaoColunasSegundaFormaOS(): void {
  colunasAusentes = false;
}

/**
 * Roda `executar` com o sufixo das colunas novas (ou "" quando já se sabe que
 * não existem). Qualquer outro erro volta como veio, para o chamador tratar
 * como sempre tratou.
 */
export async function consultarComSegundaFormaOS<Linha>(
  executar: (colunasExtras: string) => PromiseLike<{ data: unknown; error: ErroBanco | null }>,
): Promise<{ data: Linha[] | null; error: ErroBanco | null }> {
  // O select montado com o sufixo não tem tipo literal: o chamador diz o formato da linha.
  const tipar = (r: { data: unknown; error: ErroBanco | null }) => ({ data: r.data as Linha[] | null, error: r.error });
  if (colunasAusentes) return tipar(await executar(""));
  const comColunas = await executar(COLUNAS_SEGUNDA_FORMA_OS);
  if (!ehErroColunaSegundaFormaAusente(comColunas.error)) return tipar(comColunas);
  colunasAusentes = true;
  return tipar(await executar(""));
}
