import { useQuery } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { podeVerificarCidade, regimeParaVerificar, type RespostaCidade } from "@/lib/fiscal/cidadeAtendida";

const SEIS_HORAS = 6 * 60 * 60_000;

const ehResposta = (v: unknown): v is RespostaCidade =>
  !!v && typeof v === "object" && typeof (v as { status?: unknown }).status === "string";

/**
 * A cidade da loja é atendida pela NFS-e? (fiscal-cidade-verificar, só leitura.)
 * Resultado guardado por 6 h; "indisponivel" nunca fica guardado como definitivo
 * (vale 0 ms e o botão "Tentar de novo" chama refetch). Erro na chamada = indisponível.
 */
export function useCidadeAtendida(codigoIbge: string | null | undefined, regime: string | null | undefined, habilitado: boolean) {
  const ibge = (codigoIbge ?? "").trim();
  const regimeEnviado = regimeParaVerificar(regime);
  return useQuery({
    queryKey: ["fiscal-cidade-atendida", ibge, regimeEnviado ?? null],
    enabled: habilitado && podeVerificarCidade(ibge),
    staleTime: (q) => (q.state.data?.status === "indisponivel" ? 0 : SEIS_HORAS),
    gcTime: SEIS_HORAS,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<RespostaCidade> => {
      const { data, error } = await supabase.functions.invoke("fiscal-cidade-verificar", {
        body: { codigo_ibge: ibge, ...(regimeEnviado ? { regime: regimeEnviado } : {}) },
      });
      if (error) {
        // 429 (limite) e 500 voltam com o mesmo formato { status: "indisponivel", ... }.
        if (error instanceof FunctionsHttpError) {
          const corpo: unknown = await error.context.json().catch(() => null);
          if (ehResposta(corpo)) return corpo;
        }
        throw error;
      }
      if (!ehResposta(data)) throw new Error("resposta inesperada");
      return data;
    },
  });
}
