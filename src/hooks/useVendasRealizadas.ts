import { useEffect, useMemo } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useIdentidadeLeitura } from "@/hooks/useResolvedUserId";
import { limitesDiaBrasilia } from "@/lib/dataBrasilia";
import type { Periodo } from "@/lib/vendas/periodosVendas";
import { separarVendasRealizadas, type VendaRealizada } from "@/lib/vendas/vendasRealizadas.core";

/** Produto ou peça cujo histórico será aberto. */
export interface ItemHistorico {
  id: string;
  tipo: "produto" | "peca";
  nome: string;
}

const COLUNAS =
  "id, data, produto_id, peca_id, dispositivo_id, cliente_id, funcionario_id, quantidade, total, custo_unitario, valor_desconto_manual, valor_desconto_cupom, parcela_numero, total_parcelas, grupo_venda, forma_pagamento, segunda_forma_pagamento, observacoes, cancelada, deleted_at, produtos(nome), pecas(nome)" as const;
const POR_REQUISICAO = 1000;
const PAGINAS_POR_LOTE = 4;

interface Filtro {
  userId: string;
  empresaId: string | null;
  isFilial: boolean;
  item?: Pick<ItemHistorico, "id" | "tipo">;
  /** Dias de calendário de Brasília (AAAA-MM-DD), pela data da venda. */
  periodo?: Periodo;
}

/** Linhas ativas de `vendas` do item ou do período; mesmo filtro de loja da tela de Vendas. */
async function carregarLinhas({ userId, empresaId, isFilial, item, periodo }: Filtro) {
  const pagina = async (de: number) => {
    let q = supabase
      .from("vendas")
      .select(COLUNAS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .not("cancelada", "is", true)
      .order("data", { ascending: false })
      .order("id", { ascending: false })
      .range(de, de + POR_REQUISICAO - 1);
    if (empresaId) {
      q = isFilial ? q.eq("empresa_id", empresaId) : q.or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
    } else if (!isFilial) {
      q = q.is("empresa_id", null);
    }
    if (item) q = q.eq(item.tipo === "peca" ? "peca_id" : "produto_id", item.id);
    if (periodo) {
      q = q.gte("data", limitesDiaBrasilia(periodo.inicio).inicioISO).lte("data", limitesDiaBrasilia(periodo.fim).fimISO);
    }
    const { data, error } = await q;
    if (error) throw error;
    return data ?? [];
  };

  // Mais de mil linhas (loja grande, 90 dias): as páginas seguintes vêm em lotes simultâneos.
  const linhas = await pagina(0);
  for (let completa = linhas.length === POR_REQUISICAO; completa; ) {
    const de = linhas.length;
    const lote = await Promise.all(Array.from({ length: PAGINAS_POR_LOTE }, (_, i) => pagina(de + i * POR_REQUISICAO)));
    for (const mais of lote) linhas.push(...mais);
    completa = lote[lote.length - 1].length === POR_REQUISICAO;
  }
  return linhas;
}

/** Espera também as permissões: antes delas o funcionário consultaria o próprio id, não o da loja. */
function useLojaDaLeitura() {
  const identidade = useIdentidadeLeitura();
  const { carregando } = useFuncionarioPermissoes();
  return { ...identidade, carregando: identidade.carregando || carregando };
}

/**
 * Vendas de um produto ou peça. Os totais precisam de todas as linhas do item,
 * então elas vêm só com as colunas da conta; os nomes (cliente e funcionário)
 * são buscados à parte, de 50 em 50, conforme a lista aparece.
 */
export function useHistoricoVendasItem(item: ItemHistorico | null) {
  const { userId, empresaId, isFilial, carregando } = useLojaDaLeitura();
  const consulta = useQuery({
    queryKey: ["historico-vendas-item", userId, empresaId, isFilial, item?.tipo, item?.id],
    queryFn: () => carregarLinhas({ userId: userId!, empresaId, isFilial, item: item! }),
    enabled: !!item && !!userId && !carregando,
    staleTime: 0,
  });
  const separadas = useMemo(() => separarVendasRealizadas(consulta.data ?? []), [consulta.data]);
  return { ...separadas, carregando: consulta.isPending, erro: consulta.isError, recarregar: consulta.refetch };
}

const CHAVE_PERIODO = "vendas-do-periodo";

/**
 * Vendas do período (datas de Brasília), com os nomes dos produtos e peças. Uma
 * consulta só. `reaproveitar`: usa o que já está em cache (troca de período no diálogo).
 */
export function useVendasDoPeriodo({ inicio, fim }: Periodo, { reaproveitar = false } = {}) {
  const { userId, empresaId, isFilial, carregando } = useLojaDaLeitura();
  const consulta = useQuery({
    queryKey: [CHAVE_PERIODO, userId, empresaId, isFilial, inicio, fim],
    queryFn: () => carregarLinhas({ userId: userId!, empresaId, isFilial, periodo: { inicio, fim } }),
    enabled: !!userId && !carregando,
    staleTime: reaproveitar ? 5 * 60_000 : 0,
  });
  const vendas = useMemo(() => separarVendasRealizadas(consulta.data ?? []).vendas, [consulta.data]);
  return { vendas, carregando: consulta.isPending, erro: consulta.isError, recarregar: consulta.refetch };
}

/** Ao entrar no Dashboard, os períodos em cache de antes voltam a valer como antigos (pode ter havido venda no PDV). */
export function useRenovarPeriodosAoEntrar() {
  const queryClient = useQueryClient();
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: [CHAVE_PERIODO], refetchType: "none" });
  }, [queryClient]);
}

const idsUnicos = (ids: (string | null)[]) => [...new Set(ids.filter((id): id is string => !!id))];

async function carregarNomes(clienteIds: string[], funcionarioIds: string[]): Promise<Record<string, string>> {
  const [clientes, funcionarios] = await Promise.all([
    clienteIds.length ? supabase.from("clientes").select("id, nome").in("id", clienteIds) : null,
    funcionarioIds.length ? supabase.from("loja_funcionarios").select("id, nome").in("id", funcionarioIds) : null,
  ]);
  const erro = clientes?.error ?? funcionarios?.error;
  if (erro) throw erro;
  return Object.fromEntries([...(clientes?.data ?? []), ...(funcionarios?.data ?? [])].map((r) => [r.id, r.nome]));
}

/** Nomes de clientes e funcionários das páginas já mostradas (uma busca por página). */
export function useNomesDasVendas(paginas: VendaRealizada[][]) {
  const consultas = useQueries({
    queries: paginas.map((vendas) => {
      const clienteIds = idsUnicos(vendas.map((v) => v.clienteId));
      const funcionarioIds = idsUnicos(vendas.map((v) => v.funcionarioId));
      return {
        queryKey: ["historico-vendas-nomes", clienteIds, funcionarioIds],
        queryFn: () => carregarNomes(clienteIds, funcionarioIds),
        enabled: clienteIds.length + funcionarioIds.length > 0,
      };
    }),
  });
  return consultas.map((c) => ({ nomes: c.data ?? {}, carregando: c.isLoading }));
}
