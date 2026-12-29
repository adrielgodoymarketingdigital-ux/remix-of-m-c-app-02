import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { IcmsStItem } from "@/lib/fiscal/notaProdutosOS";
import { codigoErroItemFiscal, type DadosItemAvulso, type ErroItemFiscal } from "@/lib/fiscal/itemAvulsoFiscal";

/** Erro da gravação com o código da função SQL (o diálogo traduz). */
export class ErroDadosFiscaisItem extends Error {
  constructor(public readonly codigo: ErroItemFiscal) {
    super(codigo);
  }
}

/**
 * Fase 5B: grava os dados fiscais de UM item avulso da OS pela RPC
 * os_item_avulso_dados_fiscais (SECURITY INVOKER, só o dono, só aquele item).
 * Depois recarrega a OS da caixa fiscal e a aba de produtos.
 */
export function useDadosFiscaisItemAvulso(ordemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, dados }: { itemId: string; dados: DadosItemAvulso }): Promise<void> => {
      // RPC fora dos tipos gerados até regenerar types.ts.
      const { error } = await supabase.rpc("os_item_avulso_dados_fiscais" as never, {
        p_ordem_id: ordemId,
        p_item_id: itemId,
        p_dados: dados as unknown as Json,
      } as never);
      if (error) throw new ErroDadosFiscaisItem(codigoErroItemFiscal(error.message));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["nfse-os-avarias", ordemId] });
      void queryClient.invalidateQueries({ queryKey: ["nota-produtos-os", ordemId] });
    },
  });
}

/** Fase 6: grava o ICMS-ST informado para UM item da OS (avulso ou de estoque). Só o dono (RPC os_item_icms_st). */
export function useIcmsStItem(ordemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, dados }: { itemId: string; dados: IcmsStItem }): Promise<void> => {
      // RPC fora dos tipos gerados até regenerar types.ts.
      const { error } = await supabase.rpc("os_item_icms_st" as never, {
        p_ordem_id: ordemId,
        p_item_id: itemId,
        p_dados: dados as unknown as Json,
      } as never);
      if (error) throw new ErroDadosFiscaisItem(codigoErroItemFiscal(error.message));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["nfse-os-avarias", ordemId] });
      void queryClient.invalidateQueries({ queryKey: ["nota-produtos-os", ordemId] });
    },
  });
}

export interface PecaBusca {
  id: string;
  nome: string;
  ncm: string | null;
}

/** Busca de peças do cadastro do próprio dono por nome (até 20). termo null = não busca. */
export function useBuscaPecasCadastro(termo: string | null, habilitado: boolean) {
  return useQuery({
    queryKey: ["fiscal-busca-pecas", termo],
    enabled: habilitado && !!termo,
    staleTime: 30_000,
    queryFn: async (): Promise<PecaBusca[]> => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !termo) return [];
      const { data, error } = await supabase
        .from("pecas")
        .select("id, nome, ncm")
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .ilike("nome", `%${termo}%`)
        .order("nome")
        .limit(20);
      if (error) throw error;
      return (data ?? []) as PecaBusca[];
    },
  });
}
