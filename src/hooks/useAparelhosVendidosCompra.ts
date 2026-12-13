import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Dispositivo } from "@/types/dispositivo";
import { useFuncionarioPermissoes } from "./useFuncionarioPermissoes";
import { useResolvedUserId, useEmpresaFiltro } from "./useResolvedUserId";
import {
  buscarAparelhosVendidosCore,
  donoDaConsulta,
  type AparelhoVendidoComVenda,
} from "@/lib/origem/aparelhoVendidoBanco.core";

export type AparelhoVendidoCompra = AparelhoVendidoComVenda<Dispositivo>;

/**
 * Aparelhos JÁ VENDIDOS para "Registrar Nova Compra" (opção "Incluir aparelhos
 * já vendidos"). Só consulta com `ativo` = true; mesmo dono e mesmo filtro de
 * loja de useDispositivos.carregarDispositivos.
 */
export function useAparelhosVendidosCompra(ativo: boolean) {
  const { lojaUserId, podeSincronizarDispositivos, isFuncionario } = useFuncionarioPermissoes();
  const resolvidoNoContexto = useResolvedUserId();
  const empresaFiltro = useEmpresaFiltro();

  return useQuery({
    queryKey: ["compra-aparelhos-vendidos", resolvidoNoContexto, lojaUserId, podeSincronizarDispositivos, isFuncionario, empresaFiltro],
    enabled: ativo,
    staleTime: 30_000,
    queryFn: async (): Promise<AparelhoVendidoCompra[]> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) return [];
      const userId = donoDaConsulta({
        resolvidoNoContexto,
        sessaoUserId: session.user.id,
        isFuncionario,
        podeSincronizarDispositivos,
        lojaUserId,
      });
      const lista = await buscarAparelhosVendidosCore<Dispositivo & { dispositivo_imeis?: { imei: string; vendido?: boolean | null }[] }>(
        supabase,
        { userId, empresaFiltro },
      );
      return lista.map((d) => ({ ...d, imeis: (d.dispositivo_imeis ?? []).map((i) => i.imei) }));
    },
  });
}
