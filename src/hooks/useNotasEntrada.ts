import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { useIdentidade } from "@/hooks/useResolvedUserId";
import { instantesDoPeriodo, type NotaEntrada } from "@/lib/fiscal/listaNotas";

const POR_LEITURA = 1000;
const COLUNAS = "id,emitente_nome,emitente_cnpj,numero,serie,chave_acesso,data_emissao,valor_total_centavos,status,xml_path,itens:compras_xml_itens(count)";

/**
 * Notas de compra importadas no período (pela emissão da nota). Mesma identidade da
 * importação: empresa_id nulo = matriz; na filial, só as dela. O filtro por user_id é
 * obrigatório: a RLS deixa o admin do MecApp ler as compras de TODAS as lojas.
 */
export function useNotasEntrada(dias: { inicio: string; fim: string } | null, habilitado: boolean) {
  const { empresaAtiva } = useEmpresa();
  const { userId, empresaId, isFilial, carregando } = useIdentidade();
  // Filial salva no aparelho e a lista de empresas ainda carregando: espera, para não piscar as notas da matriz.
  const pronta = !!userId && !carregando && (!empresaAtiva || isFilial);
  const filial = isFilial ? empresaId : null;

  const consulta = useQuery({
    queryKey: ["notas-entrada", userId, filial, dias?.inicio, dias?.fim],
    enabled: habilitado && !!dias && pronta,
    // Ao voltar da importação, a nota nova já aparece.
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async (): Promise<NotaEntrada[]> => {
      const { de, ate } = instantesDoPeriodo(dias!);
      const notas: NotaEntrada[] = [];
      for (let inicio = 0; ; inicio += POR_LEITURA) {
        const base = supabase.from("compras_xml_importadas").select(COLUNAS).eq("user_id", userId as string);
        const { data, error } = await (filial ? base.eq("empresa_id", filial) : base.is("empresa_id", null))
          .gte("data_emissao", de)
          .lte("data_emissao", ate)
          .order("data_emissao", { ascending: false })
          .order("id", { ascending: false })
          .range(inicio, inicio + POR_LEITURA - 1);
        if (error) throw error;
        const lidas = (data ?? []) as unknown as (Omit<NotaEntrada, "itens"> & { itens: { count: number }[] })[];
        notas.push(...lidas.map((n) => ({ ...n, itens: n.itens?.[0]?.count ?? 0 })));
        if (lidas.length < POR_LEITURA) return notas;
      }
    },
  });
  return { ...consulta, isLoading: consulta.isLoading || (habilitado && !!dias && !pronta) };
}
