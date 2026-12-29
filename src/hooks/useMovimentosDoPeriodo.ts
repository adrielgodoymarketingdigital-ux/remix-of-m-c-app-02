import { useCallback } from "react";
import { usePodeVerMovimentosDono } from "@/hooks/usePodeVerMovimentosDono";
import { useIdentidade } from "@/hooks/useResolvedUserId";
import { buscarMovimentosDono } from "@/lib/financeiro/buscarMovimentosDono";
import { totalizarMovimentos, type TotaisMovimentos } from "@/lib/financeiro/movimentosDono";

export interface MovimentosDoPeriodo {
  /** null = nada a mostrar: sem movimento, sem permissão ou migration ainda não aplicada. */
  totais: TotaisMovimentos | null;
  falhou: boolean;
}

/** Totais dos movimentos do dono para os relatórios. Fora do faturamento e do lucro. */
export function useMovimentosDoPeriodo() {
  const podeVer = usePodeVerMovimentosDono();
  const { userId, empresaId, isFilial, carregando } = useIdentidade();

  return useCallback(async (filtro: { dataInicio?: string; dataFim?: string }): Promise<MovimentosDoPeriodo> => {
    if (!podeVer || carregando || !userId) return { totais: null, falhou: false };
    const r = await buscarMovimentosDono({ userId, empresaId, isFilial, ...filtro });
    return { totais: r.status === "ok" ? totalizarMovimentos(r.linhas) : null, falhou: r.status === "erro" };
  }, [podeVer, carregando, userId, empresaId, isFilial]);
}
