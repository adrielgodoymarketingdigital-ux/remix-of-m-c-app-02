// Dublê de @/hooks/useConsultaCnpj (sem rede).
export function useConsultaCnpj() {
  return {
    isPending: false,
    mutateAsync: async () => {
      throw new Error("sem rede nos testes");
    },
  };
}
