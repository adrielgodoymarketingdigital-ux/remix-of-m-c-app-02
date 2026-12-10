import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { interpretarResumo, type ResumoIndicacao } from "@/lib/indicacao/resumo";

export const CHAVE_QUERY_INDICACAO = ["indicacao", "meu-resumo"] as const;

/**
 * Resumo do programa de indicação do dono logado (RPC indicacao_meu_resumo):
 * código, total de indicados, ativos e faixa. A RPC cria o código na
 * primeira chamada e nunca devolve dados do indicado.
 */
export function useIndicacao() {
  return useQuery<ResumoIndicacao>({
    queryKey: CHAVE_QUERY_INDICACAO,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("indicacao_meu_resumo");
      if (error) throw error;
      return interpretarResumo(Array.isArray(data) ? data[0] : data);
    },
    staleTime: 60_000,
  });
}
