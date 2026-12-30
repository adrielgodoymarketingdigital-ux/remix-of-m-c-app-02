import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { corpoDoErroFiscal } from "@/hooks/useConfigFiscal";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { CHAVE_COPIAS_NOTA } from "@/hooks/useCopiasNota";
import type { TipoArquivoNota } from "@/lib/fiscal/copiaNota";
import type { NotaNfseOS } from "@/lib/fiscal/nfse";

export interface InfoNfse {
  empresa: { ambiente: string | null; metodoEmissao: string | null; serie: string | null; proximoNumero: number | null } | null;
  municipio: {
    codigoIbge: string;
    nome: string | null;
    uf: string | null;
    provedores: { codigo: string; nome: string; regimes: string[]; metodoEmissao: string | null; autenticacao: string | null }[];
  } | null;
  erros: { empresa?: string; municipio?: string };
}

/** Resultado da cópia privada do XML/PDF feita pela consulta e pelo cancelamento. */
export interface CopiaDaConsulta {
  copia?: { pendentes: TipoArquivoNota[]; sem_xml_cancelamento: boolean };
}

/** Chama a Edge Function fiscal e traduz a recusa em ErroFiscal (também usado na nota de produtos). */
export async function invocar<T>(nome: string, body: Record<string, unknown>, padrao: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(nome, { body });
  if (error) {
    const { mensagem, faltando } = await corpoDoErroFiscal(error);
    throw new ErroFiscal(mensagem ?? padrao, faltando);
  }
  return data as T;
}

/** Só leitura: configurações de NFS-e da empresa no emissor e o município (fiscal-nfse-info). Busca sob demanda. */
export function useInfoNfse() {
  return useMutation({
    mutationFn: () => invocar<InfoNfse>("fiscal-nfse-info", {}, "Não foi possível consultar o emissor."),
  });
}

// De retorno (jsonb) só as horas do pedido e da recusa do cancelamento; o resto não vem ao navegador.
// `string` (não literal): o parser de tipos do supabase-js estoura (TS2589) com o "->>"; o tipo vem de NotaNfseOS.
const COLUNAS: string = "id,ambiente,status,tentativa,numero,motivo_erro,incerto,xml_url,pdf_url,created_at,motivo_cancelamento,cancelada_em,cancelamento_solicitado_em:retorno->>cancelamento_solicitado_em,cancelamento_recusado_em:retorno->>cancelamento_recusado_em";

/**
 * NFS-e da OS: a nota mais recente (RLS de notas_fiscais), emitir e atualizar
 * pelas Edge Functions. Nada é emitido automaticamente.
 */
export function useNfseOS(ordemId: string | null | undefined, habilitado: boolean) {
  const queryClient = useQueryClient();
  const chave = ["nfse-os", ordemId];

  const nota = useQuery({
    queryKey: chave,
    enabled: habilitado && !!ordemId,
    queryFn: async (): Promise<NotaNfseOS | null> => {
      const { data, error } = await supabase
        .from("notas_fiscais")
        .select(COLUNAS)
        .eq("tipo", "nfse")
        .eq("origem", "os")
        .eq("origem_id", ordemId as string)
        .order("tentativa", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as unknown as NotaNfseOS | null) ?? null;
    },
  });

  const recarregar = () =>
    Promise.all([chave, [CHAVE_COPIAS_NOTA]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  /** corpo: corpoEmissaoNfse (src/lib/fiscal/nfse.ts); sem corpo = homologação ({ ordem_servico_id }). */
  const emitir = useMutation({
    mutationFn: (corpo?: Record<string, unknown>) =>
      invocar<{ nota: NotaNfseOS }>("fiscal-nfse-emitir", corpo ?? { ordem_servico_id: ordemId }, "Não foi possível emitir a NFS-e."),
    onSettled: recarregar,
  });

  const atualizar = useMutation({
    mutationFn: (notaId: string) =>
      invocar<{ nota: NotaNfseOS } & CopiaDaConsulta>("fiscal-nfse-consultar", { nota_id: notaId }, "Não foi possível atualizar o status."),
    onSettled: recarregar,
  });

  /** corpo: corpoCancelamentoNfse (src/lib/fiscal/nfse.ts), com confirmarCancelamento: true. */
  const cancelar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      invocar<{ nota: NotaNfseOS; cancelamento?: "aguardando" | "cancelada" }>(
        "fiscal-nfse-cancelar",
        corpo,
        "Não foi possível cancelar a NFS-e.",
      ),
    onSettled: recarregar,
  });

  return { nota: nota.data ?? null, carregando: nota.isLoading, erro: nota.error, emitir, atualizar, cancelar };
}

/** URL assinada de validade curta (60 s) para baixar um arquivo da nota do bucket privado. */
export async function urlAssinadaNota(bucket: string, caminho: string, nomeArquivo: string): Promise<string> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(caminho, 60, { download: nomeArquivo });
  if (error || !data?.signedUrl) throw error ?? new Error("sem URL");
  return data.signedUrl;
}
