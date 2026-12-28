import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Painel de liberação do fiscal (admin do MecApp). Tudo pelas RPCs
 * fiscal_admin_* (o banco recusa quem não é admin). Nada aqui grava sozinho:
 * toda gravação nasce de um clique do admin.
 */
const CHAVE = "admin-fiscal-liberacao";

export function useAdminFiscalLiberacao(habilitado: boolean) {
  const qc = useQueryClient();
  const recarregar = () => qc.invalidateQueries({ queryKey: [CHAVE] });

  const estado = useQuery({
    queryKey: [CHAVE, "estado"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_estado");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });

  const lojas = useQuery({
    queryKey: [CHAVE, "lojas"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_lojas");
      if (error) throw error;
      return data ?? [];
    },
  });

  const uso = useQuery({
    queryKey: [CHAVE, "uso"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_uso_mes", {});
      if (error) throw error;
      return data ?? [];
    },
  });

  const historico = useQuery({
    queryKey: [CHAVE, "historico"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_historico");
      if (error) throw error;
      return data ?? [];
    },
  });

  const definirGlobal = useMutation({
    mutationFn: async (ligada: boolean) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_global", { p_ligada: ligada });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const liberarLoja = useMutation({
    mutationFn: async (v: { userId: string; liberada: boolean; observacao: string | null }) => {
      const { error } = await supabase.rpc("fiscal_admin_liberar_loja", {
        p_user_id: v.userId,
        p_liberada: v.liberada,
        p_observacao: v.observacao,
      });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const definirLimite = useMutation({
    mutationFn: async (v: { userId: string; limite: number | null }) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_limite", { p_user_id: v.userId, p_limite: v.limite });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const definirLimitePadrao = useMutation({
    mutationFn: async (limite: number) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_limite_padrao", { p_limite: limite });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  return { estado, lojas, uso, historico, definirGlobal, liberarLoja, definirLimite, definirLimitePadrao };
}

/** Busca de loja por e-mail ou nome (mín. 3 letras; o banco devolve no máximo 10, só id e nome). */
export function useBuscaLojaFiscal(texto: string, habilitado: boolean) {
  const t = texto.trim();
  return useQuery({
    queryKey: [CHAVE, "busca", t],
    enabled: habilitado && t.length >= 3,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_buscar_loja", { p_texto: t });
      if (error) throw error;
      return data ?? [];
    },
  });
}
