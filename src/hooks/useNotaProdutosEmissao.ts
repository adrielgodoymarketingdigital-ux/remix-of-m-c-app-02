import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CHAVE_COPIAS_NOTA } from "@/hooks/useCopiasNota";
import { type CopiaDaConsulta, invocar } from "@/hooks/useNfse";
import type { ModeloNotaProdutos } from "@/lib/fiscal/notaProdutosOS";
import type { NotaNfseOS } from "@/lib/fiscal/nfse";

export type NotaProdutosOS = NotaNfseOS & { tipo: ModeloNotaProdutos };

/**
 * Nota de PRODUTOS da OS (fase 5C, só homologação): a mais recente (NFC-e ou NF-e),
 * emitir e atualizar pelas Edge Functions. O navegador manda só o id da OS: modelo,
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
        .select("id,tipo,status,tentativa,numero,motivo_erro,incerto,xml_url,pdf_url,created_at" as string)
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
    mutationFn: () =>
      invocar<{ nota: NotaProdutosOS; aviso?: string }>("fiscal-produtos-emitir", { ordem_servico_id: ordemId }, "Não foi possível emitir a nota de produtos."),
    onSettled: recarregar,
  });

  const atualizar = useMutation({
    mutationFn: (notaId: string) =>
      invocar<{ nota: NotaProdutosOS } & CopiaDaConsulta>("fiscal-produtos-consultar", { nota_id: notaId }, "Não foi possível atualizar o status."),
    onSettled: recarregar,
  });

  return { nota: nota.data ?? null, carregando: nota.isLoading, erro: nota.error, emitir, atualizar };
}
