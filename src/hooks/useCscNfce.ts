import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { corpoDoErroFiscal } from "@/hooks/useConfigFiscal";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { CHAVE_PRODUCAO_PRODUTOS } from "@/hooks/useProducaoProdutos";

/** O CSC foi salvo; e no emissor? "pendente" = o envio falhou (em teste, a emissão da NFC-e tenta de novo). */
export type EnvioCsc = "enviado" | "pendente" | "depois";

/**
 * CSC da NFC-e (fase 5B). O navegador NUNCA lê o CSC: só pergunta se existe
 * (RPC fiscal_csc_configurado, true/false) e envia um novo para a Edge Function
 * fiscal-csc-salvar, que cifra e grava. Nada daqui vai para log.
 *
 * `producao`: a loja está em produção. O servidor grava em outro lugar (o CSC de teste
 * não muda) e a situação vem de useProducaoProdutos, não daqui.
 */
export function useCscNfce(habilitado: boolean, producao = false) {
  const queryClient = useQueryClient();

  const configurado = useQuery({
    queryKey: ["fiscal-csc-configurado"],
    enabled: habilitado && !producao,
    queryFn: async (): Promise<boolean | null> => {
      const { data, error } = await supabase.rpc("fiscal_csc_configurado" as never);
      if (error) return null; // RPC ausente/falhou: "não conferido".
      return (data as unknown) === true;
    },
  });

  // O React Query guarda as variáveis (o CSC) no cache depois do envio.
  // gcTime 0 + reset() no fim, com sucesso ou falha, apagam tudo na hora.
  const envio = useMutation({
    gcTime: 0,
    mutationFn: async (corpo: { csc_id: string; csc_token: string }): Promise<EnvioCsc> => {
      const { data, error } = await supabase.functions.invoke("fiscal-csc-salvar", { body: corpo });
      if (error) {
        const { mensagem } = await corpoDoErroFiscal(error);
        throw new ErroFiscal(mensagem ?? "Não foi possível salvar o CSC.");
      }
      if ((data as { csc_configurado?: unknown } | null)?.csc_configurado !== true) {
        throw new ErroFiscal("Não foi possível confirmar o CSC salvo.");
      }
      const emissor = (data as { emissor?: unknown }).emissor;
      return emissor === "enviado" || emissor === "pendente" ? emissor : "depois";
    },
    onSuccess: () => {
      if (producao) {
        void queryClient.invalidateQueries({ queryKey: CHAVE_PRODUCAO_PRODUTOS });
        return;
      }
      queryClient.setQueryData(["fiscal-csc-configurado"], true);
      void queryClient.invalidateQueries({ queryKey: ["fiscal-csc-configurado"] });
      void queryClient.invalidateQueries({ queryKey: ["nota-produtos-os"] });
    },
  });

  const salvar = {
    isPending: envio.isPending,
    mutateAsync: async (corpo: { csc_id: string; csc_token: string }): Promise<EnvioCsc> => {
      try {
        return await envio.mutateAsync(corpo);
      } finally {
        envio.reset();
      }
    },
  };

  return { configurado, salvar };
}
