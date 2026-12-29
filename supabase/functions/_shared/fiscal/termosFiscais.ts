// Termos de responsabilidade fiscal (Parte D, fase D4): ÚNICO lugar do texto e
// da versão. Usado pela Edge Function fiscal-termos-aceitar e pela tela
// (src/lib/fiscal/termos.ts reexporta daqui). Sem APIs do Deno: roda nos dois.
//
// Para trocar o texto: mude TEXTO e VERSAO juntos. O hash
// (SHA-256 do texto) muda sozinho e todo dono precisa aceitar de novo.

export const VERSAO_TERMOS_FISCAIS = "v2-2027-01";

export const TEXTO_TERMOS_FISCAIS =
  "TERMOS DE RESPONSABILIDADE FISCAL DO MECAPP\n\n" +
  "1. Os dados são seus. Declaro que os dados fiscais informados (CNPJ, regime tributário, atividade, município, série, numeração e certificado digital) são da minha empresa, estão corretos e são de minha responsabilidade. Vou mantê-los atualizados.\n\n" +
  "2. As notas são minhas. Entendo que as notas fiscais são emitidas em nome da minha empresa, que em produção elas têm validade legal e geram obrigações tributárias, e que sou eu quem responde pelo conteúdo, pelos valores e pelos impostos de cada nota. Vou conferir cada nota antes de emitir.\n\n" +
  "3. O MecApp é ferramenta, não contabilidade. O MecApp facilita a emissão por meio de um provedor de emissão de notas, mas não presta assessoria contábil ou jurídica e não garante que a regra tributária se aplique ao meu caso. Dúvidas sobre alíquotas, códigos fiscais, retenções ou enquadramento devem ser levadas ao meu contador.\n\n" +
  "4. Certificado digital. O certificado digital e a senha são meus e eu respondo pelo uso. O MecApp não guarda o arquivo do certificado nem a senha: eles são enviados ao provedor de emissão no momento do cadastro. Se o certificado vencer, preciso enviar um novo para continuar emitindo.\n\n" +
  "5. Cancelamento e correção. Cancelar ou corrigir uma nota tem prazo e regras definidos pela prefeitura e pela legislação. É minha responsabilidade cancelar dentro do prazo e verificar se o cancelamento foi aceito.\n\n" +
  "6. Guarda dos documentos. A guarda dos XMLs e dos PDFs das notas é obrigação minha. O provedor de emissão pode deixar de manter os arquivos depois do encerramento da conta, então devo baixar e guardar uma cópia.\n\n" +
  "7. Ambiente de teste. Notas emitidas em ambiente de teste não têm valor fiscal e não substituem a nota real.\n\n" +
  "8. Suspensão. O MecApp pode suspender a emissão se houver suspeita de uso indevido, dados inconsistentes ou risco para outros usuários, e eu posso deixar de usar o recurso quando quiser, sem prejuízo das notas já emitidas.\n\n" +
  "9. Nota de produtos (NFC-e e NF-e). Quando eu emitir nota de produtos, os dados fiscais de cada item e da loja (NCM, CFOP, CSOSN, origem, PIS/COFINS, substituição tributária (ICMS-ST), série, numeração e CSC) são de minha responsabilidade, definidos e conferidos com o meu contador, inclusive os perfis fiscais que eu confirmar no sistema. O MecApp não é contabilidade e não escolhe esses dados por mim. O cancelamento segue o prazo e as regras da Sefaz do meu estado.";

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
