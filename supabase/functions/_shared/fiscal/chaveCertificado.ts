// ÚNICO lugar que decide QUAL chave vai em /companies/{id}/certificates (enviar e
// ler o certificado), no sandbox e na produção.
//
// A Spedy disse (2026-12-17) que rotas /companies podem recusar a chave da
// empresa com 403 e exigir a da TITULAR. Para o certificado isso NÃO foi testado.
// Por isso existe o plano B (comPlanoBDoCertificado): 403 com a chave da empresa é
// repetido UMA vez com a da titular. Se o 403 for sempre, troque CHAVE_DO_CERTIFICADO
// para "titular" e publique de novo as funções; nada mais muda.
//
// Só a CHAVE muda. O id na URL é sempre o da empresa da loja, lido do banco pelo
// usuário do token (nunca do corpo da requisição): com a chave da titular, é esse
// id que impede mexer na empresa errada.

import { ErroProvedor } from "./provedor.ts";

export type EscolhaChave = "empresa" | "titular";

export const CHAVE_DO_CERTIFICADO: EscolhaChave = "empresa";

/** Chave a usar; "" se a escolhida não existir (quem chama recusa sem falar com o emissor). */
export function chaveParaCertificado(
  chaves: { empresa: string; titular: string },
  escolha: EscolhaChave = CHAVE_DO_CERTIFICADO,
): string {
  return escolha === "titular" ? chaves.titular : chaves.empresa;
}

/** Único registro do plano B: sem chave, CNPJ nem nome. */
export const LOG_PLANO_B = "certificado: 403 com chave da empresa, repetido com chave do titular";

/**
 * Chama /companies/{id}/certificates com a chave escolhida. 403 (e só 403) com a chave
 * da empresa: repete UMA vez com a da titular. Recusa por 403 não teve efeito no
 * emissor, então repetir é seguro. Qualquer outro erro, o segundo 403 e a própria
 * titular (as duas chaves são a mesma) seguem como sempre.
 */
export async function comPlanoBDoCertificado<T>(
  chaves: { empresa: string; titular: string },
  chamar: (chave: string) => Promise<T>,
  log: (passo: string) => void = () => {},
): Promise<T> {
  const chave = chaveParaCertificado(chaves);
  try {
    return await chamar(chave);
  } catch (err) {
    if (!(err instanceof ErroProvedor) || err.status !== 403 || !chaves.titular.trim() || chave === chaves.titular) throw err;
    log(LOG_PLANO_B);
    return await chamar(chaves.titular);
  }
}
