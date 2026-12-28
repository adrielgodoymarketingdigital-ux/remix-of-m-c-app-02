import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { UsoNotasMes } from "@/lib/fiscal/usoNotas";

/**
 * Notas usadas no mês e limite da loja (RPC fiscal_meu_uso_v2, só do próprio
 * usuário). Só roda com o fiscal visível. Erro = sem aviso (o bloqueio de
 * verdade é do servidor).
 */
export function useUsoNotasFiscais(habilitado: boolean) {
  return useQuery({
    queryKey: ["fiscal-meu-uso"],
    enabled: habilitado,
    staleTime: 60_000,
    retry: 1,
    queryFn: async (): Promise<UsoNotasMes | null> => {
      const { data, error } = await supabase.rpc("fiscal_meu_uso_v2");
      if (error) throw error;
      const linha = Array.isArray(data) ? data[0] : null;
      if (!linha) return null;
      const semLimite = linha.sem_limite === true;
      return { usadas: Number(linha.usadas), limite: semLimite ? null : linha.limite, semLimite };
    },
  });
}
