import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CHAVE_COPIAS_NOTA } from "@/hooks/useCopiasNota";
import { type CopiaDaConsulta, invocar } from "@/hooks/useNfse";
import type { ModeloNotaProdutos } from "@/lib/fiscal/notaProdutosOS";
import type { NotaNfseOS } from "@/lib/fiscal/nfse";

export type NotaProdutosOS = NotaNfseOS & {
  tipo: ModeloNotaProdutos;
  /** Ambiente em que a nota foi emitida; decide "nota de teste" ou "nota real". */
  ambiente?: string | null;
};

// `string` (não literal): mesmo motivo de useNfse.ts (o "->>" estoura os tipos do supabase-js).
const COLUNAS: string = "id,tipo,ambiente,status,tentativa,numero,motivo_erro,incerto,xml_url,pdf_url,created_at,motivo_cancelamento,cancelada_em,cancelamento_solicitado_em:retorno->>cancelamento_solicitado_em";

/**
 * Nota de PRODUTOS da OS (5C; produção e cancelamento no Fiscal 8): a mais recente (NFC-e
 * ou NF-e), emitir, consultar e cancelar pelas Edge Functions. O navegador manda só o id da OS: modelo,
 * itens, valores e ambiente são decididos no servidor.
 */
export function useNotaProdutosEmissao(ordemId: string, habilitado: boolean) {
  const queryClient = useQueryClient();
  const chave = ["nota-produtos-emitida", ordemId];

  const nota = useQuery({
    queryKey: chave,
    enabled: habilitado,
    queryFn: async (): Promise<NotaProdutosOS | null> => {
      const { data, error } = await supabase
        .from("notas_fiscais")
        .select(COLUNAS)
        .in("tipo", ["nfce", "nfe"])
        .eq("origem", "os")
        .eq("origem_id", ordemId)
        .order("tentativa", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as unknown as NotaProdutosOS | null) ?? null;
    },
  });

  const recarregar = () =>
    Promise.all([chave, [CHAVE_COPIAS_NOTA]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  const emitir = useMutation({
    /** corpo: corpoEmissaoNfse (src/lib/fiscal/nfse.ts). */
    mutationFn: (corpo: Record<string, unknown>) =>
      invocar<{ nota: NotaProdutosOS; aviso?: string }>("fiscal-produtos-emitir", corpo, "Não foi possível emitir a nota de produtos."),
    onSettled: recarregar,
  });

  const atualizar = useMutation({
    mutationFn: (notaId: string) =>
      invocar<{ nota: NotaProdutosOS } & CopiaDaConsulta>("fiscal-produtos-consultar", { nota_id: notaId }, "Não foi possível consultar a situação."),
    onSettled: recarregar,
  });

  /** corpo: corpoCancelamentoNfse (src/lib/fiscal/nfse.ts), com confirmarCancelamento: true. */
  const cancelar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      invocar<{ nota: NotaProdutosOS; cancelamento?: "aguardando" | "cancelada" }>("fiscal-produtos-cancelar", corpo, "Não foi possível cancelar a nota."),
    onSettled: recarregar,
  });

  return { nota: nota.data ?? null, carregando: nota.isLoading, erro: nota.error, emitir, atualizar, cancelar };
}
