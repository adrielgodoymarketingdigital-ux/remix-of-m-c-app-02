/**
 * CPF/CNPJ para exibição nas impressões (OS, vendas, recibos). Só formata;
 * o valor gravado no banco não muda.
 *
 * Regra: tira tudo que não é dígito; 14 dígitos → 00.000.000/0000-00,
 * 11 dígitos → 000.000.000-00. Qualquer outro caso (vazio, tamanho estranho,
 * texto com letras) volta o texto original sem alterar — nunca inventa dígito
 * nem completa com zeros. Valor já formatado sai igual (idempotente).
 */
export function formatarDocumento(valor: string | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  const original = String(valor);
  // Letras no meio: não é um CPF/CNPJ puro (ex.: "isento", documento estrangeiro) → como veio.
  if (/[a-z]/i.test(original)) return original;
  const d = original.replace(/\D/g, "");
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return original;
}
