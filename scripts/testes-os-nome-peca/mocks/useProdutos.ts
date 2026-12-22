// useProdutos falso: lista do cadastro vazia (o teste só olha os itens já na OS).
export function useProdutos() {
  return {
    items: [],
    loading: false,
    erroCarregamento: null,
    carregarTodos: async () => ({ status: "ignorado" as const }),
    criar: async () => true,
    criarProdutoComVariacoes: async () => true,
  };
}
