import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";

/**
 * ÚNICA regra de quem vê Notas fiscais (menu, rota e links antigos da importação de XML):
 * por enquanto, só o admin do MecApp. Para liberar aos lojistas, basta mudar esta função.
 * carregando: ainda verificando (para a rota não redirecionar o admin antes da hora).
 */
export function useNotasFiscaisVisivelStatus(): { visivel: boolean; carregando: boolean } {
  const { data: isAdmin, isLoading } = useIsAdminMecApp();
  return { visivel: isAdmin === true, carregando: isLoading };
}

/** Item "Notas fiscais" do menu. Enquanto carrega, false. */
export function useNotasFiscaisVisivel(): boolean {
  return useNotasFiscaisVisivelStatus().visivel;
}
