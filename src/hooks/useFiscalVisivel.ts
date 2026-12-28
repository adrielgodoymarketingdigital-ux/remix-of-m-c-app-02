import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { fiscalVisivelPara } from "@/lib/fiscal/visibilidade";

/**
 * Liberação do fiscal para quem NÃO é admin (RPC fiscal_meu_acesso). Só roda
 * depois de saber que não é admin: para o admin nada muda (nenhuma chamada
 * nova, nenhuma dependência da migration). Erro = false (falha fechada).
 */
function useFiscalLiberado(habilitado: boolean) {
  return useQuery({
    queryKey: ["fiscal-meu-acesso"],
    enabled: habilitado,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.rpc("fiscal_meu_acesso");
      if (error) return false;
      return data === true;
    },
  });
}

/** Como useFiscalVisivel, mais o "ainda verificando" (para a rota não redirecionar antes da hora). */
export function useFiscalVisivelStatus(): { visivel: boolean; carregando: boolean } {
  const { data: isAdmin, isLoading } = useIsAdminMecApp();
  const naoAdmin = !isLoading && isAdmin !== true;
  const liberacao = useFiscalLiberado(naoAdmin);
  return {
    visivel: fiscalVisivelPara({ isAdmin: isAdmin === true, liberado: liberacao.data === true }),
    carregando: isLoading || (naoAdmin && liberacao.isLoading),
  };
}

/**
 * true só para quem pode ver o módulo fiscal: admin do MecApp, ou dono de loja
 * com o fiscal liberado (chave geral ou loja liberada). Tudo da etapa fiscal
 * depende disto: item de menu, tela Configurações › Fiscal e o bloco "Dados
 * fiscais" dos cadastros. Enquanto carrega devolve false, então nada fiscal
 * aparece nem entra em payload de gravação.
 *
 * A regra fica em src/lib/fiscal/visibilidade.ts, não aqui.
 */
export function useFiscalVisivel(): boolean {
  return useFiscalVisivelStatus().visivel;
}
