import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CopiaNota } from "@/lib/fiscal/copiaNota";

/** Prefixo da chave: invalidado depois de consultar, emitir ou cancelar uma nota. */
export const CHAVE_COPIAS_NOTA = "notas-fiscais-arquivos";

/**
 * Cópias guardadas do XML/PDF da nota (RLS: só as da própria loja). null enquanto
 * carrega ou com erro: a tela fica como era, só com os arquivos antigos.
 */
export function useCopiasNota(nota: { id: string; status: string } | null, habilitado: boolean): CopiaNota[] | null {
  const comArquivos = nota?.status === "autorizada" || nota?.status === "cancelada";
  const consulta = useQuery({
    queryKey: [CHAVE_COPIAS_NOTA, nota?.id],
    enabled: habilitado && comArquivos,
    retry: 1,
    queryFn: async (): Promise<CopiaNota[]> => {
      const { data, error } = await supabase
        // Tabela fora dos tipos gerados do Supabase.
        .from("notas_fiscais_arquivos" as "notas_fiscais")
        .select("tipo,caminho" as string)
        .eq("nota_id" as "id", nota!.id);
      if (error) throw error;
      return (data as unknown as CopiaNota[] | null) ?? [];
    },
  });
  return consulta.isSuccess ? consulta.data : null;
}
