import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { colunaDocumentoTomador } from "@/lib/fiscal/documentoTomador";

export interface ClienteDoTomador {
  id: string;
  cpf?: string | null;
  cnpj?: string | null;
}

export type CodigoErroDocumentoTomador = "invalido" | "sessao" | "naoEncontrado" | "falha";

export class ErroDocumentoTomador extends Error {
  constructor(public codigo: CodigoErroDocumentoTomador) {
    super(codigo);
  }
}

/**
 * Grava o CPF/CNPJ no cadastro do cliente da OS (caixa da NFS-e). Mesmo caminho
 * de useClientes › atualizarCliente (update em clientes por id + user_id do dono,
 * com RLS), mas só a coluna do documento: atualizarCliente regrava o formulário
 * inteiro e apagaria os outros campos. Nunca loga o documento.
 */
export function useSalvarDocumentoTomador(ordemId: string) {
  const qc = useQueryClient();
  const { isFuncionario, lojaUserId, podeSincronizarClientes } = useFuncionarioPermissoes();
  return useMutation({
    mutationFn: async ({ cliente, documento }: { cliente: ClienteDoTomador; documento: string }) => {
      const coluna = colunaDocumentoTomador(documento, cliente);
      if (!coluna) throw new ErroDocumentoTomador("invalido");
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new ErroDocumentoTomador("sessao");
      const donoId = isFuncionario && podeSincronizarClientes && lojaUserId ? lojaUserId : user.id;
      const { data, error } = await supabase
        .from("clientes")
        .update(coluna)
        .eq("id", cliente.id)
        .eq("user_id", donoId)
        .select("id");
      if (error) throw new ErroDocumentoTomador("falha");
      // RLS ou cliente de outra loja: o update passa sem linha nenhuma.
      if (!data || data.length === 0) throw new ErroDocumentoTomador("naoEncontrado");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["nfse-tomador-os", ordemId] });
      void qc.invalidateQueries({ queryKey: ["nfse-resumo-real", ordemId] });
    },
  });
}
