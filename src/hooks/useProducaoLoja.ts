import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { corpoDoErroFiscal, MSG_SEM_CONEXAO } from "@/hooks/useConfigFiscal";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { etapaProducao, type MinhaProducao } from "@/lib/fiscal/producaoLoja";

export interface PedidoAtivacao {
  arquivo: File;
  senha: string;
  /** Ausente na renovação (série e número não mudam). */
  numeracao?: { serie: string; proximoNumero: number };
}

/** A conexão caiu no meio: o servidor pode ter terminado. A tela relê a situação. */
const MSG_CAIU = `${MSG_SEM_CONEXAO} Espere um minuto e atualize a página antes de repetir: a ativação pode ter continuado.`;

/**
 * Nota REAL na loja do dono (Parte D, D3). O admin (titular) nunca passa por aqui:
 * nenhuma chamada nova é feita para ele. Erro de leitura = nada aparece.
 */
export function useProducaoLoja(habilitado: boolean) {
  const queryClient = useQueryClient();
  const { data: isAdmin } = useIsAdminMecApp();
  const dono = isAdmin === false;

  const consulta = useQuery({
    queryKey: ["fiscal-minha-producao"],
    enabled: habilitado && dono,
    retry: 1,
    queryFn: async (): Promise<MinhaProducao | null> => {
      const { data, error } = await supabase.rpc("fiscal_minha_producao");
      if (error) throw error;
      return (Array.isArray(data) ? data[0] : null) ?? null;
    },
  });

  // Como no certificado de teste: gcTime 0 + reset() apagam arquivo e senha do cache.
  const envio = useMutation({
    gcTime: 0,
    mutationFn: async ({ arquivo, senha, numeracao }: PedidoAtivacao): Promise<void> => {
      const form = new FormData();
      form.append("certificado", arquivo, arquivo.name);
      form.append("senha", senha);
      if (numeracao) {
        form.append("serie", numeracao.serie);
        form.append("proximo_numero", String(numeracao.proximoNumero));
        form.append("confirmar_nota_real", "true");
      }
      const { error } = await supabase.functions.invoke("fiscal-producao-ativar", { body: form });
      if (error) {
        const { mensagem, faltando } = await corpoDoErroFiscal(error);
        throw new ErroFiscal(mensagem === MSG_SEM_CONEXAO ? MSG_CAIU : mensagem ?? MSG_CAIU, faltando);
      }
    },
  });

  const enviar = async (pedido: PedidoAtivacao): Promise<void> => {
    try {
      await envio.mutateAsync(pedido);
    } finally {
      envio.reset();
      // Deu certo ou não, a situação pode ter mudado (empresa salva, vaga incerta, ativa).
      await Promise.all(
        [["fiscal-minha-producao"], ["fiscal-config-matriz"], ["fiscal-meu-painel"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    }
  };

  const dados = consulta.data ?? null;
  return { dono, dados, etapa: etapaProducao(dados), carregando: consulta.isLoading, enviando: envio.isPending, enviar };
}
