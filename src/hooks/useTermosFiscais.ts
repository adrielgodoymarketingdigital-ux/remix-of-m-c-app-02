import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { corpoDoErroFiscal } from "@/hooks/useConfigFiscal";
import { type AceiteTermos, aceiteVale, hashTermos, VERSAO_TERMOS_FISCAIS } from "@/lib/fiscal/termos";

const CHAVE = ["fiscal-meu-aceite-termos"];

/**
 * Aceite dos termos fiscais (Parte D, D4). Lê o último aceite de quem está
 * logado (RPC fiscal_meu_aceite_termos) e compara com a versão e o hash do texto
 * atual. Aceitar passa pela Edge Function fiscal-termos-aceitar (o navegador não
 * grava em fiscal_aceites). Ainda não é exigido em nenhuma tela.
 */
export function useTermosFiscais(habilitado = true) {
  const queryClient = useQueryClient();

  const atual = useQuery({
    queryKey: ["fiscal-termos-hash", VERSAO_TERMOS_FISCAIS],
    staleTime: Infinity,
    queryFn: async () => ({ versao: VERSAO_TERMOS_FISCAIS, hash: await hashTermos() }),
  });

  const ultimo = useQuery({
    queryKey: CHAVE,
    enabled: habilitado,
    retry: 1,
    queryFn: async (): Promise<AceiteTermos | null> => {
      const { data, error } = await supabase.rpc("fiscal_meu_aceite_termos");
      if (error) throw new Error("Não foi possível conferir o aceite dos termos.");
      const linha = Array.isArray(data) ? data[0] : null;
      return linha ? { versao: linha.versao, hash_sha256: linha.hash_sha256, aceito_em: linha.aceito_em } : null;
    },
  });

  const aceitar = useMutation({
    mutationFn: async () => {
      const termos = atual.data ?? { versao: VERSAO_TERMOS_FISCAIS, hash: await hashTermos() };
      const { error } = await supabase.functions.invoke("fiscal-termos-aceitar", {
        body: { versao: termos.versao, hash_sha256: termos.hash },
      });
      if (error) {
        const { mensagem } = await corpoDoErroFiscal(error);
        throw new Error(mensagem ?? "Não foi possível registrar o aceite. Tente de novo.");
      }
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CHAVE }),
  });

  const aceitou = !!atual.data && aceiteVale(ultimo.data, atual.data);
  return {
    aceitou,
    ultimoAceite: ultimo.data ?? null,
    carregando: atual.isLoading || (habilitado && ultimo.isLoading),
    erroLeitura: ultimo.error instanceof Error ? ultimo.error.message : null,
    aceitar,
  };
}
