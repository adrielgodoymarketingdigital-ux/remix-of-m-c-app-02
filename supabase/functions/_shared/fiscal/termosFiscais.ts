// Termos de responsabilidade fiscal (Parte D, fase D4): ÚNICO lugar do texto e
// da versão. Usado pela Edge Function fiscal-termos-aceitar e pela tela
// (src/lib/fiscal/termos.ts reexporta daqui). Sem APIs do Deno: roda nos dois.
//
// Para trocar pelo texto final do contador: mude TEXTO e VERSAO juntos. O hash
// (SHA-256 do texto) muda sozinho e todo dono precisa aceitar de novo.

export const VERSAO_TERMOS_FISCAIS = "v1-rascunho";

export const TEXTO_TERMOS_FISCAIS =
  "Declaro que os dados fiscais informados (regime, atividade, município, certificado) são da minha empresa e de minha responsabilidade. Entendo que as notas emitidas pelo MecApp têm validade legal, que devo conferir cada uma antes de emitir e que dúvidas tributárias devem ir ao meu contador. O MecApp é a ferramenta de emissão e não presta assessoria contábil.";

/** SHA-256 (hex minúsculo) do texto em UTF-8. Mesmo resultado no navegador e no Deno. */
export async function hashTermos(texto: string = TEXTO_TERMOS_FISCAIS): Promise<string> {
  const bytes = new TextEncoder().encode(texto);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface AceiteTermos {
  versao: string | null;
  hash_sha256: string | null;
  aceito_em?: string | null;
}

/** true só se o aceite é EXATAMENTE da versão e do texto atuais. Pura. */
export function aceiteVale(aceite: AceiteTermos | null | undefined, atual: { versao: string; hash: string }): boolean {
  return !!aceite && aceite.versao === atual.versao && aceite.hash_sha256 === atual.hash;
}
