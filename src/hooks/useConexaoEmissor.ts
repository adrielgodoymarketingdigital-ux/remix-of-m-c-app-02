import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { corpoDoErroFiscal, type ConfigFiscal } from "@/hooks/useConfigFiscal";

/** Erro de uma chamada fiscal, com a lista do que falta (quando a função devolve). */
export class ErroFiscal extends Error {
  constructor(mensagem: string, public readonly faltando?: string[]) {
    super(mensagem);
  }
}

type EstadoRetornado = Pick<ConfigFiscal, "spedy_company_id" | "certificado_validade" | "certificado_status">;

/** Resposta das funções de conexão. modoTitular: a loja foi vinculada à empresa titular do emissor (sem criar outra). */
export interface RespostaConexao {
  config: EstadoRetornado;
  modoTitular?: boolean;
}

async function chamar(nome: string, body: FormData | Record<string, never>, padrao: string): Promise<RespostaConexao> {
  const { data, error } = await supabase.functions.invoke(nome, { body });
  if (error) {
    const { mensagem, faltando } = await corpoDoErroFiscal(error);
    throw new ErroFiscal(mensagem ?? padrao, faltando);
  }
  const r = data as RespostaConexao;
  return { config: r.config, modoTitular: r.modoTitular === true };
}

/**
 * Ações da seção "Conexão com o emissor" (etapa 3). Tudo pelas Edge Functions
 * (service role); o navegador nunca vê a chave da empresa. Depois de cada ação,
 * atualiza o cache da configuração da matriz com os campos de estado devolvidos.
 */
export function useConexaoEmissor() {
  const queryClient = useQueryClient();
  const aplicar = ({ config: estado }: RespostaConexao) => {
    queryClient.setQueryData<ConfigFiscal | null>(["fiscal-config-matriz"], (atual) =>
      atual
        ? {
            ...atual,
            spedy_company_id: estado.spedy_company_id,
            certificado_validade: estado.certificado_validade,
            certificado_status: estado.certificado_status,
          }
        : atual,
    );
    // Confirma com o banco (RLS) em segundo plano.
    void queryClient.invalidateQueries({ queryKey: ["fiscal-config-matriz"] });
    // Dono em produção: o certificado que vale é o da empresa real.
    void queryClient.invalidateQueries({ queryKey: ["fiscal-minha-producao"] });
  };

  const conectar = useMutation({
    mutationFn: () => chamar("fiscal-empresa-criar", {}, "Não foi possível conectar ao emissor."),
    onSuccess: aplicar,
  });

  // O React Query guarda as variáveis (arquivo e senha) no cache depois do envio.
  // gcTime 0 + reset() no fim, com sucesso ou falha, apagam tudo na hora.
  const envioCertificado = useMutation({
    gcTime: 0,
    mutationFn: ({ arquivo, senha }: { arquivo: File; senha: string }) => {
      const form = new FormData();
      form.append("certificado", arquivo, arquivo.name);
      form.append("senha", senha);
      return chamar("fiscal-certificado-enviar", form, "Não foi possível enviar o certificado.");
    },
    onSuccess: aplicar,
  });

  const enviarCertificado = {
    isPending: envioCertificado.isPending,
    mutateAsync: async (dados: { arquivo: File; senha: string }): Promise<RespostaConexao> => {
      try {
        return await envioCertificado.mutateAsync(dados);
      } finally {
        envioCertificado.reset();
      }
    },
  };

  const atualizarStatus = useMutation({
    mutationFn: () => chamar("fiscal-status-sincronizar", {}, "Não foi possível atualizar o status."),
    onSuccess: aplicar,
  });

  return { conectar, enviarCertificado, atualizarStatus };
}
