import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { type DadosPrazoCancelamento, type SituacaoPrazo, situacaoPrazo } from "@/lib/fiscal/prazoCancelamento";

/**
 * Prazo da nota enquanto o diálogo de cancelar está aberto. A hora é a do servidor, relida a
 * cada 30 s. Erro ou SQL ainda não aplicado = null: fica só o aviso genérico.
 */
export function usePrazoCancelamento(notaId: string | undefined, aberto: boolean): SituacaoPrazo | null {
  const { data } = useQuery({
    queryKey: ["prazo-cancelamento", notaId],
    enabled: aberto && !!notaId,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 30_000,
    queryFn: async (): Promise<DadosPrazoCancelamento | null> => {
      const { data: linhas, error } = await supabase.rpc("fiscal_prazo_cancelamento", { p_nota_id: notaId as string });
      return error ? null : linhas?.[0] ?? null;
    },
  });
  return aberto ? situacaoPrazo(data) : null;
}
