/**
 * CPF: só dígitos e validação dos dois dígitos verificadores. Pura (sem React):
 * testada com node --test em scripts/testes-perfil-cpf/.
 */
export function soDigitosCpf(valor: string | null | undefined): string {
  return String(valor ?? "").replace(/\D/g, "").slice(0, 11);
}

/** 11 dígitos, não todos iguais e com os dois verificadores corretos. */
export function cpfValido(valor: string | null | undefined): boolean {
  const bruto = String(valor ?? "").replace(/\D/g, "");
  if (bruto.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(bruto)) return false;
  const n = bruto.split("").map(Number);
  const digito = (ate: number): number => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += n[i] * (ate + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === n[9] && digito(10) === n[10];
}
