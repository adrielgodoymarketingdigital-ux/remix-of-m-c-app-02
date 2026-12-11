/**
 * HMAC do CPF — programa de indicação, fase 2 (trava de CPF).
 * O CPF nunca é guardado: só HMAC-SHA256(chave, "indicacao-cpf-v1|" + 11
 * dígitos), em hexadecimal minúsculo. A chave fica no segredo
 * INDICACAO_CPF_HMAC_KEY das Edge Functions (nunca no banco).
 *
 * Sem chave → ChaveCpfHmacAusenteError: quem chama decide cair em "sem
 * desconto". Nada aqui escreve log, e nenhuma mensagem de erro leva o CPF
 * ou a chave.
 *
 * Atenção: com a chave em mãos dá para testar todos os ~10⁹ CPFs, então a
 * proteção depende de a chave continuar secreta. Trocar a chave invalida
 * todos os HMACs já gravados (a trava deixa de casar CPFs antigos).
 */

export const NOME_CHAVE_CPF_HMAC = "INDICACAO_CPF_HMAC_KEY";
export const PREFIXO_CPF_HMAC = "indicacao-cpf-v1|";
export const TAMANHO_MINIMO_CHAVE = 32;

export class ChaveCpfHmacAusenteError extends Error {
  constructor() {
    super(`${NOME_CHAVE_CPF_HMAC} ausente ou curta (mínimo ${TAMANHO_MINIMO_CHAVE} caracteres).`);
    this.name = "ChaveCpfHmacAusenteError";
  }
}

export class CpfInvalidoParaHmacError extends Error {
  constructor() {
    super("CPF inválido para o HMAC: são necessários 11 dígitos.");
    this.name = "CpfInvalidoParaHmacError";
  }
}

/** Lê a chave do ambiente (vazia = ausente). O leitor é injetável para teste. */
export function lerChaveCpfHmac(
  ler: (nome: string) => string | undefined = (nome) => Deno.env.get(nome),
): string | null {
  const chave = ler(NOME_CHAVE_CPF_HMAC);
  return chave ? chave : null;
}

export async function calcularCpfHmac(cpf: string, chave: string | null | undefined): Promise<string> {
  if (typeof chave !== "string" || chave.length < TAMANHO_MINIMO_CHAVE) {
    throw new ChaveCpfHmacAusenteError();
  }
  const digitos = typeof cpf === "string" ? cpf.replace(/\D/g, "") : "";
  if (digitos.length !== 11) {
    throw new CpfInvalidoParaHmacError();
  }

  const codificador = new TextEncoder();
  const chaveCripto = await crypto.subtle.importKey(
    "raw",
    codificador.encode(chave),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const assinatura = await crypto.subtle.sign("HMAC", chaveCripto, codificador.encode(PREFIXO_CPF_HMAC + digitos));
  return Array.from(new Uint8Array(assinatura))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
