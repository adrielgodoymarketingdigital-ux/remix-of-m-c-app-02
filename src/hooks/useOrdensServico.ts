import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { startOfMonth, endOfMonth, format } from "date-fns";
import { useFuncionarioPermissoes } from "./useFuncionarioPermissoes";
import { useEventDispatcher } from "./useEventDispatcher";
import { withRetry, classifyError, shouldSuppressToast } from "@/lib/supabase-retry";
import { dataHoje } from "@/lib/formatters";
import { useIdentidade, useIdentidadeLeitura } from "./useResolvedUserId";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { ajustarCaixasFechadosOS } from "@/lib/caixa/ajustarCaixasFechadosOS";
import { estornarEstoqueOS, ItemOSEstoque } from "@/lib/ordemServico/estoqueItensOS";
import { quitarContaReceberDaOS, lerContaDaOS } from "@/lib/ordemServico/quitarContaReceberDaOS";
import { lucroLinhaServico, totaisPecasOS } from "@/lib/ordemServico/totaisPecasOS";
import { type AdicionaisPorOS } from "@/lib/ordemServico/dispositivosAdicionaisOS";
import { filtrarOSPorBusca } from "@/lib/ordemServico/buscaListaOS";
import { buscarResumoAdicionaisLoja, precarregarDispositivosAdicionaisOS } from "./useOsDispositivosAdicionais";
import { empresaIdHerdado } from "@/lib/multiempresas/resolverLojaGravacao";
import { registrarParteAPrazoContaOS } from "@/lib/ordemServico/quitarContaReceberDaOS";
import { fatiasQuitacaoEntregaOS, lerSegundaFormaOS, planejarRecebimentoEntregaOS } from "@/lib/ordemServico/pagamentoOS";
import { consultarComSegundaFormaOS } from "@/lib/ordemServico/colunasPagamentoDuploOS";

export interface OrdemServico {
  id: string;
  numero_os: string;
  created_at: string;
  data_saida: string | null;
  /** "Data no caixa" do recebimento (DATE puro) — ver migration data_caixa. */
  data_caixa?: string | null;
  defeito_relatado: string;
  total: number | null;
  status: string | null;
  dispositivo_modelo: string;
  dispositivo_imei: string | null;
  dispositivo_tipo: string;
  dispositivo_marca: string;
  dispositivo_cor: string | null;
  dispositivo_numero_serie: string | null;
  senha_desbloqueio?: string | null;
  avarias?: unknown;
  cliente_id: string;
  funcionario_id: string | null;
  tipo_servico_id: string | null;
  tempo_garantia: number | null;
  localizacao_fisica?: string | null;
  is_teste?: boolean;
  empresa_id?: string | null;
  tipo_os?: string;
  origem_remessa_corporativa?: boolean;
  /** Código do canal (ver ORIGEM_LABELS); vem no select da listagem. */
  origem_cliente?: string | null;
  /** Código do tipo de mídia (ver MIDIA_LABELS); vem no select da listagem. */
  tipo_midia?: string | null;
  tempo_gasto_horas?: number | null;
  /** Horário combinado para retirar (só no select "*" dos detalhes; ausente antes da migration). */
  retirada_prevista_em?: string | null;
  retirada_avisos_min?: number[] | null;
  /** Saldo pago em duas formas (ausentes antes da migration 20261208120000 = uma forma). */
  forma_pagamento?: string | null;
  segunda_forma_pagamento?: string | null;
  valor_segunda_forma?: number | null;
  cliente?: {
    id: string;
    nome: string;
    telefone: string | null;
    cpf: string | null;
    endereco?: string | null;
    numero?: string | null;
    bairro?: string | null;
    cidade?: string | null;
    estado?: string | null;
    cep?: string | null;
    data_nascimento?: string | null;
  };
}

export interface ContadorOSMes {
  usadas: number;
  limite: number;
  percentual: number;
  ilimitado: boolean;
}

export const useOrdensServico = (mostrarOsFiliais = false) => {
  const [ordensBase, setOrdensBase] = useState<OrdemServico[]>([]);
  // Dispositivos adicionais por OS (selo "+1 aparelho" e busca). Vazio = como antes.
  const [adicionaisPorOs, setAdicionaisPorOs] = useState<AdicionaisPorOS>({});
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState("");
  const [statusFiltro, setStatusFiltro] = useState("todos");
  const [origemFiltro, setOrigemFiltro] = useState("todos");
  const [midiaFiltro, setMidiaFiltro] = useState("todos");
  const [tecnicoFiltro, setTecnicoFiltro] = useState("todos");
  const [somenteRemessaCorporativa, setSomenteRemessaCorporativa] = useState(false);
  const [dataInicio, setDataInicio] = useState<Date | undefined>(() => startOfMonth(new Date()));
  const [dataFim, setDataFim] = useState<Date | undefined>(() => endOfMonth(new Date()));
  const [mesFiltro, setMesFiltro] = useState(() => format(new Date(), "yyyy-MM"));
  const [contadorOSMes, setContadorOSMes] = useState<ContadorOSMes>({
    usadas: 0,
    limite: -1,
    percentual: 0,
    ilimitado: true,
  });
  const [lucroOrdensEntregues, setLucroOrdensEntregues] = useState<number | null>(null);
  const { toast } = useToast();
  const { lojaUserId, isFuncionario, funcionarioId, permissoes, carregando: funcionarioCarregando } = useFuncionarioPermissoes();
  const { dispatchEvent } = useEventDispatcher();
  const { userId: resolvedUserIdFromContext, empresaId: empresaFiltro, carregando: identidadeCarregando, isFilial } = useIdentidadeLeitura();
  const { isProprietario } = useEmpresa();
  const resolvedUserIdRef = useRef<string | null>(null);
  const empresaFiltroRef = useRef(empresaFiltro);
  const isFilialRef = useRef(isFilial);
  const isProprietarioRef = useRef(isProprietario);
  useEffect(() => { empresaFiltroRef.current = empresaFiltro; isFilialRef.current = isFilial; isProprietarioRef.current = isProprietario; }, [empresaFiltro, isFilial, isProprietario]);
  // O que GRAVA (importação por planilha: clientes e OS) e o ajuste de caixa
  // fechado continuam com a identidade de antes (useIdentidade). Só a leitura
  // usa a regra nova (useIdentidadeLeitura).
  const { empresaId: empresaAntiga, isFilial: isFilialAntiga } = useIdentidade();
  const empresaAntigaRef = useRef(empresaAntiga);
  const isFilialAntigaRef = useRef(isFilialAntiga);
  useEffect(() => {
    empresaAntigaRef.current = empresaAntiga;
    isFilialAntigaRef.current = isFilialAntiga;
  }, [empresaAntiga, isFilialAntiga]);
  const detalhesCacheRef = useRef<Record<string, OrdemServico>>({});

  const ordens = useMemo(() => {
    let resultado = ordensBase;

    resultado = filtrarOSPorBusca(resultado, busca, adicionaisPorOs);

    if (origemFiltro !== "todos") {
      resultado = resultado.filter((o: any) => (o.origem_cliente || "") === origemFiltro);
    }

    if (midiaFiltro !== "todos") {
      resultado = resultado.filter((o: any) => (o.tipo_midia || "") === midiaFiltro);
    }

    if (somenteRemessaCorporativa) {
      resultado = resultado.filter((o) => o.origem_remessa_corporativa === true);
    }

    if (tecnicoFiltro !== "todos") {
      resultado = tecnicoFiltro === "sem_tecnico"
        ? resultado.filter((o) => !o.funcionario_id)
        : resultado.filter((o) => o.funcionario_id === tecnicoFiltro);
    }

    return resultado;
  }, [busca, origemFiltro, midiaFiltro, somenteRemessaCorporativa, tecnicoFiltro, ordensBase, adicionaisPorOs]);

  useEffect(() => { resolvedUserIdRef.current = resolvedUserIdFromContext; }, [resolvedUserIdFromContext]);

  const resolverUserId = useCallback(async (): Promise<string | null> => {
    // Prioridade 1: userId já resolvido pelo useIdentidade (cobre gerente de filial, funcionário e proprietário)
    if (resolvedUserIdFromContext) {
      resolvedUserIdRef.current = resolvedUserIdFromContext;
      return resolvedUserIdFromContext;
    }
    // Prioridade 2: cache do ref (pode ter sido preenchido antes do estado React atualizar)
    if (resolvedUserIdRef.current) return resolvedUserIdRef.current;

    // Fallback síncrono para casos onde o contexto ainda não carregou
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const fallback = (isFuncionario && lojaUserId) ? lojaUserId : user.id;
    resolvedUserIdRef.current = fallback;
    return fallback;
  }, [resolvedUserIdFromContext, isFuncionario, lojaUserId]);

  const aplicarFiltroMes = (mes: string) => {
    setMesFiltro(mes);
    if (mes === "todos") {
      setDataInicio(undefined);
      setDataFim(undefined);
    } else {
      const [ano, mesNum] = mes.split("-").map(Number);
      const dataReferencia = new Date(ano, mesNum - 1, 1);
      setDataInicio(startOfMonth(dataReferencia));
      setDataFim(endOfMonth(dataReferencia));
    }
  };

  const handleDataInicioChange = (data: Date | undefined) => {
    setDataInicio(data);
    setMesFiltro("todos");
  };

  const handleDataFimChange = (data: Date | undefined) => {
    setDataFim(data);
    setMesFiltro("todos");
  };

  const carregarContadorOS = useCallback(async (limite: number) => {
    try {
      const userId = await resolverUserId();
      if (!userId) return;

      const inicioMes = startOfMonth(new Date());
      const fimMes = endOfMonth(new Date());

      const { count, error } = await supabase
        .from("ordens_servico")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("is_teste", false)
        .is("deleted_at", null)
        .gte("created_at", inicioMes.toISOString())
        .lte("created_at", fimMes.toISOString());

      if (error) throw error;

      const usadas = count || 0;
      const ilimitado = limite === -1;
      const percentual = ilimitado ? 0 : Math.min(100, (usadas / limite) * 100);

      setContadorOSMes({
        usadas,
        limite,
        percentual,
        ilimitado,
      });
    } catch (error) {
      console.error("Erro ao carregar contador de OS:", error);
    }
  }, [resolverUserId]);

  const carregarOrdens = useCallback(async () => {
    try {
      // Aguardar identidade e permissões de funcionário resolverem antes de carregar
      if (identidadeCarregando || funcionarioCarregando) return;

      setLoading(true);

      const userId = await resolverUserId();
      if (!userId) {
        setLoading(false);
        return;
      }

      // Em paralelo à lista e com o MESMO userId (dono da loja). Nunca rejeita.
      const resumoAdicionais = buscarResumoAdicionaisLoja(userId);

      const resultado = await withRetry(async () => {
        // Colunas da 2ª forma com o plano B: sem a migration, refaz sem elas.
        const { data, error } = await consultarComSegundaFormaOS<OrdemServico>((colunasSegundaForma) => {
          let query = supabase
            .from("ordens_servico")
            .select(`
              id,
              numero_os,
              created_at,
              data_saida,
              defeito_relatado,
              total,
              status,
              dispositivo_modelo,
              dispositivo_imei,
              dispositivo_tipo,
              dispositivo_marca,
              dispositivo_cor,
              dispositivo_numero_serie,
              cliente_id,
              funcionario_id,
              tipo_servico_id,
              tempo_garantia,
              is_teste,
              origem_cliente,
              tipo_midia,
              tipo_os,
              empresa_id,
              origem_remessa_corporativa,
              tempo_gasto_horas${colunasSegundaForma},
              cliente:clientes!ordens_servico_cliente_fkey(id, nome, telefone, cpf)
            `)
            .eq("user_id", userId)
            .eq("is_teste", false)
            .is("deleted_at", null);

          // Dono/gerente: filtro abaixo. Funcionário: a loja dele (filtroLeituraLoja) —
          // de filial = só a filial; da matriz = matriz + sem loja; matriz ilegível =
          // sem filtro de loja (como antes).
          if (!isFuncionario) {
            if (empresaFiltro) {
              if (isFilial) {
                query = query.eq("empresa_id", empresaFiltro);
              } else {
                query = query.or(`empresa_id.eq.${empresaFiltro},empresa_id.is.null`);
              }
            } else if (isProprietario && !isFilial) {
              // Proprietário com multiempresas mas sem filial selecionada:
              // mostrar só OS sem empresa_id (matriz) ou todas se mostrarOsFiliais
              if (!mostrarOsFiliais) {
                query = query.is("empresa_id", null);
              }
            }
            // Usuário sem multiempresas (isProprietario=false): sem filtro por empresa_id
          } else if (isFuncionario && empresaFiltro) {
            query = isFilial
              ? query.eq("empresa_id", empresaFiltro)
              : query.or(`empresa_id.eq.${empresaFiltro},empresa_id.is.null`);
          }

          // Se é funcionário e NÃO tem permissão de ver todas as OS, filtrar apenas as dele
          if (isFuncionario && !permissoes?.recursos?.ver_todas_os && funcionarioId) {
            query = query.eq("funcionario_id", funcionarioId);
          }

          // Ordenar por numero_os (sequencial e imutável) em vez de created_at,
          // que pode ser retroativo via "data de entrada" no formulário.
          query = query.order("numero_os", { ascending: false });

          if (statusFiltro !== "todos") {
            query = query.eq("status", statusFiltro as any);
          }

          if (dataInicio) {
            const inicioDia = new Date(dataInicio.getFullYear(), dataInicio.getMonth(), dataInicio.getDate(), 0, 0, 0, 0);
            query = query.gte("created_at", inicioDia.toISOString());
          }

          if (dataFim) {
            const fimDia = new Date(dataFim.getFullYear(), dataFim.getMonth(), dataFim.getDate(), 23, 59, 59, 999);
            query = query.lte("created_at", fimDia.toISOString());
          }

          return query;
        });
        if (error) throw error;
        return data || [];
      }, 'useOrdensServico.carregarOrdens');

      detalhesCacheRef.current = {};
      setAdicionaisPorOs(await resumoAdicionais);
      setOrdensBase(resultado as OrdemServico[]);
    } catch (error) {
      if (!shouldSuppressToast(error)) {
        const { userMessage } = classifyError(error);
        toast({
          title: "Erro ao carregar ordens",
          description: userMessage,
          variant: "destructive",
        });
      }
    } finally {
      setLoading(false);
    }
  }, [statusFiltro, dataInicio, dataFim, toast, resolverUserId, isFuncionario, permissoes, funcionarioId, empresaFiltro, identidadeCarregando, funcionarioCarregando, isFilial, isProprietario, mostrarOsFiliais]);

  const buscarOrdemCompleta = useCallback(async (id: string, forcarAtualizacao = false): Promise<OrdemServico | null> => {
    // Adicionais da OS vão para o cache do React Query junto com a OS: quem abre
    // (detalhes, impressão, recibo, WhatsApp) já os encontra. Nunca rejeita.
    const adicionaisProntos = precarregarDispositivosAdicionaisOS(queryClient, id, forcarAtualizacao);
    if (!forcarAtualizacao && detalhesCacheRef.current[id]) {
      await adicionaisProntos;
      return detalhesCacheRef.current[id];
    }

    try {
      const userId = await resolverUserId();
      if (!userId) return null;

      const [{ data, error }] = await Promise.all([
        supabase
          .from("ordens_servico")
          .select(`
            *,
            cliente:clientes!ordens_servico_cliente_fkey(*)
          `)
          .eq("id", id)
          .eq("user_id", userId)
          .is("deleted_at", null)
          .single(),
        adicionaisProntos,
      ]);

      if (error) throw error;
      detalhesCacheRef.current[id] = data as OrdemServico;
      return data as OrdemServico;
    } catch (error) {
      if (!shouldSuppressToast(error)) {
        const { userMessage } = classifyError(error);
        toast({
          title: "Erro ao abrir ordem",
          description: userMessage,
          variant: "destructive",
        });
      }
      return null;
    }
  }, [resolverUserId, toast, queryClient]);

  const carregarLucroOrdensEntregues = useCallback(async () => {
    try {
      const userId = await resolverUserId();
      if (!userId) return;

      let query = supabase
        .from("ordens_servico")
        .select("avarias, total")
        .eq("user_id", userId)
        .in("status", ["entregue", "garantia"])
        .eq("is_teste", false)
        .is("deleted_at", null);

      if (empresaFiltroRef.current) {
        if (isFilialRef.current) {
          query = (query as any).eq("empresa_id", empresaFiltroRef.current);
        } else {
          query = (query as any).or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`);
        }
      } else if (isProprietarioRef.current && !isFilialRef.current) {
        query = (query as any).is("empresa_id", null);
      }

      if (origemFiltro !== "todos") {
        query = (query as any).eq("origem_cliente", origemFiltro);
      }

      if (midiaFiltro !== "todos") {
        query = (query as any).eq("tipo_midia", midiaFiltro);
      }

      if (dataInicio) {
        const inicioDia = new Date(dataInicio.getFullYear(), dataInicio.getMonth(), dataInicio.getDate(), 0, 0, 0, 0);
        query = query.gte("created_at", inicioDia.toISOString());
      }

      if (dataFim) {
        const fimDia = new Date(dataFim.getFullYear(), dataFim.getMonth(), dataFim.getDate(), 23, 59, 59, 999);
        query = query.lte("created_at", fimDia.toISOString());
      }

      const { data, error } = await query;
      if (error) throw error;

      const lucro = (data || []).reduce((acc, ordem: any) => {
        const servicos = ordem?.avarias?.servicos_realizados || [];
        // Peças/produtos usados na OS: preço cobrado − custo (antes ficavam de fora)
        const { receita: receitaPecas, custo: custoPecas } = totaisPecasOS(ordem?.avarias);
        if (servicos.length > 0) {
          // OS com serviços registrados: lucro de cada serviço + peças avulsas.
          // Serviço com peça repassada pelo custo → lucro = mão de obra.
          const lucroServicos = servicos.reduce((sum: number, s: any) => sum + lucroLinhaServico(s), 0);
          return acc + lucroServicos + (receitaPecas - custoPecas);
        }
        // OS sem serviços (ex: importadas): o total já inclui as peças; desconta o custo delas
        return acc + Number(ordem.total || 0) - custoPecas;
      }, 0);

      setLucroOrdensEntregues(lucro);
    } catch (error) {
      console.error("Erro ao carregar lucro das ordens:", error);
      setLucroOrdensEntregues(null);
    }
  }, [resolverUserId, dataInicio, dataFim, origemFiltro, midiaFiltro]);

  const excluirOrdem = async (id: string) => {
    try {
      const userId = await resolverUserId();
      
      if (!userId) {
        toast({
          title: "Erro de autenticação",
          description: "Por favor, faça login novamente.",
          variant: "destructive",
        });
        return;
      }

      // Buscar numero_os antes de excluir para limpar contas vinculadas
      const { data: osData } = await supabase
        .from("ordens_servico")
        .select("numero_os")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle();

      // Soft delete: preencher deleted_at e deleted_by ao invés de excluir
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("ordens_servico")
        .update({
          deleted_at: new Date().toISOString(),
          deleted_by: user?.id || userId,
        } as any)
        .eq("id", id)
        .eq("user_id", userId);

      if (error) throw error;

      // Remover contas a receber vinculadas à OS excluída
      if (osData?.numero_os) {
        await supabase
          .from("contas")
          .delete()
          .eq("user_id", userId)
          .eq("os_numero", osData.numero_os)
          .eq("tipo", "receber");
      }

      toast({
        title: "Ordem excluída",
        description: "A ordem de serviço foi excluída com sucesso.",
      });

      await carregarOrdens();
      await carregarLucroOrdensEntregues();
    } catch (error) {
      console.error("Erro ao excluir ordem:", error);
      toast({
        title: "Erro ao excluir",
        description: "Não foi possível excluir a ordem de serviço.",
        variant: "destructive",
      });
    }
  };

  const atualizarStatus = async (id: string, novoStatus: string, dataRecebimento?: string) => {
    try {
      // Resolver userId via função do banco (mais confiável que estado React)
      const userId = await resolverUserId();
      
      if (!userId) {
        toast({
          title: "Erro de autenticação",
          description: "Por favor, faça login novamente.",
          variant: "destructive",
        });
        return;
      }
      
      console.log("atualizarStatus - userId resolvido via RPC:", userId, "isFuncionario:", isFuncionario, "lojaUserId:", lojaUserId);

      // 2. Buscar a ordem completa (somente do usuário atual)
      const empresaId = empresaFiltroRef.current;
      let qSelect = supabase
        .from("ordens_servico")
        .select(`
          *,
          cliente:clientes!ordens_servico_cliente_fkey(nome)
        `)
        .eq("id", id)
        .eq("user_id", userId);
      if (empresaId) {
        if (isFilialRef.current) {
          qSelect = (qSelect as any).eq("empresa_id", empresaId);
        } else {
          qSelect = (qSelect as any).or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
        }
      } else if (isProprietarioRef.current && !isFilialRef.current) {
        qSelect = (qSelect as any).is("empresa_id", null);
      }
      const { data: ordem, error: ordemError } = await (qSelect as any).single();

      if (ordemError) throw ordemError;
      if (!ordem) throw new Error("Ordem não encontrada");

      const statusAnterior = ordem.status;
      const valorOrdem = ordem.total || 0;

      // 3. Atualizar o status da ordem (somente do usuário atual)
      const updateData: any = { status: novoStatus as any };

      // Preencher data_saida + "Data no caixa" quando status muda para "entregue"
      if (novoStatus === "entregue") {
        updateData.data_saida = dataRecebimento
          ? `${dataRecebimento}T${new Date().toTimeString().split(" ")[0]}`
          : new Date().toISOString();
        updateData.data_caixa = dataRecebimento || dataHoje();
      }
      // Limpar data_saida + data_caixa se sair de "entregue" para outro status
      if (statusAnterior === "entregue" && novoStatus !== "entregue" && novoStatus !== "garantia") {
        updateData.data_saida = null;
        updateData.data_caixa = null;
      }
      // Ao ir para garantia, NUNCA alterar data_saida — preservar sempre o valor original
      // A data_saida representa quando a OS foi entregue ao cliente, não quando entrou em garantia
      if (novoStatus === "garantia") {
        // Não alterar data_saida — remover qualquer modificação que possa ter sido adicionada
        delete updateData.data_saida;
      }

      let qUpdate = supabase
        .from("ordens_servico")
        .update(updateData)
        .eq("id", id)
        .eq("user_id", userId);
      if (empresaId) {
        if (isFilialRef.current) {
          qUpdate = (qUpdate as any).eq("empresa_id", empresaId);
        } else {
          qUpdate = (qUpdate as any).or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
        }
      } else if (isProprietarioRef.current && !isFilialRef.current) {
        qUpdate = (qUpdate as any).is("empresa_id", null);
      }
      const { error: updateError, data: updateResult } = await (qUpdate as any).select("id");

      if (updateError) throw updateError;
      if (!updateResult || updateResult.length === 0) {
        console.error("atualizarStatus - Nenhuma linha atualizada. id:", id, "userId:", userId);
        throw new Error("Nenhuma ordem foi atualizada. Verifique as permissões.");
      }

      // Disparar evento de notificação automática IMEDIATAMENTE após update bem-sucedido
      // (antes de carregarOrdens e processamento financeiro para evitar cancelamento por re-render)
      dispatchEvent("SERVICE_ORDER_UPDATED", {
        numero_os: ordem.numero_os,
        status: novoStatus,
      });

      // Recarregar ordens e lucros após disparar notificação
      await carregarOrdens();
      await carregarLucroOrdensEntregues();

      // 4. Integração com o financeiro baseado no novo status (em try-catch separado para não bloquear a UI)
      try {
        // Status "garantia" não gera nem altera lançamentos financeiros
        if (novoStatus !== "garantia") {
        // 4.1 Se mudou para "aguardando_retirada" ou "em_andamento" → criar conta a receber (pendente)
        const statusQueGeraConta = ["aguardando_retirada", "em_andamento"];
        const statusAnteriorNaoGerava = !statusQueGeraConta.includes(statusAnterior || "");
        if (statusQueGeraConta.includes(novoStatus) && statusAnteriorNaoGerava) {
          const { data: contaExistenteCheck } = await supabase
            .from("contas")
            .select("id")
            .eq("user_id", userId)
            .eq("os_numero", ordem.numero_os)
            .eq("tipo", "receber")
            .maybeSingle();

          if (!contaExistenteCheck) {
            const avariasParaConta = ordem.avarias as any;
            const entradaPaga = avariasParaConta?.dados_pagamento?.entrada || 0;
            const saldoAReceber = valorOrdem - entradaPaga;

            await supabase.from("contas").insert({
              nome: `OS ${ordem.numero_os} - ${ordem.cliente?.nome || 'Cliente'}`,
              tipo: "receber",
              valor: saldoAReceber > 0 ? saldoAReceber : valorOrdem,
              data: dataHoje(),
              status: "pendente",
              recorrente: false,
              categoria: "Serviços",
              descricao: `Ordem de Serviço ${ordem.numero_os} - ${ordem.defeito_relatado}${entradaPaga > 0 ? ` (Entrada paga: R$ ${entradaPaga.toFixed(2)})` : ''}`,
              user_id: userId,
              // Conta da OS herda a loja da OS.
              empresa_id: empresaIdHerdado(ordem),
              os_numero: ordem.numero_os,
              valor_pago: entradaPaga > 0 ? entradaPaga : null,
            });
          }
        }

        // 4.2 Se mudou para "entregue" → criar/atualizar conta como recebida
        // Saldo em duas formas com uma parte a prazo: só essa parte fica pendente
        // (a conta registra entrada + parte paga). Sem 2ª forma o bloco abaixo é
        // o de sempre; com 2ª forma e nada a prazo, ele também (quita).
        const planoDuasFormas = novoStatus === "entregue" && statusAnterior !== "entregue" && lerSegundaFormaOS(ordem)
          ? planejarRecebimentoEntregaOS(ordem)
          : null;
        if (planoDuasFormas?.modo === "manter_pendente" && ordem.numero_os) {
          const dadosPagParcial = (ordem.avarias as { dados_pagamento?: { data_vencimento_prazo?: string | null } } | null)?.dados_pagamento;
          const vencimentoParcial = dadosPagParcial?.data_vencimento_prazo && dadosPagParcial.data_vencimento_prazo !== "sem_prazo"
            ? dadosPagParcial.data_vencimento_prazo
            : null;
          const resultadoParcial = await registrarParteAPrazoContaOS({
            userId,
            numeroOS: ordem.numero_os,
            total: valorOrdem,
            valorAPrazo: planoDuasFormas.valorAPrazo,
            recebidoAteAgora: planoDuasFormas.recebidoAteAgora,
            formaRecebida: planoDuasFormas.fatias.find((f) => f.forma !== planoDuasFormas.formaAPrazo)?.forma ?? null,
            dataRecebimento: dataRecebimento || dataHoje(),
            dataVencimento: vencimentoParcial,
            novaConta: {
              nome: `OS ${ordem.numero_os} - ${ordem.cliente?.nome || 'Cliente'}`,
              recorrente: false,
              categoria: "Serviços",
              descricao: `Ordem de Serviço ${ordem.numero_os} - ${ordem.defeito_relatado}`,
              user_id: userId,
              empresa_id: empresaIdHerdado(ordem),
            },
          });
          if (resultadoParcial.status === "erro") throw new Error(resultadoParcial.mensagem);
        } else if (novoStatus === "entregue" && statusAnterior !== "entregue") {
          const avariasData = ordem.avarias as any;
          const formaPagamento = avariasData?.dados_pagamento?.forma;
          const deveMarcarRecebido = formaPagamento !== 'a_prazo';
          const entradaPagaSaida = avariasData?.dados_pagamento?.entrada || 0;
          const saldoAReceberSaida = valorOrdem - entradaPagaSaida;
          const valorAReceberFinal = saldoAReceberSaida > 0 ? saldoAReceberSaida : valorOrdem;

          const dataRecebimentoFinal = dataRecebimento || dataHoje();

          // Conta já recebida em Contas → nada (antes nascia uma 2ª conta "recebido").
          if (deveMarcarRecebido && ordem.numero_os) {
            const resultadoConta = await quitarContaReceberDaOS({
              userId,
              numeroOS: ordem.numero_os,
              modo: "quitar",
              dataRecebimento: dataRecebimentoFinal,
              formaPagamento: formaPagamento ?? null,
              // Duas formas pagas (nada a prazo): uma linha por forma; uma forma → undefined.
              fatiasPagamento: fatiasQuitacaoEntregaOS(planoDuasFormas),
              camposConta: { data: dataRecebimentoFinal },
              novaConta: {
                nome: `OS ${ordem.numero_os} - ${ordem.cliente?.nome || 'Cliente'}`,
                tipo: "receber",
                valor: valorAReceberFinal,
                valor_pago: entradaPagaSaida > 0 ? entradaPagaSaida : null,
                data: dataRecebimentoFinal,
                data_pagamento: dataRecebimentoFinal,
                status: "recebido",
                recorrente: false,
                categoria: "Serviços",
                descricao: `Ordem de Serviço ${ordem.numero_os} - ${ordem.defeito_relatado}`,
                user_id: userId,
                // Conta da OS herda a loja da OS.
                empresa_id: empresaIdHerdado(ordem),
                os_numero: ordem.numero_os,
              },
            });
            if (resultadoConta.status === "erro") throw new Error(resultadoConta.mensagem);
          }
        }

        // 4.2.1 Se saiu de "entregue" para outro status (exceto estornado) → reverter conta para pendente
        if (statusAnterior === "entregue" && novoStatus !== "entregue" && novoStatus !== "estornado" && novoStatus !== "garantia") {
          const { data: contaRecebida } = await supabase
            .from("contas")
            .select("id")
            .eq("user_id", userId)
            .eq("os_numero", ordem.numero_os)
            .eq("tipo", "receber")
            .eq("status", "recebido")
            .maybeSingle();

          if (contaRecebida) {
            await supabase
              .from("contas")
              .update({ status: "pendente" })
              .eq("id", contaRecebida.id);
          }
        }

        // 4.3 Se mudou para "estornado" → reverter financeiro e devolver peças ao estoque
        if (novoStatus === "estornado" && statusAnterior !== "estornado") {
          await supabase
            .from("contas")
            .delete()
            .eq("user_id", userId)
            .ilike("nome", `%OS ${ordem.numero_os}%`)
            .eq("tipo", "receber");

          // Devolve só o que de fato foi baixado (linhas "utilizado na OS" ativas),
          // não tudo o que está no registro — itens adicionados em edições antigas
          // nunca baixaram estoque e devolvê-los inflaria o estoque.
          const produtosUtilizados = ((ordem.avarias as { produtos_utilizados?: ItemOSEstoque[] } | null)?.produtos_utilizados) ?? [];
          if (produtosUtilizados.length > 0 && ordem.numero_os) {
            await estornarEstoqueOS(userId, ordem.numero_os, produtosUtilizados);
          }

          toast({
            title: "Ordem estornada",
            description: "O valor foi removido dos relatórios e as peças foram devolvidas ao estoque.",
          });
        } else {
          toast({
            title: "Status atualizado",
            description: "O status da ordem foi atualizado com sucesso.",
          });
        }
        }

      } catch (finError) {
        console.error("Erro na integração financeira (status já atualizado):", finError);
        toast({
          title: "Status atualizado",
          description: "Status alterado, mas houve um erro ao atualizar o financeiro.",
        });
      }

      // Ajuste retroativo de caixa(s) FECHADO(s): só quando a transição
      // envolve "entregue" (passou a ser / deixou de ser). Caixa aberto se
      // resolve no próprio fechamento. Nunca bloqueia o fluxo.
      if (novoStatus === "entregue" || statusAnterior === "entregue") {
        try {
          // Com contas duplicadas o .maybeSingle() devolvia null.
          const contaAtualOS = ordem.numero_os ? await lerContaDaOS(userId, ordem.numero_os) : null;

          const dataCaixaDepois =
            novoStatus === "entregue"
              ? (dataRecebimento || dataHoje())
              : (novoStatus !== "garantia" ? null : (ordem.data_caixa ?? null));

          await ajustarCaixasFechadosOS({
            ordemAntes: { ...ordem, status: statusAnterior },
            ordemDepois: { ...ordem, status: novoStatus, data_caixa: dataCaixaDepois },
            statusContaAntes: statusAnterior === "entregue" ? "recebido" : null,
            statusContaDepois: contaAtualOS?.status ?? null,
            userIdCaixa: userId,
            empresaId: empresaAntigaRef.current ?? null,
          });
        } catch (ajusteErr) {
          console.error("[atualizarStatus] ajuste de caixa fechado falhou:", ajusteErr);
        }
      }
    } catch (error) {
      console.error("Erro ao atualizar status:", error);
      toast({
        title: "Erro ao atualizar",
        description: "Não foi possível atualizar o status da ordem.",
        variant: "destructive",
      });
    }
  };

  useEffect(() => {
    carregarOrdens();
  }, [carregarOrdens]);

  useEffect(() => {
    carregarLucroOrdensEntregues();
  }, [carregarLucroOrdensEntregues]);

  // Forçar re-fetch do lucro ao trocar empresa (empresaFiltro muda mas carregarLucroOrdensEntregues pode não mudar de referência)
  useEffect(() => {
    carregarLucroOrdensEntregues();
  }, [empresaFiltro]); // eslint-disable-line react-hooks/exhaustive-deps

  const importarOSEmLote = async (ordens: Array<{
    cliente_nome: string;
    cliente_telefone?: string;
    dispositivo_tipo: string;
    dispositivo_marca: string;
    dispositivo_modelo: string;
    dispositivo_imei?: string;
    dispositivo_cor?: string;
    defeito_relatado: string;
    status?: string;
    total?: number;
    data_abertura?: string;
  }>): Promise<{ inseridas: number; clientesCriados: number; erros: number }> => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error("Sessão expirada");

    const userId = await resolverUserId();

    // Garantir empresa_id correto para gerentes de filial, mesmo se o ref ainda não carregou
    let empresaIdParaImport = empresaAntigaRef.current;
    if (!empresaIdParaImport) {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: gerenteData } = await supabase
          .from('empresa_usuarios')
          .select('empresa_id')
          .eq('gerente_id', user.id)
          .maybeSingle();
        if (gerenteData?.empresa_id) empresaIdParaImport = gerenteData.empresa_id;
      }
    }

    let inseridas = 0;
    let clientesCriados = 0;
    let erros = 0;
    let primeiroErroMsg: string | null = null;

    // Helper: converte data da planilha (vários formatos) para ISO string ou null
    const parsearData = (raw: string | undefined): string | null => {
      if (!raw || raw.trim() === '') return null;
      const s = raw.trim();

      // Formato ISO: YYYY-MM-DD ou YYYY-MM-DDTHH:mm...
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
        const d = new Date(s);
        return isNaN(d.getTime()) ? null : d.toISOString();
      }

      // Formato BR: DD/MM/YYYY ou DD/MM/AAAA
      const brMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (brMatch) {
        const [, dd, mm, yyyy] = brMatch;
        const d = new Date(`${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`);
        return isNaN(d.getTime()) ? null : d.toISOString();
      }

      // Número serial do Excel (dias desde 1900-01-01, com ajuste do bug do ano 1900)
      if (/^\d+$/.test(s) || /^\d+\.\d+$/.test(s)) {
        const serial = parseFloat(s);
        if (serial > 1000 && serial < 100000) {
          // Fórmula de conversão do serial do Excel para Date JS
          const d = new Date((serial - 25569) * 86400 * 1000);
          return isNaN(d.getTime()) ? null : d.toISOString();
        }
      }

      // Tentar parse genérico como último recurso
      const d = new Date(s);
      return isNaN(d.getTime()) ? null : d.toISOString();
    };

    // empresa_id para clientes novos: filial se ativa, senão busca a matriz
    let empresaIdCliente: string | null = null;
    if (isFilialAntigaRef.current && empresaIdParaImport) {
      empresaIdCliente = empresaIdParaImport;
    } else {
      const { data: empresaMatriz } = await supabase
        .from("empresas")
        .select("id")
        .eq("proprietario_id", userId)
        .eq("tipo", "matriz")
        .maybeSingle();
      empresaIdCliente = empresaMatriz?.id ?? null;
    }

    // Cache de clientes existentes — filtrado pela empresa se em contexto de filial
    let queryClientes = supabase
      .from("clientes")
      .select("id, nome, telefone")
      .eq("user_id", userId)
      .is("deleted_at", null);
    if (isFilialAntigaRef.current && empresaIdCliente) {
      queryClientes = queryClientes.eq("empresa_id", empresaIdCliente);
    }
    const { data: clientesExistentes } = await queryClientes;

    const normNome = (s: string) =>
      s.toLowerCase().trim()
       .normalize("NFD").replace(/[̀-ͯ]/g, "")
       .replace(/\s+/g, " ");
    const normTel = (s?: string | null) =>
      s ? s.replace(/\D/g, "") : null;

    const cacheNome = new Map<string, string>();
    const cacheTel  = new Map<string, string>();
    clientesExistentes?.forEach(c => {
      cacheNome.set(normNome(c.nome), c.id);
      const tel = normTel(c.telefone);
      if (tel && tel.length >= 8) cacheTel.set(tel, c.id);
    });

    for (const os of ordens) {
      try {
        // Buscar cliente existente por nome normalizado ou por telefone
        const nomeKey = normNome(os.cliente_nome);
        const telKey  = normTel(os.cliente_telefone);
        let clienteId = cacheNome.get(nomeKey)
          ?? (telKey && telKey.length >= 8 ? cacheTel.get(telKey) : undefined);

        if (!clienteId) {
          const { data: novoCliente, error: errCliente } = await supabase
            .from("clientes")
            .insert({
              nome: os.cliente_nome,
              telefone: os.cliente_telefone || null,
              user_id: userId,
              empresa_id: empresaIdCliente,
            })
            .select("id")
            .single();

          if (errCliente || !novoCliente) {
            console.error("Erro ao criar cliente:", errCliente);
            erros++;
            continue;
          }
          clienteId = novoCliente.id;
          cacheNome.set(nomeKey, clienteId);
          if (telKey && telKey.length >= 8) cacheTel.set(telKey, clienteId);
          clientesCriados++;
        }

        // Mapear status — slugs válidos: aguardando_aprovacao, em_andamento, finalizado,
        // aguardando_retirada, entregue, cancelada, garantia, estornado
        let statusFinal = 'aguardando_aprovacao';
        if (os.status) {
          const normalize = (v: string) =>
            v.toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
          const s = normalize(os.status);
          const statusMap: Record<string, string> = {
            // aguardando_aprovacao
            'aguardando_aprovacao': 'aguardando_aprovacao',
            'aguardando aprovacao': 'aguardando_aprovacao',
            'aguardando': 'aguardando_aprovacao',
            'aberta': 'aguardando_aprovacao',
            'aberto': 'aguardando_aprovacao',
            'orcamento': 'aguardando_aprovacao',
            'aprovado': 'aguardando_aprovacao',
            'aprovada': 'aguardando_aprovacao',
            'pendente': 'aguardando_aprovacao',
            // em_andamento
            'em_andamento': 'em_andamento',
            'em andamento': 'em_andamento',
            'andamento': 'em_andamento',
            'em_servico': 'em_andamento',
            'em servico': 'em_andamento',
            // finalizado
            'finalizado': 'finalizado',
            'finalizada': 'finalizado',
            'concluido': 'finalizado',
            'concluida': 'finalizado',
            'pronto': 'finalizado',
            // aguardando_retirada
            'aguardando_retirada': 'aguardando_retirada',
            'aguardando retirada': 'aguardando_retirada',
            'retirada': 'aguardando_retirada',
            // entregue
            'entregue': 'entregue',
            'entregues': 'entregue',
            'entregado': 'entregue',
            'entregada': 'entregue',
            'servico entregue': 'entregue',
            'servico entregues': 'entregue',
            // cancelada
            'cancelada': 'cancelada',
            'cancelado': 'cancelada',
            'cancelar': 'cancelada',
            // garantia
            'garantia': 'garantia',
            'em_garantia': 'garantia',
            'em garantia': 'garantia',
            // estornado
            'estornado': 'estornado',
            'estornada': 'estornado',
          };
          statusFinal = statusMap[s] || 'aguardando_aprovacao';
          if (!statusMap[s]) {
            console.warn('[importarOS] status não reconhecido:', JSON.stringify(os.status), '=> normalizado:', JSON.stringify(s));
          }
        }

        // Parsear data com suporte a formatos BR (DD/MM/AAAA) e serial do Excel
        const createdAtISO = parsearData(os.data_abertura);

        // Não chamar generate_os_number via RPC: deixar o trigger gerar o número.
        // Isso evita que o contador seja desperdiçado quando o INSERT falha.
        const insertPayload: Record<string, unknown> = {
          cliente_id: clienteId,
          user_id: userId,
          dispositivo_tipo: os.dispositivo_tipo || 'celular',
          dispositivo_marca: os.dispositivo_marca,
          dispositivo_modelo: os.dispositivo_modelo,
          dispositivo_imei: os.dispositivo_imei || null,
          dispositivo_cor: os.dispositivo_cor || null,
          defeito_relatado: os.defeito_relatado,
          status: statusFinal,
          total: (os.total != null && os.total > 0) ? os.total : null,
        };

        // Mesmo padrão de atualizarStatus: ao importar já como "entregue", sem
        // uma data de saída própria na planilha, preencher com o momento da
        // importação — nunca deixar status='entregue' com data_saida nula
        // (isso quebra o fechamento de caixa e o filtro de comissão por
        // "data de entrega", que dependem de data_saida estar preenchida).
        // data_saida_estimada=true deixa marcado que essa data é o momento da
        // importação, não a data real de entrega (que a planilha não traz).
        if (statusFinal === 'entregue') {
          insertPayload.data_saida = new Date().toISOString();
          insertPayload.data_caixa = dataHoje();
          insertPayload.avarias = { data_saida_estimada: true };
        }

        // Incluir empresa_id para que a OS apareça na filial correta (gerente de filial ou empresa ativa)
        if (empresaIdParaImport) {
          insertPayload.empresa_id = empresaIdParaImport;
        }

        // Incluir funcionario_id quando o usuário logado é funcionário
        if (isFuncionario && funcionarioId) {
          insertPayload.funcionario_id = funcionarioId;
        }

        // Só incluir created_at se a data for válida; caso contrário usa o default do banco
        if (createdAtISO) {
          insertPayload.created_at = createdAtISO;
        }

        const { error: insertErr } = await supabase.from("ordens_servico").insert([insertPayload]);

        if (insertErr) {
          console.error("Erro ao inserir OS:", JSON.stringify(insertErr), "payload:", JSON.stringify(insertPayload));
          if (!primeiroErroMsg) primeiroErroMsg = insertErr.message || JSON.stringify(insertErr);
          erros++;
        } else {
          inseridas++;
        }
      } catch (e) {
        console.error("Erro ao processar OS:", e);
        erros++;
      }
    }

    await carregarOrdens();

    // Se nada foi inserido e há erros, lançar exceção com o primeiro erro para o dialog exibir
    if (inseridas === 0 && erros > 0 && primeiroErroMsg) {
      throw new Error(`Falha ao importar: ${primeiroErroMsg}`);
    }

    return { inseridas, clientesCriados, erros };
  };

  return {
    ordens,
    adicionaisPorOs,
    loading,
    busca,
    setBusca,
    statusFiltro,
    setStatusFiltro,
    origemFiltro,
    setOrigemFiltro,
    midiaFiltro,
    setMidiaFiltro,
    tecnicoFiltro,
    setTecnicoFiltro,
    somenteRemessaCorporativa,
    setSomenteRemessaCorporativa,
    dataInicio,
    setDataInicio: handleDataInicioChange,
    dataFim,
    setDataFim: handleDataFimChange,
    mesFiltro,
    aplicarFiltroMes,
    carregarOrdens,
    buscarOrdemCompleta,
    excluirOrdem,
    atualizarStatus,
    contadorOSMes,
    carregarContadorOS,
    lucroOrdensEntregues,
    carregarLucroOrdensEntregues,
    importarOSEmLote,
  };
};
