// Substitui @/hooks/useFuncionarioPermissoes: o teste escolhe dono ou funcionário.
export const permissoes = { isFuncionario: false, lojaUserId: null as string | null, podeSincronizarClientes: false };
export function useFuncionarioPermissoes() {
  return permissoes;
}
