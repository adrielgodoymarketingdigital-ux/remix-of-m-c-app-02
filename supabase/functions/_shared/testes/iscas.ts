// Textos-isca (FICTÍCIOS) e o detector do teste de log. O detector procura cada isca
// crua e também em base64, hexadecimal, codificada em URL e só com os dígitos.
export const ISCAS = {
  nome: "Isca Nomeclara Silveira",
  documento: "529.982.247-25",
  descricao: "Isca troca de conector azul",
  senha: "IscaSenha#4417",
  pfx: "ISCA-CONTEUDO-PFX-0001",
  chaveTeste: "isca-chave-empresa-teste-01",
  chaveReal: "isca-chave-empresa-real-02",
  chaveTitularTeste: "isca-chave-titular-teste-03",
  chaveTitularProd: "isca-chave-titular-prod-04",
  /** Nome dentro do certificado de pfxFake: acha o .pfx de verdade impresso em qualquer formato. */
  certificado: "EMPRESA FICTICIA",
  csc: "ISCACSC0123456789ABCDEF",
} as const;

const hex = (t: string) => Array.from(new TextEncoder().encode(t)).map((b) => b.toString(16).padStart(2, "0")).join("");
/** Base64 nos 3 alinhamentos possíveis, sem as pontas que dependem dos vizinhos. */
const base64 = (t: string) => [0, 1, 2].map((n) => btoa("x".repeat(n) + t).slice(n === 0 ? 0 : 4, -4));

/** Nomes das iscas que aparecem no texto. [] = nada vazou. */
export function iscasEm(texto: string): string[] {
  const baixo = texto.toLowerCase();
  return Object.entries(ISCAS).filter(([, v]) => {
    const formas = [v, encodeURIComponent(v), hex(v), JSON.stringify(v).slice(1, -1), ...base64(v)];
    const digitos = v.replace(/\D/g, "");
    if (digitos.length >= 11) formas.push(digitos);
    return formas.some((f) => baixo.includes(f.toLowerCase()));
  }).map(([k]) => k);
}
