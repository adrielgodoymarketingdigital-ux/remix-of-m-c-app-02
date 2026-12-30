import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { corpoDoErroFiscal } from "@/hooks/useConfigFiscal";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { useFiscalVisivelStatus } from "@/hooks/useFiscalVisivel";
import { type ModoFiscal, modoFiscal, type PainelDono, type TipoNotaPedido } from "@/lib/fiscal/painelDono";

export const CHAVE_MEU_PAINEL_FISCAL = ["fiscal-meu-painel"];

/** Os termos (texto longo) só são baixados por quem já aceitou alguma versão. */
async function aceiteAtual(versao: string | null, hash: string | null): Promise<boolean> {
  if (!versao || !hash) return false;
  const { VERSAO_TERMOS_FISCAIS, hashTermos } = await import("@/lib/fiscal/termos");
  return versao === VERSAO_TERMOS_FISCAIS && hash === (await hashTermos());
}

/**
 * Situação do fiscal da loja (Fiscal simples), em uma chamada. O admin nunca chama. Erro
 * ou SQL ainda não aplicado = null: as telas ficam como sempre.
 */
export function useMeuPainelFiscal(habilitado = true) {
  const { data: isAdmin } = useIsAdminMecApp();
  return useQuery({
    queryKey: CHAVE_MEU_PAINEL_FISCAL,
    enabled: habilitado && isAdmin === false,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async (): Promise<PainelDono | null> => {
      const { data, error } = await supabase.rpc("fiscal_meu_painel");
      const p = error || !Array.isArray(data) ? null : data[0];
      if (!p) return null;
      return {
        ...p,
        testes: p.testes ?? [],
        pedido_tipos: p.pedido_tipos ?? [],
        termosAceitos: await aceiteAtual(p.termos_versao, p.termos_hash),
      };
    },
  });
}

/** O que a pessoa vê do fiscal: tudo, só consulta, o aviso do plano ou nada. */
export function useModoFiscal(habilitado = true): { modo: ModoFiscal; painel: PainelDono | null; carregando: boolean } {
  const { visivel, carregando } = useFiscalVisivelStatus();
  const consulta = useMeuPainelFiscal(habilitado && !carregando);
  const painel = consulta.data ?? null;
  return { modo: modoFiscal(visivel, painel), painel, carregando: carregando || (!visivel && consulta.isLoading) };
}

/** "Pedir nota real": entra na fila do admin. Nada é ativado. */
export function usePedirNotaReal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (tipos: TipoNotaPedido[]): Promise<void> => {
      const { error } = await supabase.functions.invoke("fiscal-producao-pedir", { body: { tipos } });
      if (error) {
        const { mensagem, faltando } = await corpoDoErroFiscal(error);
        throw new ErroFiscal(mensagem ?? "Não foi possível enviar o pedido.", faltando);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: CHAVE_MEU_PAINEL_FISCAL }),
  });
}
