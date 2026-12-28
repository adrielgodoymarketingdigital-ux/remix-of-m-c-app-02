// ÚNICO lugar que decide QUAL chave vai em /companies/{id}/certificates (enviar e
// ler o certificado), no sandbox e na produção.
//
// A Spedy disse (2026-12-17) que rotas /companies podem recusar a chave da
// empresa com 403 e exigir a da TITULAR. Para o certificado isso NÃO foi testado.
// Se der 403: troque CHAVE_DO_CERTIFICADO para "titular" e publique de novo as
// funções; nada mais muda.
//
// Só a CHAVE muda. O id na URL é sempre o da empresa da loja, lido do banco pelo
// usuário do token (nunca do corpo da requisição): com a chave da titular, é esse
// id que impede mexer na empresa errada.

export type EscolhaChave = "empresa" | "titular";

export const CHAVE_DO_CERTIFICADO: EscolhaChave = "empresa";

/** Chave a usar; "" se a escolhida não existir (quem chama recusa sem falar com o emissor). */
export function chaveParaCertificado(
  chaves: { empresa: string; titular: string },
  escolha: EscolhaChave = CHAVE_DO_CERTIFICADO,
): string {
  return escolha === "titular" ? chaves.titular : chaves.empresa;
}
