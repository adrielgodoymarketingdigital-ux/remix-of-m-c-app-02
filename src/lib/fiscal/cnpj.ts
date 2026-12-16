// Validação de CNPJ no navegador. Mesma regra de
// supabase/functions/consultar-cnpj/cnpj.ts (a Edge Function valida de novo).

export const soDigitosCnpj = (v: string | null | undefined): string => (v ?? "").replace(/\D/g, "");

const digitoVerificador = (base: string): number => {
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
export function cnpjValido(valor: string | null | undefined): boolean {
  const d = soDigitosCnpj(valor);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv1 = digitoVerificador(d.slice(0, 12));
  const dv2 = digitoVerificador(d.slice(0, 12) + dv1);
  return d.endsWith(`${dv1}${dv2}`);
}

/** 14 dígitos não repetidos: a mesma exigência de fiscal-empresa-criar (montarDados.ts). */
export const cnpjCom14Digitos = (valor: string | null | undefined): boolean => {
  const d = soDigitosCnpj(valor);
  return d.length === 14 && !/^(\d)\1{13}$/.test(d);
};

export function formatarCnpj(valor: string | null | undefined): string {
  const d = soDigitosCnpj(valor);
  if (d.length !== 14) return valor ?? "";
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}
