import { useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useIdentidadeLeitura } from "@/hooks/useResolvedUserId";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { buscarResumoAdicionaisLoja } from "@/hooks/useOsDispositivosAdicionais";
import type { AdicionaisPorOS } from "@/lib/ordemServico/dispositivosAdicionaisOS";
import {
  calcularGarantiaOS,
  escopoLeituraOS,
  filtroOrEncerradas,
  filtroOrVigentes,
  hojeBrasilia,
  orComEscopoLoja,
  passaNoFiltro,
  ultimaEntregaPorOS,
  type EscopoOS,
  type ItemGarantia,
  type LinhaHistoricoEntrega,
} from "@/lib/ordemServico/garantiaOS";

/**
 * Aba "Garantias" da tela de OS: OS com status "entregue" e tempo_garantia > 0.
 *
 * - Vigentes (e as sem data_saida): UMA consulta já recortada no servidor pelo
 *   prazo de cada garantia (filtroOrVigentes) — só vêm as que PODEM estar
 *   vigentes, não o histórico inteiro. Limite de LIMITE_VIGENTES linhas.
 * - Encerradas: consulta complementar (filtroOrEncerradas), paginada
 *   (POR_PAGINA_ENCERRADAS) e só buscada quando o filtro "Encerradas" é aberto;
 *   o total vem de um count (head) leve.
 * - OS entregue sem data_saida e sem data_caixa: a data é a última passagem para
 *   "entregue" no os_audit_log (só dessas OS) — marcada como estimada.
 * Escopo de loja/funcionário: o MESMO de useOrdensServico.carregarOrdens.
 */

export const LIMITE_VIGENTES = 1000;
export const POR_PAGINA_ENCERRADAS = 50;
const LOTE_HISTORICO = 100;
// `: string` evita o parser de tipos do select (caminho JSON gera TS2589), como em useComissoes.
const COLUNAS_HISTORICO: string = "os_id, acao, created_at, status_antes:dados_antes->>status";

const COLUNAS = `
  id,
  numero_os,
  created_at,
  data_saida,
  data_caixa,
  defeito_relatado,
  status,
  dispositivo_modelo,
  dispositivo_marca,
  dispositivo_tipo,
  dispositivo_imei,
  dispositivo_numero_serie,
  tempo_garantia,
  empresa_id,
  funcionario_id,
  tipo_servico_nome_snapshot,
  cliente:clientes!ordens_servico_cliente_fkey(id, nome, telefone, cpf)
`;

export interface OSGarantiaLinha {
  id: string;
  numero_os: string | null;
  created_at: string | null;
  data_saida: string | null;
  data_caixa: string | null;
  defeito_relatado: string | null;
  status: string | null;
  dispositivo_modelo: string | null;
  dispositivo_marca: string | null;
  dispositivo_tipo: string | null;
  dispositivo_imei: string | null;
  dispositivo_numero_serie: string | null;
  tempo_garantia: number | null;
  empresa_id: string | null;
  funcionario_id: string | null;
  tipo_servico_nome_snapshot: string | null;
  cliente: { id: string; nome: string | null; telefone: string | null; cpf: string | null } | null;
}

export type ItemGarantiaOS = ItemGarantia<OSGarantiaLinha>;

interface ParametrosConsulta {
  userId: string;
  escopo: EscopoOS;
  hoje: string;
}

/** Consulta base com os filtros comuns + escopo (inline: helper genérico gera TS2589). */
function consultaBase(p: ParametrosConsulta, orBase: string, opcoes?: { head?: boolean }) {
  let q = supabase
    .from("ordens_servico")
    .select(opcoes?.head ? "id" : COLUNAS, { count: "exact", head: !!opcoes?.head })
    .eq("user_id", p.userId)
    .eq("is_teste", false)
    .is("deleted_at", null)
    .eq("status", "entregue")
    .gt("tempo_garantia", 0)
    .or(orComEscopoLoja(orBase, p.escopo.loja));
  if (p.escopo.loja.tipo === "so_empresa") q = q.eq("empresa_id", p.escopo.loja.empresaId);
  if (p.escopo.loja.tipo === "so_sem_empresa") q = q.is("empresa_id", null);
  if (p.escopo.funcionarioId) q = q.eq("funcionario_id", p.escopo.funcionarioId);
  return q;
}

/** Última passagem para "entregue" das OS sem data (por lotes; falha = sem fallback). */
async function buscarHistoricoEntrega(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const linhas: LinhaHistoricoEntrega[] = [];
  for (let i = 0; i < ids.length; i += LOTE_HISTORICO) {
    const { data, error } = await supabase
      .from("os_audit_log")
      .select(COLUNAS_HISTORICO)
      .in("os_id", ids.slice(i, i + LOTE_HISTORICO))
      .in("acao", ["CREATE", "UPDATE"])
      .eq("dados_depois->>status", "entregue");
    if (error) {
      console.warn("[garantias OS] histórico indisponível:", error.message);
      return ultimaEntregaPorOS(linhas);
    }
    linhas.push(...((data ?? []) as unknown as LinhaHistoricoEntrega[]));
  }
  return ultimaEntregaPorOS(linhas);
}

interface ResultadoVigentes {
  linhas: OSGarantiaLinha[];
  historico: Record<string, string>;
  limiteAtingido: boolean;
  adicionais: AdicionaisPorOS;
}

export function useOSGarantias(mostrarOsFiliais: boolean, carregarEncerradas: boolean) {
  const { userId, empresaId: empresaFiltro, carregando: identidadeCarregando, isFilial } = useIdentidadeLeitura();
  const { isProprietario } = useEmpresa();
  const { isFuncionario, funcionarioId, permissoes, carregando: funcionarioCarregando } = useFuncionarioPermissoes();
  const hoje = hojeBrasilia();

  const escopo = useMemo(
    () =>
      escopoLeituraOS({
        isFuncionario,
        empresaFiltro: empresaFiltro ?? null,
        isFilial: !!isFilial,
        isProprietario: !!isProprietario,
        mostrarOsFiliais,
        verTodasOS: !!permissoes?.recursos?.ver_todas_os,
        funcionarioId: funcionarioId ?? null,
      }),
    [isFuncionario, empresaFiltro, isFilial, isProprietario, mostrarOsFiliais, permissoes, funcionarioId],
  );

  const pronto = !!userId && !identidadeCarregando && !funcionarioCarregando;
  const chave = ["os-garantias", userId, escopo, hoje] as const;

  const vigentes = useQuery({
    queryKey: [...chave, "vigentes"],
    enabled: pronto,
    staleTime: 60_000,
    queryFn: async (): Promise<ResultadoVigentes> => {
      const p = { userId: userId as string, escopo, hoje };
      const adicionaisPromessa = buscarResumoAdicionaisLoja(userId as string);
      const { data, error } = await consultaBase(p, filtroOrVigentes(hoje))
        .order("data_saida", { ascending: true, nullsFirst: true })
        .range(0, LIMITE_VIGENTES - 1);
      if (error) throw error;
      const linhas = (data ?? []) as unknown as OSGarantiaLinha[];
      const semData = linhas.filter((o) => !o.data_saida && !o.data_caixa).map((o) => o.id);
      const [historico, adicionais] = await Promise.all([buscarHistoricoEntrega(semData), adicionaisPromessa]);
      return { linhas, historico, limiteAtingido: linhas.length >= LIMITE_VIGENTES, adicionais };
    },
  });

  const totalEncerradasServidor = useQuery({
    queryKey: [...chave, "encerradas-total"],
    enabled: pronto,
    staleTime: 60_000,
    queryFn: async (): Promise<number> => {
      const { count, error } = await consultaBase({ userId: userId as string, escopo, hoje }, filtroOrEncerradas(hoje), { head: true });
      if (error) throw error;
      return count ?? 0;
    },
  });

  const encerradas = useInfiniteQuery({
    queryKey: [...chave, "encerradas"],
    enabled: pronto && carregarEncerradas,
    staleTime: 60_000,
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<OSGarantiaLinha[]> => {
      const { data, error } = await consultaBase({ userId: userId as string, escopo, hoje }, filtroOrEncerradas(hoje))
        .order("data_saida", { ascending: false })
        .order("id", { ascending: true })
        .range(pageParam, pageParam + POR_PAGINA_ENCERRADAS - 1);
      if (error) throw error;
      return (data ?? []) as unknown as OSGarantiaLinha[];
    },
    getNextPageParam: (ultima, todas) =>
      ultima.length < POR_PAGINA_ENCERRADAS ? undefined : todas.length * POR_PAGINA_ENCERRADAS,
  });

  const historico = vigentes.data?.historico;
  const itensVigentes = useMemo<ItemGarantiaOS[]>(() => {
    const r: ItemGarantiaOS[] = [];
    for (const os of vigentes.data?.linhas ?? []) {
      const garantia = calcularGarantiaOS(os, hoje, historico?.[os.id]);
      if (garantia) r.push({ os, garantia });
    }
    return r;
  }, [vigentes.data, historico, hoje]);

  const itensEncerradasServidor = useMemo<ItemGarantiaOS[]>(() => {
    const r: ItemGarantiaOS[] = [];
    for (const os of encerradas.data?.pages.flat() ?? []) {
      const garantia = calcularGarantiaOS(os, hoje);
      if (garantia && passaNoFiltro(garantia, "encerradas")) r.push({ os, garantia });
    }
    return r;
  }, [encerradas.data, hoje]);

  return {
    hoje,
    carregando: !pronto || vigentes.isLoading,
    erro: vigentes.error ?? totalEncerradasServidor.error ?? null,
    itensVigentes,
    limiteAtingido: !!vigentes.data?.limiteAtingido,
    adicionaisPorOs: vigentes.data?.adicionais ?? {},
    totalEncerradasServidor: totalEncerradasServidor.data ?? 0,
    itensEncerradasServidor,
    encerradasCarregando: encerradas.isLoading && carregarEncerradas,
    encerradasErro: encerradas.error ?? null,
    temMaisEncerradas: !!encerradas.hasNextPage,
    carregandoMaisEncerradas: encerradas.isFetchingNextPage,
    carregarMaisEncerradas: () => void encerradas.fetchNextPage(),
    recarregar: () => {
      void vigentes.refetch();
      void totalEncerradasServidor.refetch();
      if (carregarEncerradas) void encerradas.refetch();
    },
  };
}
