import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useIdentidade } from "@/hooks/useResolvedUserId";
import { buscarMovimentosDono, type ResultadoMovimentosDono } from "@/lib/financeiro/buscarMovimentosDono";
import { montarResumoAplicacoes, type MovimentoDono, type NaturezaMovimento } from "@/lib/financeiro/movimentosDono";

/** Movimento já gravado, aberto para edição. */
export type MovimentoGravado = MovimentoDono & { id: string };

export type StatusAplicacoes = "carregando" | ResultadoMovimentosDono["status"];

/** Painel "Aplicações" do Extrato. `ativo` = quem está vendo pode (dono/admin). */
export function useAplicacoes(ativo: boolean) {
  const { userId, empresaId, isFilial, carregando: identidadeCarregando } = useIdentidade();
  const [resultado, setResultado] = useState<ResultadoMovimentosDono | null>(null);
  const requisicao = useRef(0);

  const carregar = useCallback(async () => {
    if (!ativo || identidadeCarregando || !userId) return;
    const atual = ++requisicao.current;
    const novo = await buscarMovimentosDono({ userId, empresaId, isFilial });
    if (atual === requisicao.current) setResultado(novo);
  }, [ativo, identidadeCarregando, userId, empresaId, isFilial]);

  useEffect(() => {
    // Trocou de loja: não deixa o saldo da anterior na tela.
    setResultado(null);
    void carregar();
  }, [carregar]);

  const resumo = useMemo(
    () => montarResumoAplicacoes(resultado?.status === "ok" ? resultado.linhas : []),
    [resultado],
  );

  /** Já há rendimento que cruza esse período? Só alimenta um aviso: na falha, não avisa. */
  const temRendimentoNoPeriodo = useCallback(async (inicio: string, fim: string, ignorarId?: string): Promise<boolean> => {
    if (!userId) return false;
    let consulta = supabase
      .from("extrato_lancamentos_manuais")
      .select("id")
      .eq("user_id", userId)
      .eq("natureza", "rendimento")
      .lte("periodo_inicio", fim)
      .gte("periodo_fim", inicio);
    if (ignorarId) consulta = consulta.neq("id", ignorarId);
    if (empresaId) consulta = isFilial ? consulta.eq("empresa_id", empresaId) : consulta.or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
    const { data, error } = await consulta.limit(1);
    if (error) console.error("Erro ao conferir rendimento repetido:", error);
    return (data ?? []).length > 0;
  }, [userId, empresaId, isFilial]);

  const buscarMovimento = useCallback(async (id: string): Promise<MovimentoGravado | null> => {
    const { data, error } = await supabase
      .from("extrato_lancamentos_manuais")
      .select("id, natureza, valor, data, motivo, conta_no_saldo, periodo_inicio, periodo_fim")
      .eq("id", id)
      .maybeSingle();
    if (error || !data?.natureza) {
      if (error) console.error("Erro ao abrir o movimento:", error);
      return null;
    }
    return {
      id: data.id,
      natureza: data.natureza as NaturezaMovimento,
      valor: Number(data.valor),
      data: data.data,
      motivo: data.motivo ?? "",
      contaNoSaldo: data.conta_no_saldo,
      periodo: data.periodo_inicio && data.periodo_fim ? { inicio: data.periodo_inicio, fim: data.periodo_fim } : null,
    };
  }, []);

  const status: StatusAplicacoes = resultado?.status ?? "carregando";
  return { status, resumo, carregar, temRendimentoNoPeriodo, buscarMovimento };
}
