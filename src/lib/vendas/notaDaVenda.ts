import { supabase } from "@/integrations/supabase/client";
import { notaImpedeCancelarVenda } from "@/lib/fiscal/pdvNota";

/**
 * Situação da nota ativa que impede cancelar a venda (grupo_venda), ou null. Lê o banco
 * na hora: a lista da tela pode estar velha. Erro de leitura lança: na dúvida, não cancela.
 */
export async function notaQueImpedeCancelar(grupoVenda: string | null | undefined): Promise<"autorizada" | "processando" | null> {
  if (!grupoVenda) return null;
  const { data, error } = await supabase
    .from("notas_fiscais")
    .select("status")
    .eq("origem", "venda")
    .eq("origem_id", grupoVenda)
    .in("tipo", ["nfce", "nfe"])
    .in("status", ["autorizada", "processando"])
    .limit(1);
  if (error) throw error;
  const status = data?.[0]?.status;
  return notaImpedeCancelarVenda(status) ? (status as "autorizada" | "processando") : null;
}
