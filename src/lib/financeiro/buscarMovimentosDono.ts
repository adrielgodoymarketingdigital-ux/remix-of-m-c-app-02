import { supabase } from "@/integrations/supabase/client";
import type { LinhaResumoAplicacoes } from "@/lib/financeiro/movimentosDono";

export interface FiltroMovimentosDono {
  userId: string;
  empresaId: string | null;
  isFilial: boolean;
  dataInicio?: string;
  dataFim?: string;
}

export type ResultadoMovimentosDono =
  | { status: "ok"; linhas: LinhaResumoAplicacoes[] }
  /** A migration 20270108120000 ainda não foi aplicada: a função não existe. */
  | { status: "indisponivel" }
  | { status: "erro" };

/** PGRST202 = PostgREST não achou a função; 42883 = o Postgres não achou. */
const FUNCAO_AUSENTE = ["PGRST202", "42883"];

/** Totais por mês dos movimentos do dono (fn_aplicacoes_resumo). Nunca lança. */
export async function buscarMovimentosDono(f: FiltroMovimentosDono): Promise<ResultadoMovimentosDono> {
  const { data, error } = await supabase.rpc("fn_aplicacoes_resumo", {
    p_user_id: f.userId,
    p_empresa_id: f.empresaId as string,
    p_is_filial: f.isFilial,
    ...(f.dataInicio ? { p_data_inicio: f.dataInicio } : {}),
    ...(f.dataFim ? { p_data_fim: f.dataFim } : {}),
  });
  if (!error) return { status: "ok", linhas: (data ?? []) as LinhaResumoAplicacoes[] };
  if (FUNCAO_AUSENTE.includes(error.code)) return { status: "indisponivel" };
  console.error("Erro ao carregar os movimentos do dono:", error);
  return { status: "erro" };
}
