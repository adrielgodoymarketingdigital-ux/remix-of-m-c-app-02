import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { codigoErroSeparar, type ErroSepararPeca, type SeparacaoPeca } from "@/lib/ordemServico/separarPecaOS";

/** Erro da separação com o código da função SQL (o diálogo traduz). */
export class ErroSepararPecaOS extends Error {
  constructor(public readonly codigo: ErroSepararPeca) {
    super(codigo);
  }
}

/**
 * "Separar a peça" da OS para a NFS-e: chama os_separar_peca_servico (atômica,
 * idempotente, só o dono, recusa OS com NFS-e ativa). Nada de estoque.
 * Depois recarrega a OS da caixa da NFS-e e a nota.
 */
export function useSepararPecaOS(ordemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (separacoes: SeparacaoPeca[]): Promise<{ separadas: number; ja_separadas: number }> => {
      const { data, error } = await supabase.rpc("os_separar_peca_servico", {
        p_ordem_id: ordemId,
        p_separacoes: separacoes as unknown as Json,
      });
      if (error) throw new ErroSepararPecaOS(codigoErroSeparar(error.message));
      const r = (data ?? {}) as { separadas?: number; ja_separadas?: number };
      return { separadas: Number(r.separadas) || 0, ja_separadas: Number(r.ja_separadas) || 0 };
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["nfse-os-avarias", ordemId] });
      void queryClient.invalidateQueries({ queryKey: ["nfse-os", ordemId] });
      void queryClient.invalidateQueries({ queryKey: ["nfse-resumo-real", ordemId] });
    },
  });
}
