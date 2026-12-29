import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import type { PdvAoFechar } from "@/lib/fiscal/pdvNota";

export type ConfigFiscal = Tables<"fiscal_config">;

/** Campos que a tela envia; a Edge Function aceita só estes. */
export interface DadosConfigFiscal {
  regime_tributario: string | null;
  cnae: string | null;
  codigo_ibge_municipio: string | null;
  serie_nfse: string | null;
  serie_nfe: string | null;
  serie_nfce: string | null;
  nfse_codigo_tributacao_nacional: string | null;
  nfse_codigo_servico_municipal: string | null;
  nfse_codigo_nbs: string | null;
  nfse_item_lista_servico: string | null;
  /** Texto do campo (aceita vírgula); a Edge Function valida e grava numérico. */
  nfse_aliquota_simples: string | null;
  nfse_revisado_contador: boolean;
  /** Um dos ATIVIDADES_SIMPLES_NFSE (src/lib/fiscal/reformaTributaria.ts) ou null. */
  nfse_atividade_simples: string | null;
}

/** A chamada não chegou ao servidor (sem internet, por exemplo). */
export const MSG_SEM_CONEXAO = "Não foi possível falar com o servidor. Confira sua internet e tente de novo.";

/**
 * Lê { error, faltando } do corpo JSON de uma resposta não-2xx de Edge Function fiscal.
 * Nunca devolve a mensagem crua da biblioteca (em inglês): falha de rede vira
 * MSG_SEM_CONEXAO e o resto vira null (quem chama usa o texto padrão da ação).
 */
export async function corpoDoErroFiscal(error: unknown): Promise<{ mensagem: string | null; faltando?: string[] }> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = (await error.context.json()) as { error?: string; faltando?: unknown };
      const faltando = Array.isArray(body?.faltando) ? body.faltando.filter((f): f is string => typeof f === "string") : undefined;
      return { mensagem: body?.error ?? null, faltando };
    } catch {
      return { mensagem: null };
    }
  }
  return { mensagem: error instanceof FunctionsFetchError ? MSG_SEM_CONEXAO : null };
}

/** Extrai a mensagem de erro do corpo JSON de uma resposta não-2xx de Edge Function. */
async function mensagemDoErro(error: unknown): Promise<string | null> {
  return (await corpoDoErroFiscal(error)).mensagem;
}

/**
 * Configuração fiscal da MATRIZ (empresa_id nulo) do usuário logado.
 * Leitura direta (RLS: SELECT do dono); gravação só pela Edge Function
 * fiscal-config-salvar (service role) — o navegador nunca grava em tabela fiscal.
 * Usa o id do próprio usuário, o mesmo que a função tira do token.
 */
export function useConfigFiscal(habilitado: boolean) {
  const queryClient = useQueryClient();

  const consulta = useQuery({
    queryKey: ["fiscal-config-matriz"],
    enabled: habilitado,
    queryFn: async (): Promise<ConfigFiscal | null> => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data, error } = await supabase
        .from("fiscal_config")
        .select("*")
        .eq("user_id", user.id)
        .is("empresa_id", null)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const salvar = useMutation({
    // Parcial: o servidor só mexe nos campos que vierem no corpo (o assistente de
    // ativação envia três). A tela Fiscal continua enviando todos.
    mutationFn: async (dados: Partial<DadosConfigFiscal> & { pdv_ao_fechar?: PdvAoFechar }): Promise<ConfigFiscal> => {
      const { data, error } = await supabase.functions.invoke("fiscal-config-salvar", { body: dados });
      if (error) throw new Error((await mensagemDoErro(error)) ?? "Não foi possível salvar a configuração fiscal.");
      return (data as { config: ConfigFiscal }).config;
    },
    onSuccess: (config) => {
      queryClient.setQueryData(["fiscal-config-matriz"], config);
    },
  });

  return { config: consulta.data ?? null, carregando: consulta.isLoading, erro: consulta.error, salvar };
}
