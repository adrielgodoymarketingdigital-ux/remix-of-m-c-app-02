import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type MotivoSaida = "pediu_cancelamento" | "cartao_recusado" | "venceu_sem_pagar" | "voltou_depois";

export interface ResumoMensalAssinantes {
  mes: string;
  mes_em_andamento: boolean;
  novos_cadastros: number;
  novos_assinantes: number;
  reativacoes: number;
  renovacoes: number;
  novos_assinantes_detalhes: Array<{
    user_id: string;
    nome: string | null;
    email: string | null;
    celular: string | null;
    via: "pix" | "cartao";
    em: string;
  }>;
  sairam: number;
  sairam_por_motivo: Record<MotivoSaida, number>;
  sairam_detalhes: Array<{
    user_id: string;
    nome: string | null;
    email: string | null;
    celular: string | null;
    plano_tipo: string;
    plano_nome: string;
    motivo: MotivoSaida;
    venceu_em: string;
    voltou_em: string | null;
  }>;
  /** Só no mês em andamento; null nos meses fechados. */
  em_carencia: number | null;
  vencem_ate_fim_do_mes: number | null;
}

/** A Edge Function publicada ainda não conhece o resumo do mês (deploy pendente). */
export class FuncaoDesatualizadaError extends Error {
  constructor() {
    super("A função admin-financeiro publicada ainda não tem o resumo por mês. Publique a versão nova da Edge Function.");
    this.name = "FuncaoDesatualizadaError";
  }
}

/** Resumo de entradas e saídas de assinantes de um mês ("AAAA-MM"). */
export function useResumoMensalAssinantes(mes: string) {
  return useQuery({
    queryKey: ["admin-financeiro", "resumo-mes", mes],
    queryFn: async (): Promise<ResumoMensalAssinantes> => {
      const { data, error } = await supabase.functions.invoke("admin-financeiro", {
        body: { resumo_mes: mes },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      // A versão antiga ignora o body e devolve o painel inteiro, sem estes campos.
      if (typeof data?.novos_cadastros !== "number" || data?.mes !== mes) throw new FuncaoDesatualizadaError();
      return data as ResumoMensalAssinantes;
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
