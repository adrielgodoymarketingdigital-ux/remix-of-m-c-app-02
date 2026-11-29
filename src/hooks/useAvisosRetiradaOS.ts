import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useIdentidadeLeitura } from "@/hooks/useResolvedUserId";
import {
  ADIAR_MS,
  JANELA_RECUPERACAO_MS,
  STATUS_SEM_AVISO,
  avisosParaMostrar,
  chaveAdiamento,
  ehErroColunaInexistente,
  lerMapa,
  podarMapa,
  type AvisoVencido,
  type MapaTempo,
} from "@/lib/ordemServico/avisoRetirada";

export interface OSAvisoRetirada {
  id: string;
  numero_os: string;
  retirada_prevista_em: string | null;
  retirada_avisos_min: number[] | null;
  status: string | null;
  dispositivo_marca: string | null;
  dispositivo_modelo: string | null;
  cliente: { nome: string | null } | null;
}

export type AvisoRetiradaNaTela = AvisoVencido & { os: OSAvisoRetirada };

const CHAVE_DISPENSADOS = "mecapp:os-retirada-dispensados";
const CHAVE_ADIADOS = "mecapp:os-retirada-adiados";
const INTERVALO_BUSCA_MS = 60_000;
const INTERVALO_RELOGIO_MS = 15_000;
const HORIZONTE_MS = 24 * 60 * 60_000;

/**
 * Migration ainda não aplicada (coluna inexistente): para de consultar nesta
 * sessão (módulo = até recarregar a página), sem toast e sem erro no console.
 */
let colunaAusenteNestaSessao = false;

function lerStorage(chave: string): MapaTempo {
  try {
    return lerMapa(localStorage.getItem(chave));
  } catch {
    return {};
  }
}

function gravarStorage(chave: string, mapa: MapaTempo) {
  try {
    localStorage.setItem(chave, JSON.stringify(mapa));
  } catch {
    /* cota/modo privado: só vale nesta aba */
  }
}

/**
 * Avisos de "retirada prevista" das OS da loja (popup global do AppLayout).
 * - busca leve a cada 60 s (só com a aba visível), ao voltar o foco e ao reabrir o PWA;
 * - o disparo compara com Date.now() a cada 15 s (nada de setTimeout longo);
 * - dispensa/adiamento no localStorage, sincronizados entre abas (evento storage).
 * Mesma regra de loja/filial/funcionário da lista de OS (useOrdensServico).
 */
export function useAvisosRetiradaOS(ativo: boolean) {
  const { userId, empresaId, isFilial, carregando: identidadeCarregando } = useIdentidadeLeitura();
  const { isProprietario } = useEmpresa();
  const { isFuncionario, funcionarioId, permissoes, carregando: funcionarioCarregando } = useFuncionarioPermissoes();
  const [desligado, setDesligado] = useState(colunaAusenteNestaSessao);
  const verTodas = !!permissoes?.recursos?.ver_todas_os;
  const habilitado = ativo && !desligado && !!userId && !identidadeCarregando && !funcionarioCarregando;

  const consulta = useQuery({
    queryKey: ["os-avisos-retirada", userId, empresaId, isFilial, isProprietario, isFuncionario, verTodas, funcionarioId],
    enabled: habilitado,
    staleTime: 30_000,
    gcTime: 10 * 60_000,
    retry: false,
    refetchInterval: INTERVALO_BUSCA_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: async (): Promise<OSAvisoRetirada[]> => {
      const agora = Date.now();
      let query = supabase
        .from("ordens_servico")
        .select("id, numero_os, retirada_prevista_em, retirada_avisos_min, status, dispositivo_marca, dispositivo_modelo, cliente:clientes!ordens_servico_cliente_fkey(nome)")
        .eq("user_id", userId as string)
        .eq("is_teste", false)
        .is("deleted_at", null)
        .gte("retirada_prevista_em", new Date(agora - JANELA_RECUPERACAO_MS).toISOString())
        .lte("retirada_prevista_em", new Date(agora + HORIZONTE_MS).toISOString())
        .order("retirada_prevista_em", { ascending: true })
        .limit(50);

      // Mesmo filtro de loja da lista de OS (useOrdensServico.carregarOrdens, sem "mostrar filiais").
      if (!isFuncionario) {
        if (empresaId) {
          query = isFilial ? query.eq("empresa_id", empresaId) : query.or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
        } else if (isProprietario && !isFilial) {
          query = query.is("empresa_id", null);
        }
      } else if (empresaId) {
        query = isFilial ? query.eq("empresa_id", empresaId) : query.or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
      }
      if (isFuncionario && !verTodas && funcionarioId) {
        query = query.eq("funcionario_id", funcionarioId);
      }

      const { data, error } = await query;
      if (error) {
        if (ehErroColunaInexistente(error)) {
          colunaAusenteNestaSessao = true;
          setDesligado(true);
          return [];
        }
        // Outros erros (rede, sessão): sem toast; tenta de novo só no próximo ciclo de 60 s.
        throw new Error(error.message);
      }
      // Status filtrado aqui (lista pequena): "status NOT IN" no banco descartaria status NULL.
      return ((data ?? []) as unknown as OSAvisoRetirada[]).filter((o) => !o.status || !STATUS_SEM_AVISO.includes(o.status));
    },
  });

  // Relógio: a cada 15 s e ao voltar para a tela.
  const [agora, setAgora] = useState(() => Date.now());
  const refetchRef = useRef(consulta.refetch);
  refetchRef.current = consulta.refetch;
  const ultimaBuscaRef = useRef(0);
  ultimaBuscaRef.current = consulta.dataUpdatedAt;

  useEffect(() => {
    if (!habilitado) return;
    const tic = () => setAgora(Date.now());
    const timer = window.setInterval(tic, INTERVALO_RELOGIO_MS);
    // Foco da janela e PWA reaberto (pageshow): relógio na hora e busca, se a última tem mais de 15 s.
    const voltou = () => {
      tic();
      if (document.visibilityState === "visible" && Date.now() - ultimaBuscaRef.current > 15_000) void refetchRef.current();
    };
    window.addEventListener("focus", voltou);
    window.addEventListener("pageshow", voltou);
    document.addEventListener("visibilitychange", voltou);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", voltou);
      window.removeEventListener("pageshow", voltou);
      document.removeEventListener("visibilitychange", voltou);
    };
  }, [habilitado]);

  // Dispensados/adiados: localStorage + sincronização entre abas.
  const [dispensados, setDispensados] = useState<MapaTempo>(() => lerStorage(CHAVE_DISPENSADOS));
  const [adiados, setAdiados] = useState<MapaTempo>(() => lerStorage(CHAVE_ADIADOS));
  useEffect(() => {
    const aoMudar = (e: StorageEvent) => {
      if (e.key === null || e.key === CHAVE_DISPENSADOS) setDispensados(lerStorage(CHAVE_DISPENSADOS));
      if (e.key === null || e.key === CHAVE_ADIADOS) setAdiados(lerStorage(CHAVE_ADIADOS));
    };
    window.addEventListener("storage", aoMudar);
    return () => window.removeEventListener("storage", aoMudar);
  }, []);

  const dispensar = useCallback((aviso: AvisoVencido) => {
    const agoraMs = Date.now();
    // Relê do storage (outra aba pode ter gravado) antes de somar.
    const mapa = podarMapa(lerStorage(CHAVE_DISPENSADOS), agoraMs);
    for (const chave of aviso.chavesVencidas) mapa[chave] = agoraMs;
    gravarStorage(CHAVE_DISPENSADOS, mapa);
    setDispensados(mapa);
  }, []);

  const adiar = useCallback((aviso: AvisoRetiradaNaTela) => {
    const agoraMs = Date.now();
    const mapa = podarMapa(lerStorage(CHAVE_ADIADOS), agoraMs);
    if (aviso.os.retirada_prevista_em) mapa[chaveAdiamento(aviso.osId, aviso.os.retirada_prevista_em)] = agoraMs + ADIAR_MS;
    gravarStorage(CHAVE_ADIADOS, mapa);
    setAdiados(mapa);
    setAgora(agoraMs);
  }, []);

  const avisos = useMemo<AvisoRetiradaNaTela[]>(
    () => (habilitado ? avisosParaMostrar(consulta.data ?? [], agora, dispensados, adiados) : []),
    [habilitado, consulta.data, agora, dispensados, adiados],
  );

  return { avisos, agora, dispensar, adiar };
}
