import { supabase } from "@/integrations/supabase/client";
import type { AvulsosBrutos } from "@/lib/comissao/comissaoAvulsos";

/**
 * Avulsos com funcionário no período (pela data do lançamento). `userId` null =
 * sem filtro de dono (o RLS já limita à loja). Qualquer falha, inclusive a
 * coluna funcionario_id ainda não existir, vale "sem avulsos": o resto da
 * comissão continua aparecendo.
 */
export async function buscarAvulsosDoPeriodo(
  userId: string | null,
  funcionarioIds: string[],
  inicioISO: string | null | undefined,
  fimISO: string | null | undefined,
): Promise<AvulsosBrutos> {
  let vendas = supabase.from("vendas_avulsas").select("*").in("funcionario_id", funcionarioIds).is("deleted_at", null);
  let servicos = supabase.from("servicos_avulsos").select("*").in("funcionario_id", funcionarioIds);
  if (userId) {
    vendas = vendas.eq("user_id", userId);
    servicos = servicos.eq("user_id", userId);
  }
  if (inicioISO) {
    vendas = vendas.gte("created_at", inicioISO);
    servicos = servicos.gte("created_at", inicioISO);
  }
  if (fimISO) {
    vendas = vendas.lte("created_at", fimISO);
    servicos = servicos.lte("created_at", fimISO);
  }
  const [v, s] = await Promise.all([vendas, servicos]);
  const listaServicos = s.data || [];
  const { data: tipos } = listaServicos.length > 0
    ? await supabase.from("tipos_servico").select("id, nome")
    : { data: [] };
  return { vendas: v.data || [], servicos: listaServicos, tiposServico: tipos || [] };
}
