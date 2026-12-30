import type { SupabaseClient } from "@supabase/supabase-js";
import type { ItemEstoque, TipoProduto } from "@/types/produto";
import { padraoNomeParaBanco } from "./identidadePeca";

/** Loja de leitura (a mesma de useProdutos.carregarTodos). */
export interface LojaDosItens {
  userId: string;
  empresaId: string | null | undefined;
  isFilial: boolean;
}

/** Linha de produtos/pecas no formato da tela (sem nome de fornecedor e categoria). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const linhaParaItem = (linha: any, tipo: TipoProduto): ItemEstoque => ({
  ...linha,
  tipo,
  custo: Number(linha.custo || 0),
  preco: Number(linha.preco || 0),
  quantidade: linha.quantidade || 0,
  codigo_barras: linha.codigo_barras || undefined,
  fotos: Array.isArray(linha.fotos) ? linha.fotos : [],
});

function consultaDaLoja(supabase: SupabaseClient, tipo: TipoProduto, loja: LojaDosItens) {
  const q = supabase.from(tipo === "produto" ? "produtos" : "pecas").select("*").eq("user_id", loja.userId).is("deleted_at", null);
  if (!loja.empresaId) return q;
  return loja.isFilial ? q.eq("empresa_id", loja.empresaId) : q.or(`empresa_id.eq.${loja.empresaId},empresa_id.is.null`);
}

const entreAspas = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/**
 * Itens da loja que podem ser a mesma peça, lidos na hora de salvar: pega o que outra aba ou
 * pessoa cadastrou depois que a lista carregou. É só um reforço do aviso: se a leitura
 * falhar, devolve vazio e o cadastro segue com a lista da tela.
 */
export async function buscarCandidatosDuplicados(supabase: SupabaseClient, loja: LojaDosItens, nome: string, codigos: string[]): Promise<ItemEstoque[]> {
  const padrao = padraoNomeParaBanco(nome);
  const limpos = [...new Set(codigos.map((c) => c.trim()).filter(Boolean))];
  const filtro = (colunas: string[]) => [
    ...(padrao ? [`nome.ilike.${padrao}`] : []),
    ...colunas.flatMap((coluna) => limpos.map((c) => `${coluna}.eq.${entreAspas(c)}`)),
  ].join(",");
  if (!padrao && limpos.length === 0) return [];
  try {
    const [produtos, pecas] = await Promise.all([
      consultaDaLoja(supabase, "produto", loja).or(filtro(["sku", "codigo_barras"])).order("created_at", { ascending: false }).limit(50),
      consultaDaLoja(supabase, "peca", loja).or(filtro(["codigo_barras"])).order("created_at", { ascending: false }).limit(50),
    ]);
    if (produtos.error || pecas.error) throw produtos.error ?? pecas.error;
    return [...(produtos.data ?? []).map((l) => linhaParaItem(l, "produto")), ...(pecas.data ?? []).map((l) => linhaParaItem(l, "peca"))];
  } catch (erro) {
    console.warn("[pecaDuplicada] conferência no banco falhou:", erro);
    return [];
  }
}

/**
 * Item da loja atual, com preço, custo e estoque de agora. null = não é desta loja, foi
 * excluído ou não existe. Lança erro se a leitura falhar.
 */
export async function buscarItemDaLoja(supabase: SupabaseClient, loja: LojaDosItens, id: string, tipo: TipoProduto): Promise<ItemEstoque | null> {
  const { data, error } = await consultaDaLoja(supabase, tipo, loja).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? linhaParaItem(data, tipo) : null;
}
