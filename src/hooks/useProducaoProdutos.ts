import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invocar } from "@/hooks/useNfse";
import type { ModeloNotaProdutos } from "@/lib/fiscal/notaProdutosOS";

/** Nota de produtos em PRODUÇÃO (Fiscal 8), como o dono vê. Nunca traz o CSC. */
export interface ProducaoProdutos {
  decisao: string;
  csc_salvo: boolean;
  csc_enviado: boolean;
  nfce_serie: string | null;
  nfce_proximo: number | null;
  nfe_serie: string | null;
  nfe_proximo: number | null;
}

export const CHAVE_PRODUCAO_PRODUTOS = ["fiscal-minha-producao-produtos"];

/**
 * Só roda com a loja em produção. Erro (ou SQL ainda não aplicado) = não liberada: a tela
 * mostra o texto de "ainda não liberada" e o servidor recusa de qualquer jeito.
 */
export function useProducaoProdutos(habilitado: boolean) {
  const queryClient = useQueryClient();
  const consulta = useQuery({
    queryKey: CHAVE_PRODUCAO_PRODUTOS,
    enabled: habilitado,
    retry: 1,
    queryFn: async (): Promise<ProducaoProdutos | null> => {
      const { data, error } = await supabase.rpc("fiscal_minha_producao_produtos");
      if (error) throw error;
      return (Array.isArray(data) ? data[0] : null) ?? null;
    },
  });

  const gravarNumeracao = useMutation({
    mutationFn: (p: { modelo: ModeloNotaProdutos; serie: string; proximo: string }) =>
      invocar("fiscal-produtos-numeracao", { modelo: p.modelo, serie: p.serie, proximo_numero: p.proximo, confirmar: true }, "Não foi possível gravar a numeração."),
    onSettled: () => queryClient.invalidateQueries({ queryKey: CHAVE_PRODUCAO_PRODUTOS }),
  });

  const dados = consulta.data ?? null;
  return { dados, liberada: habilitado && dados?.decisao === "liberada", carregando: consulta.isLoading, gravarNumeracao };
}
