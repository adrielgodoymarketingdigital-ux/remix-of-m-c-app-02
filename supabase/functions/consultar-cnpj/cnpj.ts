// Validação de CNPJ (pura, sem rede). A mesma regra existe no navegador em
// src/lib/fiscal/cnpj.ts; os dois arquivos têm testes com os mesmos casos.

export const soDigitos = (v: unknown): string =>
  typeof v === "string" || typeof v === "number" ? String(v).replace(/\D/g, "") : "";

const digitoVerificador = (base: string): number => {
  // Pesos 2..9 repetidos, da direita para a esquerda (regra da Receita).
  let soma = 0;
  let peso = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += Number(base[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
};

/** 14 dígitos, não todos iguais, com os dois dígitos verificadores certos. */
export function cnpjValido(valor: unknown): boolean {
  const d = soDigitos(valor);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv1 = digitoVerificador(d.slice(0, 12));
  const dv2 = digitoVerificador(d.slice(0, 12) + dv1);
  return d.endsWith(`${dv1}${dv2}`);
}
