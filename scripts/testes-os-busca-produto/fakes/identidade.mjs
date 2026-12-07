export const identidade = { userId: "dono", empresaId: null, carregando: false, isFilial: false, isGerenteFilial: false };
export const useIdentidade = () => ({ ...identidade });
export const permissoes = { lojaUserId: "dono", podeSincronizarProdutos: false, isFuncionario: false };
export const useFuncionarioPermissoes = () => ({ ...permissoes });
export const useAssinatura = () => ({ podeCadastrarProduto: () => true, limites: { produtos_mes: 999 } });
