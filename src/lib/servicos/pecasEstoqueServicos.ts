import type { SupabaseClient } from "@supabase/supabase-js";

interface ComPecaEstoque {
  peca_estoque_id?: string | null;
  produto_estoque_id?: string | null;
}

/** Ids por consulta: a lista vai na URL. */
const POR_CONSULTA = 100;

/** Nome dos itens do estoque vinculados aos serviços, por id. Sem vínculo não consulta nada; falha devolve o que leu. */
export async function nomesPecasEstoque(supabase: SupabaseClient, servicos: readonly ComPecaEstoque[]): Promise<Map<string | null | undefined, string>> {
  const nomes = new Map<string | null | undefined, string>();
  const ler = async (tabela: "pecas" | "produtos", ids: (string | null | undefined)[]) => {
    const unicos = [...new Set(ids.filter((id): id is string => !!id))];
    for (let i = 0; i < unicos.length; i += POR_CONSULTA) {
      const { data, error } = await supabase.from(tabela).select("id, nome").in("id", unicos.slice(i, i + POR_CONSULTA));
      if (error) throw error;
      for (const item of data ?? []) nomes.set(item.id, item.nome);
    }
  };
  try {
    await Promise.all([ler("pecas", servicos.map((s) => s.peca_estoque_id)), ler("produtos", servicos.map((s) => s.produto_estoque_id))]);
  } catch (erro) {
    console.warn("[servicos] nomes das peças do estoque não carregaram:", erro);
  }
  return nomes;
}
