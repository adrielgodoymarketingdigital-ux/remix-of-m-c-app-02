import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { DecisaoProducao } from "@/lib/fiscal/painelAdminFiscal";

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
      const { data, error } = await supabase.rpc("fiscal_admin_estado_v2");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });

  const lojas = useQuery({
    queryKey: [CHAVE, "lojas"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_lojas_v2");
      if (error) throw error;
      return data ?? [];
    },
  });

  const uso = useQuery({
    queryKey: [CHAVE, "uso"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_uso_mes_v2", {});
      if (error) throw error;
      return data ?? [];
    },
  });

  const historico = useQuery({
    queryKey: [CHAVE, "historico"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_historico_v2");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Produção (D3). Leituras próprias: se falharem, o resto do painel continua.
  const producao = useQuery({
    queryKey: [CHAVE, "producao"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_producao_estado");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });

  const producaoLojas = useQuery({
    queryKey: [CHAVE, "producao-lojas"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_producao_lojas_v2");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Nota de produtos em produção (Fiscal 8). Leitura própria: se falhar, o resto do painel continua.
  const produtosProducao = useQuery({
    queryKey: [CHAVE, "produtos-producao"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_produtos_producao");
      if (error) throw error;
      return data ?? [];
    },
  });

  // Fiscal simples: fila de pedidos, plano e capacidade. Leituras próprias, como acima.
  const pedidos = useQuery({
    queryKey: [CHAVE, "pedidos"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_pedidos");
      if (error) throw error;
      return data ?? [];
    },
  });

  const planos = useQuery({
    queryKey: [CHAVE, "planos"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_planos");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });

  const capacidade = useQuery({
    queryKey: [CHAVE, "capacidade"],
    enabled: habilitado,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fiscal_admin_capacidade");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });

  const decidirPedido = useMutation({
    mutationFn: async (v: { pedidoId: string; servico: boolean; produtos: boolean; motivo: string | null }) => {
      const { error } = await supabase.rpc("fiscal_admin_decidir_pedido", {
        p_pedido_id: v.pedidoId,
        p_servico: v.servico,
        p_produtos: v.produtos,
        p_motivo: v.motivo,
      });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const definirAcessoPorPlano = useMutation({
    mutationFn: async (ligada: boolean) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_acesso_por_plano", { p_ligada: ligada });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  /** limite null = sem limite. */
  const definirLimitePlano = useMutation({
    mutationFn: async (v: { plano: "profissional" | "ultra"; limite: number | null }) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_limite_plano", { p_plano: v.plano, p_limite: v.limite });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const bloquearLoja = useMutation({
    mutationFn: async (v: { userId: string; bloqueada: boolean }) => {
      const { error } = await supabase.rpc("fiscal_admin_bloquear_loja", { p_user_id: v.userId, p_bloqueada: v.bloqueada });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const definirCapacidade = useMutation({
    mutationFn: async (v: { teto: number; externas: number; franquia: number }) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_capacidade", {
        p_teto_homologacao: v.teto,
        p_externas_homologacao: v.externas,
        p_franquia: v.franquia,
      });
      if (error) throw error;
    },
    onSettled: recarregar,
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

  /** Sem userId = o padrão de todas as lojas. Para tirar, salvar um número (ou vazio, na loja). */
  const definirSemLimite = useMutation({
    mutationFn: async (userId: string | null) => {
      const { error } = userId === null
        ? await supabase.rpc("fiscal_admin_definir_sem_limite_padrao")
        : await supabase.rpc("fiscal_admin_definir_sem_limite", { p_user_id: userId });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  /** Só desliga: a automática foi aposentada e o banco recusa ligar. */
  const desligarProducaoAutomatica = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fiscal_admin_definir_producao_automatica", { p_ligada: false });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const definirProducaoLoja = useMutation({
    mutationFn: async (v: { userId: string; decisao: DecisaoProducao }) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_producao_loja", { p_user_id: v.userId, p_decisao: v.decisao });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const definirProdutosProducao = useMutation({
    mutationFn: async (v: { userId: string; decisao: DecisaoProducao }) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_produtos_producao", { p_user_id: v.userId, p_decisao: v.decisao });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const definirVagas = useMutation({
    mutationFn: async (v: { teto: number; externas: number }) => {
      const { error } = await supabase.rpc("fiscal_admin_definir_vagas", { p_teto: v.teto, p_externas: v.externas });
      if (error) throw error;
    },
    onSettled: recarregar,
  });

  const devolverVaga = useMutation({
    mutationFn: async (v: { vagaId: string; confirmacao: string }) => {
      const { data, error } = await supabase.rpc("fiscal_admin_devolver_vaga", { p_vaga_id: v.vagaId, p_confirmacao: v.confirmacao });
      if (error) throw error;
      if (data !== true) throw new Error("Esta vaga não pode ser devolvida: a empresa já foi salva, está ativa ou a vaga já voltou.");
    },
    onSettled: recarregar,
  });

  return {
    estado, lojas, uso, historico, definirGlobal, liberarLoja, definirLimite, definirLimitePadrao, definirSemLimite,
    producao, producaoLojas, desligarProducaoAutomatica, definirProducaoLoja, definirVagas, devolverVaga,
    produtosProducao, definirProdutosProducao,
    pedidos, planos, capacidade, decidirPedido, definirAcessoPorPlano, definirLimitePlano, bloquearLoja, definirCapacidade,
  };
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
