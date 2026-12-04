import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { withRetry } from "@/lib/supabase-retry";
import {
  GrupoCompatibilidadeComModelos,
  GrupoCompatibilidadeLoja,
  GrupoCompatibilidadePelicula,
} from "@/types/compatibilidade-pelicula";
import {
  TipoCompatibilidade,
  ehErroColunaTipoAusente,
  filtrarPorTipo,
  tipoDoGrupo,
} from "@/lib/compatibilidade/compatibilidade";
import {
  interpretarRespostaGruposLoja,
  mensagemErroLoja,
  unirGruposOficiaisELoja,
  validarMarcaModelo,
  validarNomeGrupo,
} from "@/lib/compatibilidade/compatibilidadeLoja";

const TABELA_GRUPOS = "grupos_compatibilidade_pelicula";
// Modelos embutidos no grupo: uma requisição só e sem o teto de 1000 linhas do
// PostgREST na lista plana de modelos (películas + vidros passam de 1000).
const SELECT_GRUPOS = "*, modelos:grupo_compatibilidade_modelos(*)";

/** Mensagem para o admin quando a aba Vidros é usada antes da migration da coluna tipo. */
const MSG_SEM_COLUNA_TIPO = "A compatibilidade de vidros ainda não foi ativada no banco (falta a migration da coluna tipo).";

async function carregarGruposComModelos(tipo: TipoCompatibilidade): Promise<GrupoCompatibilidadeComModelos[]> {
  const comTipo = await supabase
    .from(TABELA_GRUPOS)
    .select(SELECT_GRUPOS)
    .eq("tipo", tipo)
    .order("criado_em", { ascending: false });

  let dados = comTipo.data;
  if (comTipo.error) {
    if (!ehErroColunaTipoAusente(comTipo.error)) throw comTipo.error;
    // Front publicado antes da migration: tudo o que existe é película; vidros ainda não tem dados.
    if (tipo === "vidro") return [];
    const semTipo = await supabase
      .from(TABELA_GRUPOS)
      .select(SELECT_GRUPOS)
      .order("criado_em", { ascending: false });
    if (semTipo.error) throw semTipo.error;
    dados = semTipo.data;
  }

  return (dados || []).map(({ modelos, ...grupo }) => ({
    ...grupo,
    tipo: tipoDoGrupo(grupo),
    modelos: modelos || [],
  }));
}

/**
 * Verifica se o usuário logado é admin do MecApp (user_roles.role = 'admin'), mesmo mecanismo das telas /admin/*.
 * enabled: false = não consulta (usa só o que já estiver no cache).
 */
export function useIsAdminMecApp(opcoes: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["is-admin-mecapp"],
    enabled: opcoes.enabled ?? true,
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return false;

      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();

      if (error) {
        console.error("Erro ao verificar admin:", error);
        return false;
      }

      return !!data;
    },
  });
}

// ── Compatibilidade da própria loja ─────────────────────────────────────────
const TABELA_GRUPOS_LOJA = "compatibilidade_grupos_loja";
const TABELA_MODELOS_LOJA = "compatibilidade_modelos_loja";
const SELECT_GRUPOS_LOJA = "*, modelos:compatibilidade_modelos_loja(*)";
const CHAVE_LOJA = "compatibilidade-loja";

export interface EstadoCompatibilidadeLoja {
  /** false = tabelas ainda não criadas no banco (front publicado antes do SQL): só oficiais. */
  disponivel: boolean;
  /** Todos os grupos da loja (películas e vidros), mais novos primeiro. */
  grupos: GrupoCompatibilidadeLoja[];
}

async function carregarGruposDaLoja(): Promise<EstadoCompatibilidadeLoja> {
  // A RLS já devolve só os da loja de quem está logado (dono ou funcionário ativo).
  // Antes do SQL: devolve "indisponível" em vez de erro (e sem as novas tentativas do withRetry).
  const resposta = await supabase
    .from(TABELA_GRUPOS_LOJA)
    .select(SELECT_GRUPOS_LOJA)
    .order("criado_em", { ascending: false });
  return interpretarRespostaGruposLoja(resposta);
}

/**
 * Grupos da própria loja (todos os tipos) + quem pode gravar. Só o dono grava
 * (o funcionário só lê; a RLS garante isso também).
 */
export function useCompatibilidadeLoja() {
  const { lojaUserId, isDonoLoja, carregando } = useFuncionarioPermissoes();

  const query = useQuery({
    queryKey: [CHAVE_LOJA, lojaUserId],
    enabled: !!lojaUserId,
    queryFn: () => withRetry(carregarGruposDaLoja, "useCompatibilidadeLoja"),
  });

  const disponivel = query.data?.disponivel ?? false;
  return {
    disponivel,
    grupos: query.data?.grupos ?? [],
    isLoading: carregando || query.isLoading,
    isError: query.isError,
    /** Dono da loja e tabelas já criadas: mostra "Adicionar compatibilidade". */
    podeEditar: !carregando && isDonoLoja && !!lojaUserId && disponivel,
  };
}

/**
 * Busca (películas ou vidros): oficiais (leitura para todo autenticado) + os da
 * própria loja, numa lista só; os da loja vêm com daLoja = true.
 * Falha nos dados da loja não derruba a tela: segue só com os oficiais.
 * Compatíveis de um modelo: encontrarCompativeis.
 */
export function useCompatibilidadePelicula(tipo: TipoCompatibilidade = "pelicula") {
  const oficiais = useQuery({
    queryKey: ["compatibilidade-pelicula", tipo],
    queryFn: () => withRetry(() => carregarGruposComModelos(tipo), "useCompatibilidadePelicula"),
  });
  const loja = useCompatibilidadeLoja();

  const data = useMemo(
    () => unirGruposOficiaisELoja(oficiais.data ?? [], filtrarPorTipo(loja.grupos, tipo)),
    [oficiais.data, loja.grupos, tipo],
  );

  return {
    data,
    isLoading: oficiais.isLoading,
    isError: oficiais.isError,
  };
}

/** CRUD da compatibilidade da própria loja (só o dono; a RLS recusa os demais). */
export function useCompatibilidadeLojaGestao() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { lojaUserId } = useFuncionarioPermissoes();

  const invalidar = () => queryClient.invalidateQueries({ queryKey: [CHAVE_LOJA] });
  const falhar = (error: { code?: string; message?: string; hint?: string | null }): never => {
    throw new Error(mensagemErroLoja(error) ?? error.message ?? "Erro desconhecido");
  };
  const avisarErro = (titulo: string) => (error: Error) => {
    toast({ title: titulo, description: error.message, variant: "destructive" });
  };

  const criarGrupo = useMutation({
    mutationFn: async ({ nome, tipo }: { nome: string; tipo: TipoCompatibilidade }) => {
      const validacao = validarNomeGrupo(nome);
      if (validacao.ok === false) throw new Error(validacao.erro);
      if (!lojaUserId) throw new Error("Não foi possível identificar a loja. Recarregue a página.");
      const { data, error } = await supabase
        .from(TABELA_GRUPOS_LOJA)
        .insert({ loja_user_id: lojaUserId, nome: validacao.valor, tipo })
        .select()
        .single();
      if (error) falhar(error);
      return data;
    },
    onSuccess: () => {
      invalidar();
      toast({ title: "Grupo criado!" });
    },
    onError: avisarErro("Erro ao criar grupo"),
  });

  const renomearGrupo = useMutation({
    mutationFn: async ({ id, nome }: { id: string; nome: string }) => {
      const validacao = validarNomeGrupo(nome);
      if (validacao.ok === false) throw new Error(validacao.erro);
      const { error } = await supabase.from(TABELA_GRUPOS_LOJA).update({ nome: validacao.valor }).eq("id", id);
      if (error) falhar(error);
    },
    onSuccess: () => {
      invalidar();
      toast({ title: "Grupo renomeado!" });
    },
    onError: avisarErro("Erro ao renomear grupo"),
  });

  const excluirGrupo = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from(TABELA_GRUPOS_LOJA).delete().eq("id", id);
      if (error) falhar(error);
    },
    onSuccess: () => {
      invalidar();
      toast({ title: "Grupo excluído." });
    },
    onError: avisarErro("Erro ao excluir grupo"),
  });

  const adicionarModelo = useMutation({
    mutationFn: async ({ grupoId, marca, modelo }: { grupoId: string; marca: string; modelo: string }) => {
      const validacao = validarMarcaModelo(marca, modelo);
      if (validacao.ok === false) throw new Error(validacao.erro);
      const { error } = await supabase
        .from(TABELA_MODELOS_LOJA)
        .insert({ grupo_id: grupoId, marca: validacao.marca, modelo: validacao.modelo });
      if (error) falhar(error);
    },
    onSuccess: () => invalidar(),
    onError: avisarErro("Erro ao adicionar modelo"),
  });

  const removerModelo = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from(TABELA_MODELOS_LOJA).delete().eq("id", id);
      if (error) falhar(error);
    },
    onSuccess: () => invalidar(),
    onError: avisarErro("Erro ao remover modelo"),
  });

  return { criarGrupo, renomearGrupo, excluirGrupo, adicionarModelo, removerModelo };
}

/** CRUD administrativo do tipo escolhido: escrita bloqueada pela RLS para quem não for admin do MecApp. */
export function useCompatibilidadePeliculaAdmin(tipo: TipoCompatibilidade = "pelicula") {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const query = useQuery({
    queryKey: ["compatibilidade-pelicula-admin", tipo],
    queryFn: () => withRetry(() => carregarGruposComModelos(tipo), "useCompatibilidadePeliculaAdmin"),
  });

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: ["compatibilidade-pelicula-admin"] });
    queryClient.invalidateQueries({ queryKey: ["compatibilidade-pelicula"] });
  };

  const criarGrupo = useMutation({
    mutationFn: async (nome: string): Promise<GrupoCompatibilidadePelicula> => {
      const { data: { user } } = await supabase.auth.getUser();

      const novo = { nome: nome.trim(), criado_por: user?.id ?? null };

      const comTipo = await supabase.from(TABELA_GRUPOS).insert({ ...novo, tipo }).select().single();
      if (!comTipo.error) return { ...comTipo.data, tipo: tipoDoGrupo(comTipo.data) };
      if (!ehErroColunaTipoAusente(comTipo.error)) throw comTipo.error;
      if (tipo === "vidro") throw new Error(MSG_SEM_COLUNA_TIPO);

      // Antes da migration: grupo de película sem a coluna (o DEFAULT marca 'pelicula' depois).
      const semTipo = await supabase.from(TABELA_GRUPOS).insert(novo).select().single();
      if (semTipo.error) throw semTipo.error;
      return { ...semTipo.data, tipo: "pelicula" };
    },
    onSuccess: () => {
      invalidar();
      toast({ title: "Grupo criado com sucesso!" });
    },
    onError: (error: Error) => {
      toast({ title: "Erro ao criar grupo", description: error.message, variant: "destructive" });
    },
  });

  const renomearGrupo = useMutation({
    mutationFn: async ({ id, nome }: { id: string; nome: string }) => {
      const { error } = await supabase
        .from("grupos_compatibilidade_pelicula")
        .update({ nome: nome.trim() })
        .eq("id", id);

      if (error) throw error;
    },
    onSuccess: () => {
      invalidar();
      toast({ title: "Grupo atualizado com sucesso!" });
    },
    onError: (error: Error) => {
      toast({ title: "Erro ao atualizar grupo", description: error.message, variant: "destructive" });
    },
  });

  const excluirGrupo = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("grupos_compatibilidade_pelicula")
        .delete()
        .eq("id", id);

      if (error) throw error;
    },
    onSuccess: () => {
      invalidar();
      toast({ title: "Grupo excluído com sucesso!" });
    },
    onError: (error: Error) => {
      toast({ title: "Erro ao excluir grupo", description: error.message, variant: "destructive" });
    },
  });

  const adicionarModelo = useMutation({
    mutationFn: async ({ grupoId, marca, modelo }: { grupoId: string; marca: string; modelo: string }) => {
      const { error } = await supabase
        .from("grupo_compatibilidade_modelos")
        .insert({ grupo_id: grupoId, marca, modelo });

      if (error) throw error;
    },
    onSuccess: () => {
      invalidar();
    },
    onError: (error: Error & { code?: string }) => {
      const mensagem = error.code === "23505"
        ? "Esse modelo já está neste grupo."
        : error.message;
      toast({ title: "Erro ao adicionar modelo", description: mensagem, variant: "destructive" });
    },
  });

  const removerModelo = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("grupo_compatibilidade_modelos")
        .delete()
        .eq("id", id);

      if (error) throw error;
    },
    onSuccess: () => {
      invalidar();
    },
    onError: (error: Error) => {
      toast({ title: "Erro ao remover modelo", description: error.message, variant: "destructive" });
    },
  });

  return {
    grupos: query.data || [],
    isLoading: query.isLoading,
    error: query.error,
    criarGrupo,
    renomearGrupo,
    excluirGrupo,
    adicionarModelo,
    removerModelo,
  };
}
