/**
 * Quem vê o módulo fiscal (tela Configurações › Fiscal, menu e o bloco "Dados
 * fiscais" dos cadastros). ÚNICA regra: useFiscalVisivel só chama isto.
 *
 * Parte D (D1): admin do MecApp (user_roles.role = 'admin') SEMPRE; além dele,
 * o dono de loja liberado no banco — chave geral ligada OU loja liberada
 * (RPC fiscal_meu_acesso, migration 20261228120000; funcionário e gerente de
 * filial nunca). Chave geral nasce DESLIGADA.
 *
 * Isto é só visibilidade: quem decide de verdade são as Edge Functions fiscais
 * (autenticarDonoLiberado), que recusam com 403 mesmo que a tela apareça.
 */
export interface ContextoFiscal {
  isAdmin: boolean;
  /** fiscal_meu_acesso() === true. Ausente, carregando ou com erro = false. */
  liberado?: boolean;
}

export function fiscalVisivelPara(ctx: ContextoFiscal): boolean {
  return ctx.isAdmin === true || ctx.liberado === true;
}
