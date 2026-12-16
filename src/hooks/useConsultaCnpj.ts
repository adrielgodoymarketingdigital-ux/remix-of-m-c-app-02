import { useMutation } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { MSG_FALHA_CONSULTA, type DadosCnpjConsulta } from "@/lib/fiscal/consultaCnpj";

/**
 * Consulta o CNPJ pela Edge Function consultar-cnpj (a consulta à Receita é
 * feita no servidor, nunca daqui). Só lê: não grava nada. Erro vira mensagem
 * em português; o preenchimento manual continua funcionando.
 */
export async function consultarCnpj(cnpj: string): Promise<DadosCnpjConsulta> {
  const { data, error } = await supabase.functions.invoke("consultar-cnpj", { body: { cnpj } });
  if (error) {
    let mensagem: string | null = null;
    if (error instanceof FunctionsHttpError) {
      try {
        const corpo = (await error.context.json()) as { error?: unknown };
        if (typeof corpo?.error === "string") mensagem = corpo.error;
      } catch {
        mensagem = null;
      }
    }
    throw new Error(mensagem ?? MSG_FALHA_CONSULTA);
  }
  const dados = (data as { dados?: DadosCnpjConsulta } | null)?.dados;
  if (!dados) throw new Error(MSG_FALHA_CONSULTA);
  return dados;
}

export function useConsultaCnpj() {
  return useMutation({ mutationFn: consultarCnpj });
}
