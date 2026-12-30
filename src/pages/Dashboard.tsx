import { useState, useEffect, useMemo, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/layout/AppLayout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChartNoAxesCombined, DollarSign, Package, Smartphone, Wrench, TrendingUp, Crown, Sparkles, AlertTriangle, Percent, TrendingDown, Wallet, Moon, Sun, CalendarIcon, CreditCard, Activity, Zap, ClipboardList, Users, AlertOctagon, ArrowUpRight, ArrowDownRight, ChevronRight, Eye } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { useAssinatura } from "@/hooks/useAssinatura";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { TrialBanner } from "@/components/trial/TrialBanner";
import { FreeTrialTimer } from "@/components/trial/FreeTrialTimer";
import { BannerAtivarNotificacoes } from "@/components/dashboard/BannerAtivarNotificacoes";
import { FormatoMoedaProvider, ValorMonetario } from "@/components/ui/valor-monetario";
import { useFormatadores } from "@/hooks/useFormatadores";
const GraficosDashboard = lazy(() => import("@/components/dashboard/GraficosDashboard").then(m => ({ default: m.GraficosDashboard })));
import { CardAvisosSistema } from "@/components/dashboard/CardAvisosSistema";
import { CartaoAtiveNotas } from "@/components/fiscal/CartaoAtiveNotas";
import { BannerNfeEmBreve } from "@/components/dashboard/BannerNfeEmBreve";
import { CardFeedback } from "@/components/dashboard/CardFeedback";
import { CardCotacaoDolar } from "@/components/dashboard/CardCotacaoDolar";
import { CardPlanoDesktop } from "@/components/dashboard/desktop/CardPlanoDesktop";
import { CardsHojeDesktop } from "@/components/dashboard/desktop/CardsHojeDesktop";
import { HeroFaturamentoDesktop } from "@/components/dashboard/desktop/HeroFaturamentoDesktop";
import { AtalhoRelatorioDoDia } from "@/components/relatorios/AtalhoRelatorioDoDia";
import { KpisDesktop } from "@/components/dashboard/desktop/KpisDesktop";

import { SecaoVendasPeriodo } from "@/components/dashboard/SecaoVendasPeriodo";
import { TutorialAutoStart } from "@/components/tutorial/TutorialAutoStart";
import { CardPrimeirosPassos } from "@/components/onboarding/CardPrimeirosPassos";
import { useRelatorios } from "@/hooks/useRelatorios";
import { distribuirCustoParcelasGrupo, getFinancialQueryDateBounds, getVendaCustoTotal, getVendaReceitaLiquida, isVendaInFinancialPeriod, getValorFaturavelOS, isPagamentoDuploSecundario, deveContarSecundarioNoLucro, filtrarVendasDoHoje } from "@/lib/vendasFinanceiras";
import { consultarComSegundaFormaOS, type LinhaOSComSegundaForma } from "@/lib/ordemServico/colunasPagamentoDuploOS";
import { dataBrasiliaISO, limitesDiaBrasilia } from "@/lib/dataBrasilia";
import { faturamentoPersonalizado, useCoresPersonalizadas } from "@/hooks/useCoresPersonalizadas";
import { useIsDesktop } from "@/hooks/use-mobile";
import { useIdentidadeLeitura } from "@/hooks/useResolvedUserId";
import { useDashboardResumo } from "@/hooks/useDashboardResumo";
import { useCotacaoDolar } from "@/hooks/useCotacaoDolar";
import { getSerieHistorica7Dias, getSerieHistoricaPeriodo, somarSeriePeriodo, type PontoSerieDiaria } from "@/lib/serieHistorica";
import { calcularVariacaoPercentual } from "@/lib/variacaoPercentual";
import { periodoComparacaoMesAnterior } from "@/lib/periodoComparacao";
import { Sparkline } from "@/components/dashboard/Sparkline";
import { getInfoPlanoCompacto } from "@/components/dashboard/StatusPlanoCompacto";
import { DASHBOARD_HEADER_SLOT_ID } from "@/contexts/DashboardHeaderContext";
import { AvisoCustoNaoConfirmado } from "@/components/financeiro/AvisoCustoNaoConfirmado";
import { totaisPecasOS } from "@/lib/ordemServico/totaisPecasOS";

// Hero do computador para quem nunca personalizou a cor do card de faturamento.
const GRADIENTE_HERO_PADRAO = "linear-gradient(115deg, #102b78, #0650b2 65%, #06306d)";

interface ProdutoVendido {
  nome: string;
  quantidade: number;
  total: number;
}

const Dashboard = () => {
  const navigate = useNavigate();
  // Textos: namespace "dashboard"; moeda e nomes de mês: useFormatadores (conta).
  const { t } = useTranslation("dashboard");
  const fmt = useFormatadores();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [nomeUsuario, setNomeUsuario] = useState<string>("");
  const { assinatura, carregando: carregandoAssinatura, trialExpirado, migracaoNecessaria, planoVencido } = useAssinatura();
  const { isFuncionario, isDonoLoja, temAcessoModulo, carregando: carregandoPermissoes } = useFuncionarioPermissoes();
  const dashboardBloqueado = isFuncionario && !temAcessoModulo('dashboard');
  const { calcularResumo } = useRelatorios();
  const { cores, loading: carregandoCores } = useCoresPersonalizadas();
  const isDesktop = useIsDesktop();
  const { userId: resolvedUserId, empresaId: empresaFiltro, isFilial, carregando: carregandoIdentidade, isGerenteFilial } = useIdentidadeLeitura();
  const empresaFiltroRef = useRef(empresaFiltro);
  // Filial escolhida / gerente / funcionário de filial: só a loja (sem os
  // registros sem loja). Matriz: matriz + sem loja (filtroLeituraLoja).
  const isFilialRef = useRef(isFilial);
  const resolvedUserIdRef = useRef(resolvedUserId);
  useEffect(() => { empresaFiltroRef.current = empresaFiltro; isFilialRef.current = isFilial; }, [empresaFiltro, isFilial]);
  useEffect(() => { resolvedUserIdRef.current = resolvedUserId; }, [resolvedUserId]);


  // Evita hydration mismatch
  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const buscarNomeUsuario = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("profiles")
        .select("nome")
        .eq("id", user.id)
        .single();
      if (data?.nome) {
        setNomeUsuario(data.nome.split(" ")[0]);
      }
    };
    buscarNomeUsuario();
  }, []);

  const [metrics, setMetrics] = useState({
    faturamentoServicos: 0,
    faturamentoProdutos: 0,
    faturamentoDispositivos: 0,
    faturamentoAvulsos: 0,
    numServicos: 0,
    numProdutos: 0,
    numDispositivos: 0,
    numAvulsos: 0,
    custoServicos: 0,
    custoProdutos: 0,
    custoDispositivos: 0,
    custoAvulsos: 0,
    margemServicos: 0,
    margemProdutos: 0,
    margemDispositivos: 0,
  });
  const [financeiroData, setFinanceiroData] = useState({
    contasHojeTotal: 0,
    contasHojeQtd: 0,
    receberHojeTotal: 0,
    receberHojeQtd: 0,
    receberMesTotal: 0,
    margemLucro: 0,
    custoTotal: 0,
    custoOperacional: 0,
    lucroTotal: 0,
    lucroLiquido: 0,
    taxasCartao: 0,
  });
  const [hojeData, setHojeData] = useState({
    faturamento: 0,
    lucro: 0,
    faturamentoAssistencia: 0,
    lucroAssistencia: 0,
    faturamentoProdutosPecas: 0,
    lucroProdutosPecas: 0,
    faturamentoDispositivos: 0,
    lucroDispositivos: 0,
    carregando: true,
  });
  const [produtosMenosVendidos, setProdutosMenosVendidos] = useState<ProdutoVendido[]>([]);
  const [serieHistorica, setSerieHistorica] = useState<PontoSerieDiaria[]>([]);
  const [metricsMesAnterior, setMetricsMesAnterior] = useState({
    faturamentoTotal: 0,
    lucroLiquido: 0,
  });
  const [hojeAnteriorData, setHojeAnteriorData] = useState({ faturamento: 0, lucro: 0 });
  // Só o layout do computador usa: gráfico do hero (mês selecionado, até hoje) e
  // os estados de carregamento das métricas do mês e da comparação com o anterior.
  const [serieDoMes, setSerieDoMes] = useState<PontoSerieDiaria[]>([]);
  const [carregandoMes, setCarregandoMes] = useState(true);
  const [carregandoComparacao, setCarregandoComparacao] = useState(true);
  const requisicaoMesRef = useRef(0);
  const requisicaoComparacaoRef = useRef(0);
  const requisicaoSerieMesRef = useRef(0);

  // Estado para filtro de mês - formato "YYYY-MM" ou "atual" para mês corrente
  const [mesSelecionado, setMesSelecionado] = useState<string>("atual");

  // Funcionários não veem banner de trial expirado
  const isTrialExpirado = !isFuncionario && assinatura?.plano_tipo === "trial" && trialExpirado;

  // Gerar lista de meses (últimos 12 meses)
  const gerarOpçõesMeses = () => {
    const meses = [];
    const hoje = new Date();
    for (let i = 0; i < 12; i++) {
      const data = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      const valor = format(data, "yyyy-MM");
      const label = format(data, t("mes.formato"), { locale: fmt.localeDateFns });
      meses.push({ valor, label });
    }
    return meses;
  };

  const opçõesMeses = gerarOpçõesMeses();

  // Calcular início e fim do mês selecionado
  const getDatasMesSelecionado = (mes?: string) => {
    const mesRef = mes || mesSelecionado;
    if (mesRef === "atual") {
      return { inicio: startOfMonth(new Date()), fim: endOfMonth(new Date()) };
    }
    const [ano, mesNum] = mesRef.split("-").map(Number);
    const data = new Date(ano, mesNum - 1, 1);
    return { inicio: startOfMonth(data), fim: endOfMonth(data) };
  };

  const datasMesAtualParaResumo = getDatasMesSelecionado(mesSelecionado);
  const dashboardResumo = useDashboardResumo(datasMesAtualParaResumo.inicio, datasMesAtualParaResumo.fim);
  const { cotacao: cotacaoDolar, variacao: variacaoCotacaoDolar } = useCotacaoDolar();
  const infoPlanoMobile = useMemo(() => getInfoPlanoCompacto(assinatura as any), [assinatura]);

  useEffect(() => {
    checkAuth();
  }, []);

  // Carregar dados de hoje separadamente, sem depender de dashboardBloqueado.
  // Todas as cargas esperam a identidade: antes dela, funcionário consultaria o
  // próprio id em vez do da loja, e os números ficariam zerados.
  useEffect(() => {
    if (carregandoIdentidade) return;
    loadHojeData();
    loadComparacaoOntem();
    loadSerieHistorica();
  }, [empresaFiltro, carregandoIdentidade]);

  // Recarregar dados quando o mês selecionado mudar (pular se dashboard bloqueado para funcionário)
  useEffect(() => {
    if (dashboardBloqueado || carregandoIdentidade) return;
    const datas = getDatasMesSelecionado(mesSelecionado);
    // Só a resposta da última troca de mês/empresa encerra o carregamento.
    const requisicao = ++requisicaoMesRef.current;
    setCarregandoMes(true);
    Promise.all([loadMetrics(datas.inicio, datas.fim), loadFinanceiroData(datas.inicio, datas.fim)]).finally(() => {
      if (requisicao === requisicaoMesRef.current) setCarregandoMes(false);
    });
    loadProdutosVendidos(datas.inicio, datas.fim);
    loadHojeData();
  }, [mesSelecionado, dashboardBloqueado, empresaFiltro, carregandoIdentidade]);

  // Com a identidade carregando, calcularResumo devolve tudo zerado e o lucro do
  // período anterior sairia 0 (variação falsa de +100%).
  useEffect(() => {
    if (dashboardBloqueado || carregandoIdentidade) return;
    const requisicao = ++requisicaoComparacaoRef.current;
    setCarregandoComparacao(true);
    loadComparacaoMesAnterior(getDatasMesSelecionado(mesSelecionado).inicio).finally(() => {
      if (requisicao === requisicaoComparacaoRef.current) setCarregandoComparacao(false);
    });
  }, [mesSelecionado, dashboardBloqueado, empresaFiltro, carregandoIdentidade]);

  useEffect(() => {
    if (dashboardBloqueado || !isDesktop || carregandoIdentidade) return;
    const datas = getDatasMesSelecionado(mesSelecionado);
    loadSerieDoMes(datas.inicio, datas.fim);
  }, [mesSelecionado, dashboardBloqueado, empresaFiltro, isDesktop, carregandoIdentidade]);

  // Recarregar quando uma OS for criada ou editada
  useEffect(() => {
    if (dashboardBloqueado) return;
    const handler = () => {
      const datas = getDatasMesSelecionado(mesSelecionado);
      loadMetrics(datas.inicio, datas.fim);
      loadFinanceiroData(datas.inicio, datas.fim);
      loadHojeData();
      loadComparacaoOntem();
      loadSerieHistorica();
      loadComparacaoMesAnterior(datas.inicio);
      if (isDesktop) loadSerieDoMes(datas.inicio, datas.fim);
    };
    window.addEventListener("os-salva", handler);
    window.addEventListener("conta-atualizada", handler);
    return () => {
      window.removeEventListener("os-salva", handler);
      window.removeEventListener("conta-atualizada", handler);
    };
  }, [mesSelecionado, dashboardBloqueado, empresaFiltro, isDesktop]);

  const checkAuth = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      navigate("/auth");
    }
    setLoading(false);
  };

  const loadMetrics = async (inicio: Date, fim: Date) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;

    const { queryInicio, queryFim } = getFinancialQueryDateBounds(inicio, fim);
    // ISO completo para filtros de created_at (timestamptz) — evita ambiguidade de fuso
    const inicioISO = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate(), 0, 0, 0, 0).toISOString();
    const fimISO = new Date(fim.getFullYear(), fim.getMonth(), fim.getDate(), 23, 59, 59, 999).toISOString();

    const ef = empresaFiltroRef.current;

    // Buscar TODAS as ordens de serviço do mês do usuário logado (excluindo testes e deletadas)
    let qTodasOrdens = supabase
      .from("ordens_servico")
      .select("id")
      .eq("user_id", userId)
      .eq("is_teste", false)
      .is("deleted_at", null)
      .gte("created_at", inicioISO)
      .lte("created_at", fimISO);
    if (ef) qTodasOrdens = isFilialRef.current ? qTodasOrdens.eq("empresa_id", ef) : qTodasOrdens.or(`empresa_id.eq.${ef},empresa_id.is.null`);
    const { data: todasOrdens } = await qTodasOrdens;

    // Buscar apenas finalizadas/entregues para cálculo de faturamento
    // data_saida preenchida apenas em "entregue". Fallback: created_at (nunca muda),
    // jamais updated_at (muda a cada edição e traz OS antigas para o mês errado)
    // data_saida é timestamptz salvo em UTC via toISOString(); usar inicioISO/fimISO
    // (limites do dia local convertidos para UTC) evita excluir OS do fim do mês
    // entregues à noite no fuso do Brasil (UTC-3).
    // Com a 2ª forma de pagamento da OS (se a migration já existe; sem ela, uma forma só).
    const { data: vendasServicos } = await consultarComSegundaFormaOS<LinhaOSComSegundaForma<"total" | "servico_id" | "avarias" | "numero_os">>((colunasExtras) => {
      let qVendasServicos = supabase
        .from("ordens_servico")
        .select(`total, servico_id, avarias, numero_os${colunasExtras}`)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .in("status", ["finalizado", "entregue", "garantia"])
        .or(
          `and(data_saida.not.is.null,data_saida.gte.${inicioISO},data_saida.lte.${fimISO}),and(data_saida.is.null,created_at.gte.${inicioISO},created_at.lte.${fimISO})`
        );
      if (ef) qVendasServicos = isFilialRef.current ? qVendasServicos.eq("empresa_id", ef) : qVendasServicos.or(`empresa_id.eq.${ef},empresa_id.is.null`);
      return qVendasServicos;
    });

    // Buscar status das contas a receber vinculadas às OS (para não contar saldo pendente/cancelado como faturado)
    const numerosOsServicos = Array.from(
      new Set((vendasServicos || []).map((v: any) => v.numero_os).filter(Boolean))
    ) as string[];
    const statusContaPorOsMapServicos = new Map<string, string>();
    if (numerosOsServicos.length > 0) {
      let qContasOsServicos = supabase
        .from("contas")
        .select("os_numero, status")
        .eq("user_id", userId)
        .eq("tipo", "receber")
        .in("os_numero", numerosOsServicos);
      if (ef) qContasOsServicos = isFilialRef.current ? qContasOsServicos.eq("empresa_id", ef) : qContasOsServicos.or(`empresa_id.eq.${ef},empresa_id.is.null`);
      const { data: contasOsServicos } = await qContasOsServicos;
      (contasOsServicos || []).forEach((c: any) => {
        if (c.os_numero) statusContaPorOsMapServicos.set(c.os_numero, c.status);
      });
    }

    // Buscar custos dos serviços (somente por vínculo servico_id)
    const servicoIds = Array.from(
      new Set((vendasServicos || []).map(v => v.servico_id).filter(Boolean) as string[])
    );

    const servicosCustoMapById: Record<string, number> = {};
    if (servicoIds.length > 0) {
      const { data: servicos } = await supabase
        .from("servicos")
        .select("id, custo")
        .eq("user_id", userId)
        .in("id", servicoIds);

      servicos?.forEach(s => {
        servicosCustoMapById[s.id] = Number(s.custo || 0);
      });
    }

    // Buscar vendas de produtos com custo
    // Buscar por data OU data_recebimento para capturar vendas "a_receber" recebidas no período
    let qVendasProdutos = supabase
      .from("vendas")
      .select("data, data_recebimento, total, custo_unitario, quantidade, valor_desconto_manual, valor_desconto_cupom, parcela_numero, total_parcelas, forma_pagamento, recebido, grupo_venda, peca_id, observacoes, segunda_forma_pagamento, valor_segunda_forma")
      .eq("user_id", userId)
      .eq("tipo", "produto")
      .eq("cancelada", false)
      .is("deleted_at", null)
      .or(`and(data.gte.${queryInicio},data.lte.${queryFim}T23:59:59),and(data_recebimento.not.is.null,data_recebimento.gte.${queryInicio},data_recebimento.lte.${queryFim}T23:59:59)`);
    if (ef) qVendasProdutos = isFilialRef.current ? qVendasProdutos.eq("empresa_id", ef) : qVendasProdutos.or(`empresa_id.eq.${ef},empresa_id.is.null`);
    const { data: vendasProdutos } = await qVendasProdutos;

    // Buscar vendas de dispositivos com custo
    let qVendasDispositivos = supabase
      .from("vendas")
      .select("data, data_recebimento, total, custo_unitario, quantidade, valor_desconto_manual, valor_desconto_cupom, parcela_numero, total_parcelas, forma_pagamento, recebido, grupo_venda, peca_id, observacoes, segunda_forma_pagamento, valor_segunda_forma")
      .eq("user_id", userId)
      .eq("tipo", "dispositivo")
      .eq("cancelada", false)
      .is("deleted_at", null)
      .or(`and(data.gte.${queryInicio},data.lte.${queryFim}T23:59:59),and(data_recebimento.not.is.null,data_recebimento.gte.${queryInicio},data_recebimento.lte.${queryFim}T23:59:59)`);
    if (ef) qVendasDispositivos = isFilialRef.current ? qVendasDispositivos.eq("empresa_id", ef) : qVendasDispositivos.or(`empresa_id.eq.${ef},empresa_id.is.null`);
    const { data: vendasDispositivos } = await qVendasDispositivos;

    // Calcular serviços (custo pelo servico_id + custos adicionais assumidos pela loja)
    const faturamentoServicos = vendasServicos?.reduce(
      (acc, v: any) => acc + getValorFaturavelOS(v, statusContaPorOsMapServicos.get(v.numero_os)),
      0
    ) || 0;
    let custoServicos = vendasServicos?.reduce(
      (acc, v) => acc + (v.servico_id ? (servicosCustoMapById[v.servico_id] || 0) : 0),
      0
    ) || 0;

    // Somar custos adicionais assumidos pela loja e custos de peças das OS
    vendasServicos?.forEach((v: any) => {
      const avariasData = v.avarias || {};
      
      // Custos dos serviços realizados (priorizar sobre servico_id)
      const servicosRealizados = avariasData.servicos_realizados || [];
      if (servicosRealizados.length > 0) {
        const custoSR = servicosRealizados.reduce((acc: number, srv: any) => acc + Number(srv.custo || 0), 0);
        // Substituir custo do servico_id pelo custo real dos serviços realizados
        const custoServicoId = v.servico_id ? (servicosCustoMapById[v.servico_id] || 0) : 0;
        custoServicos += custoSR - custoServicoId;
      }

      // Custos adicionais assumidos pela loja
      const custosAdicionais = avariasData.custos_adicionais || [];
      custosAdicionais.forEach((custo: any) => {
        if (custo.valor > 0 && !custo.repassar_cliente) {
          custoServicos += Number(custo.valor);
        }
      });

      // Custos de produtos/peças utilizados
      const produtosUtilizados = avariasData.produtos_utilizados || [];
      produtosUtilizados.forEach((produto: any) => {
        if (produto.custo_unitario > 0) {
          custoServicos += Number(produto.custo_unitario || 0) * (produto.quantidade || 1);
        }
      });
    });

    // Margem de serviços será calculada após incluir avulsos

    // Excluir peças/itens de OS e registros auxiliares de pagamento duplo
    const excluirItemOS = (v: any) => {
      if (v.peca_id) return true;
      if (v.observacoes && typeof v.observacoes === "string" && v.observacoes.includes("utilizado na OS")) return true;
      // Linha secundária de pagamento duplo: só entra quando é a parte "a receber"
      // já recebida (custo proporcional já gravado em custo_unitario).
      if (isPagamentoDuploSecundario(v) && !deveContarSecundarioNoLucro(v)) return true;
      return false;
    };

    // Distribuir custo das parcelas antes de calcular totais
    const vendasProdutosDistribuidas = distribuirCustoParcelasGrupo((vendasProdutos || []).filter((v: any) => !excluirItemOS(v)));
    const vendasProdutosFiltradas = vendasProdutosDistribuidas.filter((v: any) => isVendaInFinancialPeriod(v, inicio, fim));
    const faturamentoProdutos = vendasProdutosFiltradas.reduce((acc, v: any) => acc + getVendaReceitaLiquida(v), 0);
    const custoProdutos = vendasProdutosFiltradas.reduce((acc, v: any) => acc + getVendaCustoTotal(v), 0);
    const margemProdutos = faturamentoProdutos > 0 ? ((faturamentoProdutos - custoProdutos) / faturamentoProdutos) * 100 : 0;

    // Calcular dispositivos (valor líquido com desconto) - ignorar parcelas duplicadas
    const vendasDispositivosDistribuidas = distribuirCustoParcelasGrupo((vendasDispositivos || []).filter((v: any) => !excluirItemOS(v)));
    const vendasDispositivosFiltradas = vendasDispositivosDistribuidas.filter((v: any) => isVendaInFinancialPeriod(v, inicio, fim));
    const faturamentoDispositivos = vendasDispositivosFiltradas.reduce((acc, v: any) => acc + getVendaReceitaLiquida(v), 0);
    const custoDispositivos = vendasDispositivosFiltradas.reduce((acc, v: any) => acc + getVendaCustoTotal(v), 0);

    const margemDispositivos = faturamentoDispositivos > 0 ? ((faturamentoDispositivos - custoDispositivos) / faturamentoDispositivos) * 100 : 0;

    // Buscar serviços avulsos do mês (apenas entregues ou finalizados)
    const avulsosInicioISO = inicio.toISOString();
    const avulsosFimISO = new Date(fim.getFullYear(), fim.getMonth(), fim.getDate(), 23, 59, 59, 999).toISOString();
    let qAvulsosMes = supabase
      .from("servicos_avulsos")
      .select("preco, custo, status")
      .eq("user_id", userId)
      .in("status", ["finalizado", "entregue", "garantia"])
      .gte("created_at", avulsosInicioISO)
      .lte("created_at", avulsosFimISO);
    if (ef) qAvulsosMes = isFilialRef.current ? qAvulsosMes.eq("empresa_id", ef) : qAvulsosMes.or(`empresa_id.eq.${ef},empresa_id.is.null`);
    const { data: avulsosMes } = await qAvulsosMes;

    const faturamentoServicosAvulsos = avulsosMes?.reduce((acc, a) => acc + Number(a.preco || 0), 0) || 0;
    const custoServicosAvulsos = avulsosMes?.reduce((acc, a) => acc + Number(a.custo || 0), 0) || 0;

    // Buscar vendas avulsas do mês (tabela vendas_avulsas)
    const { data: vendasAvulsasMes } = await supabase
      .from("vendas_avulsas" as any)
      .select("valor")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("created_at", avulsosInicioISO)
      .lte("created_at", avulsosFimISO);

    const faturamentoVendasAvulsas = ((vendasAvulsasMes ?? []) as { valor: number }[])
      .reduce((acc, a) => acc + Number(a.valor || 0), 0);

    const faturamentoAvulsos = faturamentoServicosAvulsos + faturamentoVendasAvulsas;
    const custoAvulsos = custoServicosAvulsos;

    // Calcular margem de serviços incluindo avulsos
    const faturamentoServicosTotal = faturamentoServicos + faturamentoAvulsos;
    const custoServicosTotal = custoServicos + custoAvulsos;
    const margemServicos = faturamentoServicosTotal > 0 ? ((faturamentoServicosTotal - custoServicosTotal) / faturamentoServicosTotal) * 100 : 0;

    setMetrics({
      faturamentoServicos,
      faturamentoProdutos,
      faturamentoDispositivos,
      faturamentoAvulsos,
      numServicos: todasOrdens?.length || 0,
      numProdutos: vendasProdutosFiltradas.length,
      numDispositivos: vendasDispositivosFiltradas.length,
      numAvulsos: avulsosMes?.length || 0,
      custoServicos,
      custoProdutos,
      custoDispositivos,
      custoAvulsos,
      margemServicos,
      margemProdutos,
      margemDispositivos,
    });
  };

  const loadFinanceiroData = async (inicio: Date, fim: Date) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;

    const hoje = format(new Date(), "yyyy-MM-dd");

    // Buscar contas a pagar do dia do usuário logado
    const ef = empresaFiltroRef.current;
    let qContasHoje = supabase
      .from("contas")
      .select("valor")
      .eq("user_id", userId)
      .eq("tipo", "pagar")
      .eq("status", "pendente")
      .eq("data", hoje);
    if (ef) qContasHoje = isFilialRef.current ? qContasHoje.eq("empresa_id", ef) : qContasHoje.or(`empresa_id.eq.${ef},empresa_id.is.null`);
    const { data: contasHoje } = await qContasHoje;

    // Calcular totais
    const totalContasHoje = contasHoje?.reduce((acc, c) => acc + Number(c.valor || 0), 0) || 0;
    const qtdContasHoje = contasHoje?.length || 0;

    // Total a Receber Hoje — mesma query de "Contas a Pagar Hoje", só invertendo tipo → "receber"
    let qReceberHoje = supabase
      .from("contas")
      .select("valor")
      .eq("user_id", userId)
      .eq("tipo", "receber")
      .eq("status", "pendente")
      .eq("data", hoje);
    if (ef) qReceberHoje = isFilialRef.current ? qReceberHoje.eq("empresa_id", ef) : qReceberHoje.or(`empresa_id.eq.${ef},empresa_id.is.null`);
    const { data: receberHoje } = await qReceberHoje;

    const totalReceberHoje = receberHoje?.reduce((acc, c) => acc + Number(c.valor || 0), 0) || 0;
    const qtdReceberHoje = receberHoje?.length || 0;

    // Total a Receber do Mês — mesma query, no período (inicio/fim) já filtrado no Dashboard
    let qReceberMes = supabase
      .from("contas")
      .select("valor")
      .eq("user_id", userId)
      .eq("tipo", "receber")
      .eq("status", "pendente")
      .gte("data", format(inicio, "yyyy-MM-dd"))
      .lte("data", format(fim, "yyyy-MM-dd"));
    if (ef) qReceberMes = isFilialRef.current ? qReceberMes.eq("empresa_id", ef) : qReceberMes.or(`empresa_id.eq.${ef},empresa_id.is.null`);
    const { data: receberMes } = await qReceberMes;

    const totalReceberMes = receberMes?.reduce((acc, c) => acc + Number(c.valor || 0), 0) || 0;

    const resumo = await calcularResumo({
      dataInicio: format(inicio, "yyyy-MM-dd"),
      dataFim: format(fim, "yyyy-MM-dd"),
    });

    setFinanceiroData({
      contasHojeTotal: totalContasHoje,
      contasHojeQtd: qtdContasHoje,
      receberHojeTotal: totalReceberHoje,
      receberHojeQtd: qtdReceberHoje,
      receberMesTotal: totalReceberMes,
      margemLucro: resumo.margemLucroMedia,
      custoTotal: resumo.custoTotal,
      custoOperacional: resumo.custoOperacional,
      lucroTotal: resumo.lucroTotal,
      lucroLiquido: resumo.lucroLiquido,
      taxasCartao: resumo.taxasCartao,
    });

  };

  const loadSerieHistorica = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;
    const pontos = await getSerieHistorica7Dias(userId, empresaFiltroRef.current);
    setSerieHistorica(pontos);
  };

  // Série do gráfico do hero. Mês em andamento vai só até hoje: os dias futuros
  // estão zerados e derrubariam a linha no fim.
  const loadSerieDoMes = async (inicio: Date, fim: Date) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;
    const requisicao = ++requisicaoSerieMesRef.current;
    const hoje = new Date();
    const fimDaSerie = fim > hoje ? new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), 23, 59, 59, 999) : fim;
    const pontos = await getSerieHistoricaPeriodo(userId, empresaFiltroRef.current, inicio, fimDaSerie);
    if (requisicao === requisicaoSerieMesRef.current) setSerieDoMes(pontos);
  };

  // Compara o mês selecionado com o mês anterior (mês em andamento: só os mesmos
  // dias). Faturamento: mesma série diária dos sparklines, a definição do card
  // "Faturamento Total". Lucro líquido: mesmo calcularResumo do card "Lucro
  // Líquido", que desconta as despesas operacionais (a série só tem lucro bruto).
  const loadComparacaoMesAnterior = async (inicioMesAtual: Date) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;

    const periodo = periodoComparacaoMesAnterior(inicioMesAtual);
    const [pontos, resumoAnterior] = await Promise.all([
      getSerieHistoricaPeriodo(userId, empresaFiltroRef.current, periodo.inicio, periodo.fim),
      calcularResumo({
        dataInicio: format(periodo.inicio, "yyyy-MM-dd"),
        dataFim: format(periodo.fim, "yyyy-MM-dd"),
      }),
    ]);
    setMetricsMesAnterior({
      faturamentoTotal: somarSeriePeriodo(pontos).faturamento,
      lucroLiquido: resumoAnterior.lucroLiquido,
    });
  };

  // Compara faturamento/lucro de hoje com ontem, usando o mesmo núcleo de
  // cálculo da série diária (garante consistência com o sparkline de 7 dias).
  const loadComparacaoOntem = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;

    const ontem = new Date();
    ontem.setDate(ontem.getDate() - 1);
    const inicioOntem = new Date(ontem.getFullYear(), ontem.getMonth(), ontem.getDate(), 0, 0, 0, 0);
    const fimOntem = new Date(ontem.getFullYear(), ontem.getMonth(), ontem.getDate(), 23, 59, 59, 999);
    const pontos = await getSerieHistoricaPeriodo(userId, empresaFiltroRef.current, inicioOntem, fimOntem);
    const totais = somarSeriePeriodo(pontos);
    setHojeAnteriorData({ faturamento: totais.faturamento, lucro: totais.lucro });
  };

  const loadHojeData = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;

    // "Hoje" é o dia de Brasília, não o do navegador nem o dia UTC: a consulta vai de
    // 00:00 a 23:59:59.999 de Brasília (em UTC) e cada venda é conferida pelo dia de
    // Brasília dela (filtrarVendasDoHoje) — venda das 21h às 23:59 conta hoje. Venda
    // a receber/a prazo só entra depois de recebida, no dia do recebimento (regra do mês).
    const hoje = dataBrasiliaISO();
    const { inicioISO: inicioDiaISO, fimISO: fimDiaISO } = limitesDiaBrasilia(hoje);

    console.log('[HojeDebug] hoje =', hoje, '| inicioDiaISO =', inicioDiaISO, '| fimDiaISO =', fimDiaISO);

    const ef = empresaFiltroRef.current;

    // Com a 2ª forma de pagamento da OS (se a migration já existe; sem ela, uma forma só).
    const qOrdensHoje = consultarComSegundaFormaOS<LinhaOSComSegundaForma<"total" | "avarias" | "numero_os">>((colunasExtras) => {
      let q = supabase
        .from("ordens_servico")
        .select(`total, avarias, numero_os${colunasExtras}`)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .in("status", ["finalizado", "entregue", "garantia"])
        .gte("data_saida", inicioDiaISO)
        .lte("data_saida", fimDiaISO);
      if (ef) q = q.or(`empresa_id.eq.${ef},empresa_id.is.null`);
      return q;
    });

    let qVendasHoje = supabase
      .from("vendas")
      .select("total, custo_unitario, quantidade, valor_desconto_manual, valor_desconto_cupom, parcela_numero, total_parcelas, forma_pagamento, recebido, data, data_recebimento, observacoes, peca_id, tipo, segunda_forma_pagamento, valor_segunda_forma")
      .eq("user_id", userId)
      .eq("cancelada", false)
      .is("deleted_at", null)
      .or(`and(data.gte.${inicioDiaISO},data.lte.${fimDiaISO}),and(data_recebimento.not.is.null,data_recebimento.gte.${inicioDiaISO},data_recebimento.lte.${fimDiaISO})`);
    if (ef) qVendasHoje = qVendasHoje.or(`empresa_id.eq.${ef},empresa_id.is.null`);

    let qAvulsosHoje = supabase
      .from("servicos_avulsos")
      .select("preco, custo")
      .eq("user_id", userId)
      .in("status", ["finalizado", "entregue", "garantia"])
      .gte("created_at", inicioDiaISO)
      .lte("created_at", fimDiaISO);
    if (ef) qAvulsosHoje = qAvulsosHoje.or(`empresa_id.eq.${ef},empresa_id.is.null`);

    const qVendasAvulsasHoje = supabase
      .from("vendas_avulsas" as any)
      .select("valor")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("created_at", inicioDiaISO)
      .lte("created_at", fimDiaISO);

    const [{ data: ordensHoje }, { data: vendasHoje }, { data: avulsosHoje }, { data: vendasAvulsasHoje }] = await Promise.all([
      qOrdensHoje,
      qVendasHoje,
      qAvulsosHoje,
      qVendasAvulsasHoje,
    ]);

    console.log('[HojeDebug] hoje =', hoje);
    console.log('[HojeDebug] ordensHoje count =', ordensHoje?.length, ordensHoje);
    console.log('[HojeDebug] vendasHoje count =', vendasHoje?.length, vendasHoje);
    console.log('[HojeDebug] avulsosHoje count =', avulsosHoje?.length, avulsosHoje);

    // Buscar status das contas a receber vinculadas às OS de hoje (idem lógica do faturamento mensal)
    const numerosOsHoje = Array.from(
      new Set((ordensHoje || []).map((o: any) => o.numero_os).filter(Boolean))
    ) as string[];
    const statusContaPorOsMapHoje = new Map<string, string>();
    if (numerosOsHoje.length > 0) {
      let qContasOsHoje = supabase
        .from("contas")
        .select("os_numero, status")
        .eq("user_id", userId)
        .eq("tipo", "receber")
        .in("os_numero", numerosOsHoje);
      if (ef) qContasOsHoje = qContasOsHoje.or(`empresa_id.eq.${ef},empresa_id.is.null`);
      const { data: contasOsHoje } = await qContasOsHoje;
      (contasOsHoje || []).forEach((c: any) => {
        if (c.os_numero) statusContaPorOsMapHoje.set(c.os_numero, c.status);
      });
    }

    const receitaOS = (ordensHoje || []).reduce(
      (acc, o: any) => acc + getValorFaturavelOS(o, statusContaPorOsMapHoje.get(o.numero_os)),
      0
    );
    const custoOS = (ordensHoje || []).reduce((acc, o) => {
      const avarias = (o.avarias || {}) as Record<string, any>;
      const servicosRealizados: any[] = avarias.servicos_realizados || [];
      // + custo das peças/produtos avulsos da OS — mesma conta do bloco mensal
      // (antes o "Hoje" deixava esse custo de fora e inflava o lucro).
      const custo = servicosRealizados.reduce((s: number, sv: any) => s + Number(sv.custo || 0), 0)
        + totaisPecasOS(avarias).custo;
      return acc + custo;
    }, 0);

    const vendasFiltradas = filtrarVendasDoHoje(vendasHoje || [], hoje);

    const vendasProdutosHoje = vendasFiltradas.filter(v => (v as any).tipo === "produto");
    const vendasDispositivosHoje = vendasFiltradas.filter(v => (v as any).tipo === "dispositivo");

    const receitaVendas = vendasFiltradas.reduce((acc, v) => acc + getVendaReceitaLiquida(v as any), 0);
    const custoVendas = vendasFiltradas.reduce((acc, v) => acc + getVendaCustoTotal(v as any), 0);

    const receitaProdutosHoje = vendasProdutosHoje.reduce((acc, v) => acc + getVendaReceitaLiquida(v as any), 0);
    const custoProdutosHoje = vendasProdutosHoje.reduce((acc, v) => acc + getVendaCustoTotal(v as any), 0);

    const receitaDispositivosHoje = vendasDispositivosHoje.reduce((acc, v) => acc + getVendaReceitaLiquida(v as any), 0);
    const custoDispositivosHoje = vendasDispositivosHoje.reduce((acc, v) => acc + getVendaCustoTotal(v as any), 0);

    const receitaServicosAvulsosHoje = (avulsosHoje || []).reduce((acc, a) => acc + Number(a.preco || 0), 0);
    const receitaVendasAvulsasHoje = ((vendasAvulsasHoje ?? []) as { valor: number }[])
      .reduce((acc, a) => acc + Number(a.valor || 0), 0);
    const receitaAvulsos = receitaServicosAvulsosHoje + receitaVendasAvulsasHoje;
    const custoAvulsos = (avulsosHoje || []).reduce((acc, a) => acc + Number(a.custo || 0), 0);

    const faturamento = receitaOS + receitaVendas + receitaAvulsos;
    const lucro = (receitaOS - custoOS) + (receitaVendas - custoVendas) + (receitaAvulsos - custoAvulsos);

    console.log('[HojeDebug] receitaOS =', receitaOS, '| receitaVendas =', receitaVendas, '| receitaAvulsos =', receitaAvulsos);
    console.log('[HojeDebug] faturamento =', faturamento, '| lucro =', lucro);

    setHojeData({
      faturamento,
      lucro,
      faturamentoAssistencia: receitaOS + receitaAvulsos,
      lucroAssistencia: (receitaOS - custoOS) + (receitaAvulsos - custoAvulsos),
      faturamentoProdutosPecas: receitaProdutosHoje,
      lucroProdutosPecas: receitaProdutosHoje - custoProdutosHoje,
      faturamentoDispositivos: receitaDispositivosHoje,
      lucroDispositivos: receitaDispositivosHoje - custoDispositivosHoje,
      carregando: false,
    });
  };

  const loadProdutosVendidos = async (inicio: Date, fim: Date) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const userId = resolvedUserIdRef.current ?? user.id;

    // Mês em Brasília: 00:00 do 1º dia até 23:59:59.999 do último (em UTC). Antes ia
    // "AAAA-MM-DD" e "…T23:59:59" crus, lidos em UTC pelo banco (3h adiantados).
    const inicioMesISO = limitesDiaBrasilia(format(inicio, "yyyy-MM-dd")).inicioISO;
    const fimMesISO = limitesDiaBrasilia(format(fim, "yyyy-MM-dd")).fimISO;

    // Buscar vendas de produtos do mês do usuário logado
    const { data: vendasProdutos } = await supabase
      .from("vendas")
      .select("produto_id, quantidade, total")
      .eq("user_id", userId)
      .eq("tipo", "produto")
      .eq("cancelada", false)
      .gte("data", inicioMesISO)
      .lte("data", fimMesISO);

    if (!vendasProdutos || vendasProdutos.length === 0) {
      setProdutosMenosVendidos([]);
      return;
    }

    // Agrupar por produto_id
    const produtosAgrupados: Record<string, { quantidade: number; total: number }> = {};
    vendasProdutos.forEach(v => {
      const id = v.produto_id || 'sem_id';
      if (!produtosAgrupados[id]) {
        produtosAgrupados[id] = { quantidade: 0, total: 0 };
      }
      produtosAgrupados[id].quantidade += Number(v.quantidade || 1);
      produtosAgrupados[id].total += Number(v.total || 0);
    });

    // Buscar nomes dos produtos
    const produtoIds = Object.keys(produtosAgrupados).filter(id => id !== 'sem_id');
    const { data: produtos } = await supabase
      .from("produtos")
      .select("id, nome")
      .in("id", produtoIds);

    const produtosMap: Record<string, string> = {};
    produtos?.forEach(p => {
      produtosMap[p.id] = p.nome;
    });

    // Criar lista de produtos vendidos
    const listaProdutos: ProdutoVendido[] = Object.entries(produtosAgrupados)
      .filter(([id]) => id !== 'sem_id' && produtosMap[id])
      .map(([id, dados]) => ({
        nome: produtosMap[id] || 'Produto',
        quantidade: dados.quantidade,
        total: dados.total,
      }));

    // Top 5 menos vendidos
    const menosVendidos = [...listaProdutos]
      .sort((a, b) => a.quantidade - b.quantidade)
      .slice(0, 5);
    setProdutosMenosVendidos(menosVendidos);
  };

  const getSaudacao = () => {
    const hora = new Date().getHours();
    if (hora >= 5 && hora < 12) return t("saudacao.bomDia");
    if (hora >= 12 && hora < 18) return t("saudacao.boaTarde");
    return t("saudacao.boaNoite");
  };

  const FRASES = t("frases", { returnObjects: true }) as readonly string[];

  const getFraseDiaria = () => {
    const inicio = new Date(new Date().getFullYear(), 0, 0);
    const diff = Number(new Date()) - Number(inicio);
    const diaDoAno = Math.floor(diff / (1000 * 60 * 60 * 24));
    return FRASES[diaDoAno % FRASES.length];
  };

  // Saudação é teleportada via portal para o slot renderizado pelo
  // MobileHeader (bloco com gradiente escuro na Dashboard). O card de
  // cotação/plano fica de fora do cabeçalho — ver mais abaixo, no conteúdo
  // normal da página. Usar portal (em vez do Context+useEffect anterior)
  // evita perder o conteúdo quando a Dashboard re-renderiza rápido logo após
  // o mount — useCotacaoDolar/useDashboardResumo disparam vários setState em
  // sequência (loading -> dados), e o efeito de cleanup do Context corria o
  // risco de rodar depois do novo setContent, zerando o slot.
  // O componente Dashboard retorna uma tela de "Carregando..." (sem AppLayout
  // nem MobileHeader) enquanto loading/carregandoAssinatura são true — nesse
  // meio tempo o <div id="dashboard-header-slot"> ainda não existe no DOM.
  // Um efeito com deps [] rodaria só nesse primeiro render "vazio" e nunca
  // mais tentaria de novo. Por isso o efeito roda a cada render até achar o
  // slot (ele para de re-executar sozinho assim que setDashboardHeaderSlot
  // guarda um valor não-nulo, porque a dependência [dashboardHeaderSlot] só
  // muda uma vez).
  const [dashboardHeaderSlot, setDashboardHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // isConnected: girar o tablet entre celular e computador recria o MobileHeader.
    if (dashboardHeaderSlot?.isConnected) return;
    const found = document.getElementById(DASHBOARD_HEADER_SLOT_ID);
    if (found !== dashboardHeaderSlot) setDashboardHeaderSlot(found);
  });
  const dashboardHeaderPortal = dashboardHeaderSlot && createPortal(
    <div data-tutorial="dashboard-title">
      <h1 className="text-3xl font-bold mb-2 text-white">
        <Trans t={t} i18nKey="saudacao.bemVindo" values={{ saudacao: getSaudacao() }} components={{ destaque: <span className="text-blue-300" /> }} />
      </h1>
      <p className="text-white/60 text-base italic">
        {getFraseDiaria()}
      </p>
    </div>,
    dashboardHeaderSlot
  );

  if (loading || carregandoAssinatura) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-muted-foreground">{t("carregando")}</div>
      </div>
    );
  }

  const totalFaturamento = metrics.faturamentoServicos + metrics.faturamentoProdutos + metrics.faturamentoDispositivos + metrics.faturamentoAvulsos;

  // Variações % — reorganização visual (Parte 2): vs. mês anterior no card
  // "Faturamento Total"/"Lucro Líquido", vs. ontem nos cards "Hoje".
  const variacaoFaturamentoMes = calcularVariacaoPercentual(totalFaturamento, metricsMesAnterior.faturamentoTotal);
  const variacaoLucroLiquidoMes = calcularVariacaoPercentual(financeiroData.lucroLiquido, metricsMesAnterior.lucroLiquido);
  const variacaoFaturamentoHoje = calcularVariacaoPercentual(hojeData.faturamento, hojeAnteriorData.faturamento);
  const variacaoLucroHoje = calcularVariacaoPercentual(hojeData.lucro, hojeAnteriorData.lucro);

  const sparklineFaturamentoTotal = serieHistorica.map(p => p.faturamento);
  const sparklineFaturamentoAssistencia = serieHistorica.map(p => p.faturamentoAssistencia);
  const sparklineFaturamentoProdutos = serieHistorica.map(p => p.faturamentoProdutos);
  const sparklineFaturamentoDispositivos = serieHistorica.map(p => p.faturamentoDispositivos);

  return (
    <AppLayout>
      <FormatoMoedaProvider value={fmt.moeda}>
      <main className={`flex-1 p-4 sm:p-6 lg:p-8 overflow-auto ${isDesktop ? "mx-auto w-full max-w-[1614px] lg:pt-1" : ""}`}>
      <TutorialAutoStart />
      <CardPrimeirosPassos />
      <div className="mb-4 empty:hidden"><AvisoCustoNaoConfirmado /></div>

      {isDesktop && (
        <>
          {assinatura && isDonoLoja && !carregandoPermissoes && !carregandoIdentidade && !isGerenteFilial && (
            <CardPlanoDesktop assinatura={assinatura} planoVencido={planoVencido} />
          )}

          {/* ============ SAUDAÇÃO E FILTROS — COMPUTADOR ============ */}
          <div className="mb-5 flex flex-col gap-3 min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:justify-between">
            <div data-tutorial="dashboard-title" className="min-w-0">
              <h1 className="mb-0.5 text-[26px] font-bold leading-8 text-foreground">
                {nomeUsuario
                  ? <Trans t={t} i18nKey="saudacao.comNome" values={{ saudacao: getSaudacao() }} components={{ destaque: <span className="text-primary">{nomeUsuario}</span> }} />
                  : <Trans t={t} i18nKey="saudacao.bemVindo" values={{ saudacao: getSaudacao() }} components={{ destaque: <span className="text-primary" /> }} />
                }
                {" "}<span aria-hidden>👋</span>
              </h1>
              <p className="text-sm text-muted-foreground">{getFraseDiaria()}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Select value={mesSelecionado} onValueChange={setMesSelecionado}>
                <SelectTrigger className="h-9 w-[240px] rounded-xl bg-card">
                  <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                  <SelectValue placeholder={t("mes.selecione")}>
                    {(mesSelecionado === "atual"
                      ? format(new Date(), t("mes.formato"), { locale: fmt.localeDateFns })
                      : opçõesMeses.find(m => m.valor === mesSelecionado)?.label || ""
                    ).replace(/^\w/, c => c.toUpperCase())}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="atual">{t("mes.atual")}</SelectItem>
                  {opçõesMeses.map((mes) => (
                    <SelectItem key={mes.valor} value={mes.valor}>
                      {mes.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {mounted && (
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 rounded-xl"
                  onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                  title={theme === "dark" ? t("tema.claro") : t("tema.escuro")}
                  data-tutorial="theme-toggle"
                >
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </Button>
              )}
            </div>
          </div>
        </>
      )}

      {!isDesktop && (
        <>
      {/* ============ TOPO — DESKTOP (layout original, inalterado) ============ */}
      <div className="hidden sm:flex sm:flex-row sm:items-center justify-between gap-4 mb-6 sm:mb-8">
        <div data-tutorial="dashboard-title">
          <h1 className="text-2xl sm:text-3xl font-semibold mb-1">
            {nomeUsuario
              ? <Trans t={t} i18nKey="saudacao.comNome" values={{ saudacao: getSaudacao() }} components={{ destaque: <span className="text-primary">{nomeUsuario}</span> }} />
              : <Trans t={t} i18nKey="saudacao.bemVindo" values={{ saudacao: getSaudacao() }} components={{ destaque: <span className="text-primary" /> }} />
            }
          </h1>
          <p className="text-muted-foreground text-sm sm:text-base italic">
            {getFraseDiaria()}
          </p>
        </div>
        <div className="flex flex-col items-stretch sm:items-end gap-2">
          <p className="text-muted-foreground text-sm font-medium sm:text-right">
            {mesSelecionado === "atual"
              ? format(new Date(), t("mes.formato"), { locale: fmt.localeDateFns }).replace(/^\w/, c => c.toUpperCase())
              : (opçõesMeses.find(m => m.valor === mesSelecionado)?.label || "").replace(/^\w/, c => c.toUpperCase())}
          </p>
          <div className="flex items-center gap-3">
            <CardCotacaoDolar />
            <Select value={mesSelecionado} onValueChange={setMesSelecionado}>
              <SelectTrigger className="flex-1 sm:flex-none sm:w-[200px]">
                <CalendarIcon className="h-4 w-4 mr-2 shrink-0" />
                <SelectValue placeholder={t("mes.selecione")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="atual">{t("mes.atual")}</SelectItem>
                {opçõesMeses.map((mes) => (
                  <SelectItem key={mes.valor} value={mes.valor}>
                    {mes.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {mounted && (
              <Button
                variant="outline"
                size="icon"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                title={theme === "dark" ? t("tema.claro") : t("tema.escuro")}
                data-tutorial="theme-toggle"
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* ============ TOPO — MOBILE/PWA (novo layout) ============ */}
      {/* Saudação é teleportada via portal (ver dashboardHeaderPortal acima)
          para dentro do MobileHeader — bloco único com gradiente escuro e
          cantos arredondados. O card de cotação/plano fica fora do
          cabeçalho, aqui no conteúdo normal da página. */}
      {dashboardHeaderPortal}
      <div className="sm:hidden">
        {/* Linha compacta: cotação USD/BRL + status do plano — card único dividido, estilo mockup */}
        <div
          className="flex items-stretch rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 mt-4 mb-4 cursor-pointer"
          onClick={() => navigate("/plano")}
          role="button"
        >
          <div className="flex items-center gap-2.5 flex-1 p-3">
            <div className="h-9 w-9 rounded-full bg-blue-500/20 flex items-center justify-center shrink-0">
              <DollarSign className="h-4 w-4 text-blue-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-slate-400 leading-tight">USD/BRL</p>
              <p className="text-sm font-bold text-white leading-tight">
                {cotacaoDolar ? `R$ ${cotacaoDolar.toFixed(4)}` : "···"}
              </p>
              {variacaoCotacaoDolar !== null && (
                <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold rounded-md px-1 mt-0.5 ${variacaoCotacaoDolar >= 0 ? 'text-emerald-400 bg-emerald-500/10' : 'text-red-400 bg-red-500/10'}`}>
                  {variacaoCotacaoDolar >= 0 ? <ArrowUpRight className="h-2.5 w-2.5" /> : <ArrowDownRight className="h-2.5 w-2.5" />}
                  {Math.abs(variacaoCotacaoDolar).toFixed(2)}%
                </span>
              )}
            </div>
          </div>

          <div className="w-px bg-white/10 my-3" />

          <div className="flex items-center gap-2.5 flex-1 p-3">
            <div className="h-9 w-9 rounded-full bg-indigo-500/20 flex items-center justify-center shrink-0">
              <Crown className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="min-w-0 flex-1">
              {planoVencido ? (
                // Já foi pagante e o plano venceu (continua com os recursos do free)
                <>
                  <p className="text-sm font-bold text-red-300 leading-tight">{t("plano.vencido")}</p>
                  <p className="text-[10px] text-slate-300 leading-tight font-semibold">{t("plano.renovar")}</p>
                </>
              ) : infoPlanoMobile ? (
                <>
                  <p className="text-sm font-bold text-white leading-tight">{t(`plano.nomes.${assinatura?.plano_tipo}`, { defaultValue: infoPlanoMobile.nome })}</p>
                  {infoPlanoMobile.diasRestantes !== null ? (
                    <p className="text-[10px] text-slate-400 leading-tight">
                      <Trans
                        t={t}
                        i18nKey="plano.expiraEm"
                        components={{
                          destaque: (
                            <span className="text-indigo-400 font-semibold">
                              {infoPlanoMobile.diasRestantes > 0 ? t("plano.diasRestantes", { count: infoPlanoMobile.diasRestantes }) : t("plano.expirado")}
                            </span>
                          ),
                        }}
                      />
                    </p>
                  ) : (
                    <p className="text-[10px] text-slate-400 leading-tight">{t("plano.ativo")}</p>
                  )}
                </>
              ) : (
                <p className="text-sm font-bold text-white leading-tight">{t("plano.ver")}</p>
              )}
            </div>
            <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
          </div>
        </div>

        {/* Linha: seletor de mês + tema */}
        <div className="flex items-center gap-3 mb-6">
          <Select value={mesSelecionado} onValueChange={setMesSelecionado}>
            <SelectTrigger className="flex-1 rounded-xl">
              <CalendarIcon className="h-4 w-4 mr-2 shrink-0" />
              <SelectValue placeholder={t("mes.selecione")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="atual">{t("mes.atual")}</SelectItem>
              {opçõesMeses.map((mes) => (
                <SelectItem key={mes.valor} value={mes.valor}>
                  {mes.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {mounted && (
            <Button
              variant="outline"
              size="icon"
              className="rounded-xl"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              title={theme === "dark" ? t("tema.claro") : t("tema.escuro")}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          )}
        </div>
      </div>

        </>
      )}

      {/* Banner de Ativação de Notificações */}
      <BannerAtivarNotificacoes />

      {/* Banners de trial agora ficam no AppLayout */}

      {/* Avisos do Sistema */}
      <CardAvisosSistema />

      <AtalhoRelatorioDoDia className="mb-6" />

      {/* Dashboard bloqueado para funcionário - mostra layout sem dados */}
      {dashboardBloqueado && (
        <Alert className="mb-6">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("acessoRestrito.titulo")}</AlertTitle>
          <AlertDescription>
            {t("acessoRestrito.descricao")}
          </AlertDescription>
        </Alert>
      )}



      {!dashboardBloqueado && (
        <>
          {/* Banner de Trial Expirado */}
          {!migracaoNecessaria && isTrialExpirado && (
            <Alert className="mb-6 border-2 border-primary bg-gradient-to-r from-primary/10 via-primary/5 to-background">
              <Sparkles className="h-5 w-5 text-primary" />
              <AlertTitle className="text-lg font-bold flex items-center gap-2">
                {t("trialExpirado.titulo")}
              </AlertTitle>
              <AlertDescription className="space-y-3">
                <p className="text-sm">
                  {t("trialExpirado.descricao")}
                </p>
                <Button onClick={() => navigate("/plano")} className="w-full sm:w-auto">
                  <Crown className="mr-2 h-4 w-4" />
                  {t("trialExpirado.verPlanos")}
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {/* Fiscal pelo plano, ainda sem concluir a ativação: só o dono, na matriz. */}
          {isDonoLoja && !carregandoPermissoes && !carregandoIdentidade && !isGerenteFilial && !isFilial && <CartaoAtiveNotas adiavel className="mb-6" />}

          {/* Divulgação NF-e em breve — só o dono da loja; some sozinho após a data limite */}
          <BannerNfeEmBreve visivel={isDonoLoja && !carregandoPermissoes && !carregandoIdentidade && !isGerenteFilial} />

          {isDesktop ? (
            <>
              <h2 className="mb-3 flex items-center gap-2.5 text-xl font-extrabold text-foreground">
                <ChartNoAxesCombined className="h-5 w-5 text-primary" />
                {t("resumo.titulo")}
              </h2>
              <HeroFaturamentoDesktop
                fundo={
                  carregandoCores
                    ? "#0f172a"
                    : faturamentoPersonalizado(cores)
                      ? `linear-gradient(135deg, ${cores.card_faturamento_from}, ${cores.card_faturamento_via}, ${cores.card_faturamento_to})`
                      : GRADIENTE_HERO_PADRAO
                }
                carregando={carregandoMes}
                carregandoComparacao={carregandoComparacao}
                mesEmAndamento={periodoComparacaoMesAnterior(datasMesAtualParaResumo.inicio).mesEmAndamento}
                total={totalFaturamento}
                variacaoTotal={variacaoFaturamentoMes}
                serieDoMes={serieDoMes.map(p => p.faturamento)}
                assistencia={metrics.faturamentoServicos + metrics.faturamentoAvulsos}
                produtos={metrics.faturamentoProdutos}
                dispositivos={metrics.faturamentoDispositivos}
                lucroLiquido={financeiroData.lucroLiquido}
                variacaoLucro={variacaoLucroLiquidoMes}
              />
              <CardsHojeDesktop
                carregando={hojeData.carregando}
                faturamento={hojeData.faturamento}
                lucro={hojeData.lucro}
                variacaoFaturamento={variacaoFaturamentoHoje}
                variacaoLucro={variacaoLucroHoje}
                serieFaturamento={sparklineFaturamentoTotal}
                serieLucro={serieHistorica.map(p => p.lucro)}
              />
              <KpisDesktop resumo={dashboardResumo} />
            </>
          ) : (
            <>
          {/* ============ CARD ÚNICO "RESUMO FINANCEIRO" (layout do PWA, usado também no desktop) ============ */}
          <div className="mb-6">
            <h2 className="text-lg font-bold mb-3">{t("resumo.titulo")}</h2>

            <div className="relative rounded-3xl overflow-hidden border border-blue-500/30 dark:border-blue-400/20 shadow-[0_0_60px_-15px_rgba(59,130,246,0.4)] dark:shadow-[0_0_60px_-15px_rgba(59,130,246,0.3)]">
              <div
                className="absolute inset-0"
                style={{ background: `linear-gradient(135deg, ${cores.card_faturamento_from}, ${cores.card_faturamento_via}, ${cores.card_faturamento_to})` }}
              />
              <div className="absolute inset-0 opacity-10 [background-image:linear-gradient(rgba(255,255,255,.15)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.15)_1px,transparent_1px)] [background-size:32px_32px]" />
              <div className="absolute -top-10 -right-10 w-48 h-48 bg-white/10 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute inset-0 hidden dark:block bg-[linear-gradient(transparent_50%,rgba(0,0,0,0.05)_50%)] bg-[length:100%_4px] pointer-events-none opacity-20 z-0" />

              <div className="relative z-10 p-5">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-blue-200/70">{t("resumo.faturamentoTotal")}</span>
                    <Eye className="h-3.5 w-3.5 text-blue-200/50" />
                  </div>
                  <Select value={mesSelecionado} onValueChange={setMesSelecionado}>
                    <SelectTrigger className="w-auto h-7 text-xs rounded-full border-white/20 bg-white/10 text-white px-3 gap-1">
                      <SelectValue placeholder={t("mes.placeholderCurto")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="atual">{t("mes.atual")}</SelectItem>
                      {opçõesMeses.map((mes) => (
                        <SelectItem key={mes.valor} value={mes.valor}>
                          {mes.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between">
                  <h2 className="text-3xl font-bold tracking-tight text-white">
                    <ValorMonetario valor={totalFaturamento} />
                  </h2>
                  {sparklineFaturamentoTotal.length > 0 && (
                    <div className="w-28">
                      <Sparkline dados={sparklineFaturamentoTotal} cor="#60a5fa" altura={48} destacarUltimoPonto />
                    </div>
                  )}
                </div>
                <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${variacaoFaturamentoMes >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
                  {variacaoFaturamentoMes >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                  {t("resumo.vsMesAnterior", { percentual: Math.abs(variacaoFaturamentoMes).toFixed(0) })}
                </span>

                {/* breakdown por categoria — 3 colunas */}
                <div className="grid grid-cols-3 gap-2 mt-4">
                  <div className="rounded-2xl bg-black/20 p-3">
                    <p className="text-[10px] text-blue-200/70 mb-1">{t("resumo.assistencia")}</p>
                    <p className="text-sm font-bold text-white"><ValorMonetario valor={metrics.faturamentoServicos + metrics.faturamentoAvulsos} /></p>
                    {totalFaturamento > 0 && (
                      <p className="text-[10px] text-emerald-300 mt-0.5">{t("resumo.doTotal", { percentual: (((metrics.faturamentoServicos + metrics.faturamentoAvulsos) / totalFaturamento) * 100).toFixed(0) })}</p>
                    )}
                  </div>
                  <div className="rounded-2xl bg-black/20 p-3">
                    <p className="text-[10px] text-blue-200/70 mb-1">{t("resumo.produtos")}</p>
                    <p className="text-sm font-bold text-white"><ValorMonetario valor={metrics.faturamentoProdutos} /></p>
                    {totalFaturamento > 0 && (
                      <p className="text-[10px] text-blue-300 mt-0.5">{t("resumo.doTotal", { percentual: ((metrics.faturamentoProdutos / totalFaturamento) * 100).toFixed(0) })}</p>
                    )}
                  </div>
                  <div className="rounded-2xl bg-black/20 p-3">
                    <p className="text-[10px] text-blue-200/70 mb-1">{t("resumo.dispositivos")}</p>
                    <p className="text-sm font-bold text-white"><ValorMonetario valor={metrics.faturamentoDispositivos} /></p>
                    {totalFaturamento > 0 && (
                      <p className="text-[10px] text-cyan-300 mt-0.5">{t("resumo.doTotal", { percentual: ((metrics.faturamentoDispositivos / totalFaturamento) * 100).toFixed(0) })}</p>
                    )}
                  </div>
                </div>

                {/* sub-card Lucro Líquido */}
                <div className="mt-3 rounded-2xl bg-black/20 p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-full bg-emerald-500/20 flex items-center justify-center">
                      <TrendingUp className="h-4 w-4 text-emerald-300" />
                    </div>
                    <span className="text-xs text-blue-100/80">{t("resumo.lucroLiquido")}</span>
                  </div>
                  <div className="text-right">
                    <p className={`text-base font-bold ${financeiroData.lucroLiquido >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
                      <ValorMonetario valor={financeiroData.lucroLiquido} />
                    </p>
                    <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${variacaoLucroLiquidoMes >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
                      {variacaoLucroLiquidoMes >= 0 ? <ArrowUpRight className="h-2.5 w-2.5" /> : <ArrowDownRight className="h-2.5 w-2.5" />}
                      {Math.abs(variacaoLucroLiquidoMes).toFixed(0)}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ============ CARDS HOJE (layout do PWA, usado também no desktop) ============ */}
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="relative rounded-2xl overflow-hidden p-4 bg-blue-50 dark:bg-slate-950 border border-blue-200/60 dark:border-blue-500/20 shadow-[0_0_30px_-10px_rgba(59,130,246,0.25)] dark:shadow-[0_0_30px_-8px_rgba(59,130,246,0.5)]">
              <div className="h-8 w-8 rounded-full bg-blue-100 dark:bg-blue-500/20 flex items-center justify-center mb-2">
                <Activity className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              </div>
              <p className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">{t("resumo.faturamentoHoje")}</p>
              {hojeData.carregando ? (
                <div className="h-6 w-24 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
              ) : (
                <p className="text-lg font-bold text-slate-800 dark:text-white"><ValorMonetario valor={hojeData.faturamento} /></p>
              )}
              <span className={`flex items-center gap-0.5 text-[10px] font-semibold ${variacaoFaturamentoHoje >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'}`}>
                {variacaoFaturamentoHoje >= 0 ? <ArrowUpRight className="h-2.5 w-2.5" /> : <ArrowDownRight className="h-2.5 w-2.5" />}
                {t("resumo.vsOntem", { percentual: Math.abs(variacaoFaturamentoHoje).toFixed(0) })}
              </span>
              {sparklineFaturamentoTotal.length > 0 && (
                <div className="mt-2 -mx-4 -mb-4">
                  <Sparkline dados={sparklineFaturamentoTotal} cor="#3b82f6" altura={40} />
                </div>
              )}
            </div>

            <div className="relative rounded-2xl overflow-hidden p-4 bg-emerald-50 dark:bg-slate-950 border border-emerald-200/60 dark:border-emerald-500/20 shadow-[0_0_30px_-10px_rgba(16,185,129,0.25)] dark:shadow-[0_0_30px_-8px_rgba(16,185,129,0.5)]">
              <div className="h-8 w-8 rounded-full bg-emerald-100 dark:bg-emerald-500/20 flex items-center justify-center mb-2">
                <Zap className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">{t("resumo.lucroHoje")}</p>
              {hojeData.carregando ? (
                <div className="h-6 w-24 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
              ) : (
                <p className={`text-lg font-bold ${hojeData.lucro >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'}`}><ValorMonetario valor={hojeData.lucro} /></p>
              )}
              <span className={`flex items-center gap-0.5 text-[10px] font-semibold ${variacaoLucroHoje >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'}`}>
                {variacaoLucroHoje >= 0 ? <ArrowUpRight className="h-2.5 w-2.5" /> : <ArrowDownRight className="h-2.5 w-2.5" />}
                {t("resumo.vsOntem", { percentual: Math.abs(variacaoLucroHoje).toFixed(0) })}
              </span>
              {sparklineFaturamentoTotal.length > 0 && (
                <div className="mt-2 -mx-4 -mb-4">
                  <Sparkline dados={serieHistorica.map(p => p.lucro)} cor="#10b981" altura={40} />
                </div>
              )}
            </div>
          </div>

          {/* Atalhos rápidos (layout do PWA, usado também no desktop) */}
          <div className="grid grid-cols-5 gap-2 mb-6">
            <button
              onClick={() => navigate("/os")}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 py-3 px-1"
            >
              <div className="h-9 w-9 rounded-xl bg-blue-500/20 flex items-center justify-center">
                <ClipboardList className="h-4 w-4 text-blue-400" />
              </div>
              <p className="text-base font-bold text-white leading-tight">{dashboardResumo.osAbertas}</p>
              <p className="text-[10px] text-slate-300 leading-tight text-center">{t("atalhos.ordens")}</p>
              <p className="text-[9px] text-blue-400 leading-tight text-center">{t("atalhos.abertas")}</p>
            </button>

            <button
              onClick={() => navigate("/clientes")}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 py-3 px-1"
            >
              <div className="h-9 w-9 rounded-xl bg-violet-500/20 flex items-center justify-center">
                <Users className="h-4 w-4 text-violet-400" />
              </div>
              <p className="text-base font-bold text-white leading-tight">{dashboardResumo.totalClientes}</p>
              <p className="text-[10px] text-slate-300 leading-tight text-center">{t("atalhos.clientes")}</p>
            </button>

            <button
              onClick={() => navigate("/produtos")}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 py-3 px-1"
            >
              <div className="h-9 w-9 rounded-xl bg-orange-500/20 flex items-center justify-center">
                <Package className="h-4 w-4 text-orange-400" />
              </div>
              <p className="text-base font-bold text-white leading-tight">{dashboardResumo.totalProdutos}</p>
              <p className="text-[10px] text-slate-300 leading-tight text-center">{t("atalhos.produtos")}</p>
            </button>

            <button
              onClick={() => navigate("/vendas")}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 py-3 px-1"
            >
              <div className="h-9 w-9 rounded-xl bg-teal-500/20 flex items-center justify-center">
                <Wallet className="h-4 w-4 text-teal-400" />
              </div>
              <p className="text-base font-bold text-white leading-tight">{dashboardResumo.pagamentosPendentes}</p>
              <p className="text-[10px] text-slate-300 leading-tight text-center">{t("atalhos.pagamentos")}</p>
              <p className="text-[9px] text-teal-400 leading-tight text-center">{t("atalhos.pendentes")}</p>
            </button>

            <button
              onClick={() => navigate("/os?status=atrasadas")}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 py-3 px-1"
            >
              <div className="h-9 w-9 rounded-xl bg-red-500/20 flex items-center justify-center">
                <AlertOctagon className="h-4 w-4 text-red-400" />
              </div>
              <p className="text-base font-bold text-white leading-tight">{dashboardResumo.alertasUrgentes}</p>
              <p className="text-[10px] text-slate-300 leading-tight text-center">{t("atalhos.alertas")}</p>
              <p className="text-[9px] text-red-400 leading-tight text-center">{t("atalhos.urgentes")}</p>
            </button>
          </div>

            </>
          )}

          {/* ============ CARDS POR CATEGORIA (layout do PWA, usado também no desktop) ============ */}
          <div className="grid grid-cols-1 gap-3 mb-4">
            <div className="rounded-2xl border bg-card p-3 flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-blue-100 dark:bg-blue-500/15 flex items-center justify-center shrink-0">
                <Wrench className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold">{t("categorias.assistencia")}</p>
                <p className="text-sm font-bold text-slate-800 dark:text-white">
                  {hojeData.carregando ? "—" : <ValorMonetario valor={hojeData.faturamentoAssistencia} />}
                </p>
              </div>
              {sparklineFaturamentoAssistencia.length > 0 && (
                <div className="w-14 shrink-0">
                  <Sparkline dados={sparklineFaturamentoAssistencia} cor="#3b82f6" altura={28} />
                </div>
              )}
              <button onClick={() => navigate("/os")} className="text-[10px] text-blue-600 dark:text-blue-400 font-medium shrink-0">
                {t("categorias.verDetalhes")}
              </button>
            </div>

            <div className="rounded-2xl border bg-card p-3 flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-violet-100 dark:bg-violet-500/15 flex items-center justify-center shrink-0">
                <Package className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold">{t("categorias.produtosPecas")}</p>
                <p className="text-sm font-bold text-slate-800 dark:text-white">
                  {hojeData.carregando ? "—" : <ValorMonetario valor={hojeData.faturamentoProdutosPecas} />}
                </p>
              </div>
              {sparklineFaturamentoProdutos.length > 0 && (
                <div className="w-14 shrink-0">
                  <Sparkline dados={sparklineFaturamentoProdutos} cor="#8b5cf6" altura={28} />
                </div>
              )}
              <button onClick={() => navigate("/produtos")} className="text-[10px] text-violet-600 dark:text-violet-400 font-medium shrink-0">
                {t("categorias.verDetalhes")}
              </button>
            </div>

            <div className="rounded-2xl border bg-card p-3 flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-cyan-100 dark:bg-cyan-500/15 flex items-center justify-center shrink-0">
                <Smartphone className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold">{t("categorias.dispositivos")}</p>
                <p className="text-sm font-bold text-slate-800 dark:text-white">
                  {hojeData.carregando ? "—" : <ValorMonetario valor={hojeData.faturamentoDispositivos} />}
                </p>
              </div>
              {sparklineFaturamentoDispositivos.length > 0 && (
                <div className="w-14 shrink-0">
                  <Sparkline dados={sparklineFaturamentoDispositivos} cor="#06b6d4" altura={28} />
                </div>
              )}
              <button onClick={() => navigate("/dispositivos")} className="text-[10px] text-cyan-600 dark:text-cyan-400 font-medium shrink-0">
                {t("categorias.verDetalhes")}
              </button>
            </div>
          </div>

          {/* Cards Financeiros */}
          {/* ===== DESKTOP (>= sm): 8 métricas em grade compacta, estilo dos cards
               escuros dos atalhos rápidos. Reaproveita exatamente os mesmos
               dados/cálculos do bloco mobile logo abaixo — só reestilização. ===== */}
          <div className="hidden sm:grid grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5 gap-3 mb-6">
            {/* Faturamento Total */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-blue-500/20 flex items-center justify-center">
                <DollarSign className="h-4 w-4 text-blue-400" />
              </div>
              <p className="text-lg font-bold text-blue-300 leading-tight">
                <ValorMonetario valor={totalFaturamento} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.faturamentoTotal")}</p>
            </div>

            {/* Lucro Bruto */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-green-500/20 flex items-center justify-center">
                <TrendingUp className="h-4 w-4 text-green-400" />
              </div>
              <p className={`text-lg font-bold leading-tight ${financeiroData.lucroTotal >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                <ValorMonetario valor={financeiroData.lucroTotal} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.lucroBruto")}</p>
            </div>

            {/* Lucro Líquido */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/20 flex items-center justify-center">
                <Wallet className="h-4 w-4 text-emerald-400" />
              </div>
              <p className={`text-lg font-bold leading-tight ${financeiroData.lucroLiquido >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                <ValorMonetario valor={financeiroData.lucroLiquido} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.lucroLiquido")}</p>
              <p className="text-[9px] text-slate-500 leading-tight -mt-1">{t("cards.aposDespesas")}</p>
            </div>

            {/* Margem de Lucro */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-blue-500/20 flex items-center justify-center">
                <Percent className="h-4 w-4 text-blue-400" />
              </div>
              <p className={`text-lg font-bold leading-tight ${financeiroData.margemLucro >= 0 ? 'text-blue-300' : 'text-red-400'}`}>
                {financeiroData.margemLucro.toFixed(1)}%
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.margemLucro")}</p>
            </div>

            {/* Custo Total do Mês */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-orange-500/20 flex items-center justify-center">
                <TrendingDown className="h-4 w-4 text-orange-400" />
              </div>
              <p className="text-lg font-bold text-orange-400 leading-tight">
                <ValorMonetario valor={financeiroData.custoTotal + financeiroData.custoOperacional} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.custoTotalMes")}</p>
            </div>

            {/* Despesas Operacionais */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-rose-500/20 flex items-center justify-center">
                <TrendingDown className="h-4 w-4 text-rose-400" />
              </div>
              <p className="text-lg font-bold text-rose-400 leading-tight">
                <ValorMonetario valor={financeiroData.custoOperacional} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.despesasOperacionais")}</p>
            </div>

            {/* Contas a Pagar Hoje */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="flex items-center justify-between">
                <div className="h-9 w-9 rounded-xl bg-red-500/20 flex items-center justify-center">
                  <AlertTriangle className="h-4 w-4 text-red-400" />
                </div>
                <span className="text-[10px] text-slate-400 shrink-0">{t("cards.contasQtd", { count: financeiroData.contasHojeQtd })}</span>
              </div>
              <p className="text-lg font-bold text-red-400 leading-tight">
                <ValorMonetario valor={financeiroData.contasHojeTotal} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.contasPagarHoje")}</p>
            </div>

            {/* Taxas de Cartão */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-purple-500/20 flex items-center justify-center">
                <CreditCard className="h-4 w-4 text-purple-400" />
              </div>
              <p className="text-lg font-bold text-purple-300 leading-tight">
                <ValorMonetario valor={financeiroData.taxasCartao} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.taxasCartao")}</p>
            </div>

            {/* Total a Receber Hoje — dinheiro entrando (verde), contraponto de "Contas a Pagar Hoje" */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="flex items-center justify-between">
                <div className="h-9 w-9 rounded-xl bg-green-500/20 flex items-center justify-center">
                  <TrendingUp className="h-4 w-4 text-green-400" />
                </div>
                <span className="text-[10px] text-slate-400 shrink-0">{t("cards.contasQtd", { count: financeiroData.receberHojeQtd })}</span>
              </div>
              <p className="text-lg font-bold text-green-400 leading-tight">
                <ValorMonetario valor={financeiroData.receberHojeTotal} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.receberHoje")}</p>
            </div>

            {/* Total a Receber do Mês — período (inicio/fim) já filtrado no Dashboard */}
            <div className="flex flex-col gap-2 rounded-2xl bg-slate-900 dark:bg-slate-900/80 border border-white/5 p-4">
              <div className="h-9 w-9 rounded-xl bg-green-500/20 flex items-center justify-center">
                <Wallet className="h-4 w-4 text-green-400" />
              </div>
              <p className="text-lg font-bold text-green-400 leading-tight">
                <ValorMonetario valor={financeiroData.receberMesTotal} />
              </p>
              <p className="text-[11px] text-slate-400 leading-tight">{t("cards.receberMes")}</p>
            </div>
          </div>

          {/* Cards Financeiros — MOBILE/PWA (inalterado, agora restrito a telas < sm) */}
          <div className="grid grid-cols-1 gap-4 mb-6 sm:hidden">
            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-primary">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-primary/10 flex items-center justify-center">
                  <DollarSign className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.faturamentoTotal")}</p>
              <p className="text-lg sm:text-xl font-semibold text-primary">
                <ValorMonetario valor={totalFaturamento} />
              </p>
            </Card>

            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-green-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <TrendingUp className="h-5 w-5 sm:h-6 sm:w-6 text-green-600 dark:text-green-400" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.lucroBruto")}</p>
              <p className={`text-lg sm:text-xl font-semibold ${financeiroData.lucroTotal >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                <ValorMonetario valor={financeiroData.lucroTotal} />
              </p>
            </Card>

            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-emerald-600">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                  <Wallet className="h-5 w-5 sm:h-6 sm:w-6 text-emerald-600 dark:text-emerald-400" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.lucroLiquido")}</p>
              <p className="text-xs text-muted-foreground mb-1">{t("cards.aposDespesas")}</p>
              <p className={`text-lg sm:text-xl font-semibold ${financeiroData.lucroLiquido >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                <ValorMonetario valor={financeiroData.lucroLiquido} />
              </p>
            </Card>

            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-blue-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                  <Percent className="h-5 w-5 sm:h-6 sm:w-6 text-blue-600 dark:text-blue-400" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.margemLucro")}</p>
              <p className={`text-lg sm:text-xl font-semibold ${financeiroData.margemLucro >= 0 ? 'text-blue-600 dark:text-blue-400' : 'text-red-600 dark:text-red-400'}`}>
                {financeiroData.margemLucro.toFixed(1)}%
              </p>
            </Card>

            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-orange-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center">
                  <TrendingDown className="h-5 w-5 sm:h-6 sm:w-6 text-orange-600 dark:text-orange-400" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.custoTotalMes")}</p>
              <p className="text-lg sm:text-xl font-semibold text-orange-600 dark:text-orange-400">
                <ValorMonetario valor={financeiroData.custoTotal + financeiroData.custoOperacional} />
              </p>
            </Card>

            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-rose-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-rose-100 dark:bg-rose-900/30 flex items-center justify-center">
                  <TrendingDown className="h-5 w-5 sm:h-6 sm:w-6 text-rose-600 dark:text-rose-400" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.despesasOperacionais")}</p>
              <p className="text-lg sm:text-xl font-semibold text-rose-600 dark:text-rose-400">
                <ValorMonetario valor={financeiroData.custoOperacional} />
              </p>
            </Card>

            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-red-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                  <AlertTriangle className="h-5 w-5 sm:h-6 sm:w-6 text-red-600 dark:text-red-400" />
                </div>
                <div className="text-right">
                  <p className="text-xl sm:text-2xl font-semibold">{financeiroData.contasHojeQtd}</p>
                  <p className="text-xs text-muted-foreground">{t("cards.contasPalavra", { count: financeiroData.contasHojeQtd })}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.contasPagarHoje")}</p>
              <p className="text-lg sm:text-xl font-semibold text-red-600 dark:text-red-400">
                <ValorMonetario valor={financeiroData.contasHojeTotal} />
              </p>
            </Card>

            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-purple-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center">
                  <CreditCard className="h-5 w-5 sm:h-6 sm:w-6 text-purple-600 dark:text-purple-400" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.taxasCartao")}</p>
              <p className="text-lg sm:text-xl font-semibold text-purple-600 dark:text-purple-400">
                <ValorMonetario valor={financeiroData.taxasCartao} />
              </p>
            </Card>

            {/* Total a Receber Hoje — dinheiro entrando (verde), contraponto de "Contas a Pagar Hoje" */}
            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-green-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <TrendingUp className="h-5 w-5 sm:h-6 sm:w-6 text-green-600 dark:text-green-400" />
                </div>
                <div className="text-right">
                  <p className="text-xl sm:text-2xl font-semibold">{financeiroData.receberHojeQtd}</p>
                  <p className="text-xs text-muted-foreground">{t("cards.contasPalavra", { count: financeiroData.receberHojeQtd })}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.receberHoje")}</p>
              <p className="text-lg sm:text-xl font-semibold text-green-600 dark:text-green-400">
                <ValorMonetario valor={financeiroData.receberHojeTotal} />
              </p>
            </Card>

            {/* Total a Receber do Mês — período (inicio/fim) já filtrado no Dashboard */}
            <Card className="p-4 sm:p-6 shadow-md rounded-2xl border-l-4 border-l-green-500">
              <div className="flex items-center justify-between mb-3">
                <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <Wallet className="h-5 w-5 sm:h-6 sm:w-6 text-green-600 dark:text-green-400" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-1">{t("cards.receberMes")}</p>
              <p className="text-lg sm:text-xl font-semibold text-green-600 dark:text-green-400">
                <ValorMonetario valor={financeiroData.receberMesTotal} />
              </p>
            </Card>

          </div>

          {/* Métricas */}
          <div className="grid grid-cols-1 gap-4 sm:gap-6 mb-6 sm:mb-8">
            <Card className="p-6 shadow-md hover:shadow-lg transition-shadow rounded-2xl">
              <div className="flex items-center justify-between mb-4">
                <div className="h-12 w-12 rounded-xl bg-success/10 flex items-center justify-center">
                  <Wrench className="h-6 w-6 text-success" />
                </div>
                <div className="text-right">
                  <p className="text-2xl font-semibold">{metrics.numServicos}</p>
                  <p className="text-xs text-muted-foreground">{t("metricas.servicosPalavra", { count: metrics.numServicos })}</p>
                </div>
              </div>
              <div className="space-y-2">
                <div>
                  <p className="text-sm text-muted-foreground">{t("metricas.faturamentoOS")}</p>
                  <p className="text-xl font-semibold"><ValorMonetario valor={metrics.faturamentoServicos} /></p>
                </div>
                {metrics.numAvulsos > 0 && (
                  <div>
                    <p className="text-sm text-muted-foreground">{t("metricas.servicosAvulsos", { quantidade: metrics.numAvulsos })}</p>
                    <p className="text-lg font-semibold text-violet-600 dark:text-violet-400"><ValorMonetario valor={metrics.faturamentoAvulsos} /></p>
                  </div>
                )}
                <div className="flex justify-between items-center pt-2 border-t">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("metricas.custo")}</p>
                    <p className="text-sm font-medium text-orange-600 dark:text-orange-400"><ValorMonetario valor={metrics.custoServicos + metrics.custoAvulsos} /></p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t("metricas.margem")}</p>
                    <p className={`text-sm font-semibold ${metrics.margemServicos >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {metrics.margemServicos.toFixed(1)}%
                    </p>
                  </div>
                </div>
              </div>
            </Card>

            <Card className="p-6 shadow-md hover:shadow-lg transition-shadow rounded-2xl">
              <div className="flex items-center justify-between mb-4">
                <div className="h-12 w-12 rounded-xl bg-accent flex items-center justify-center">
                  <Package className="h-6 w-6 text-foreground" />
                </div>
                <div className="text-right">
                  <p className="text-2xl font-semibold">{metrics.numProdutos}</p>
                  <p className="text-xs text-muted-foreground">{t("metricas.produtosPalavra", { count: metrics.numProdutos })}</p>
                </div>
              </div>
              <div className="space-y-2">
                <div>
                  <p className="text-sm text-muted-foreground">{t("metricas.faturamento")}</p>
                  <p className="text-xl font-semibold"><ValorMonetario valor={metrics.faturamentoProdutos} /></p>
                </div>
                <div className="flex justify-between items-center pt-2 border-t">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("metricas.custo")}</p>
                    <p className="text-sm font-medium text-orange-600 dark:text-orange-400"><ValorMonetario valor={metrics.custoProdutos} /></p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t("metricas.margem")}</p>
                    <p className={`text-sm font-semibold ${metrics.margemProdutos >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {metrics.margemProdutos.toFixed(1)}%
                    </p>
                  </div>
                </div>
              </div>
            </Card>

            <Card className="p-6 shadow-md hover:shadow-lg transition-shadow rounded-2xl">
              <div className="flex items-center justify-between mb-4">
                <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center">
                  <Smartphone className="h-6 w-6 text-primary" />
                </div>
                <div className="text-right">
                  <p className="text-2xl font-semibold">{metrics.numDispositivos}</p>
                  <p className="text-xs text-muted-foreground">{t("metricas.dispositivosPalavra", { count: metrics.numDispositivos })}</p>
                </div>
              </div>
              <div className="space-y-2">
                <div>
                  <p className="text-sm text-muted-foreground">{t("metricas.faturamento")}</p>
                  <p className="text-xl font-semibold"><ValorMonetario valor={metrics.faturamentoDispositivos} /></p>
                </div>
                <div className="flex justify-between items-center pt-2 border-t">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("metricas.custo")}</p>
                    <p className="text-sm font-medium text-orange-600 dark:text-orange-400"><ValorMonetario valor={metrics.custoDispositivos} /></p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t("metricas.margem")}</p>
                    <p className={`text-sm font-semibold ${metrics.margemDispositivos >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {metrics.margemDispositivos.toFixed(1)}%
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* Vendas do período: números, dia da semana e mais vendidos (consulta própria, pela data da venda) */}
          <SecaoVendasPeriodo
            inicio={format(datasMesAtualParaResumo.inicio, "yyyy-MM-dd")}
            fim={format(datasMesAtualParaResumo.fim, "yyyy-MM-dd")}
          />

          {/* Gráficos de Análise */}
          <div className="mb-6">
            <Suspense fallback={<div className="h-48 rounded-xl bg-muted/40 animate-pulse" />}>
              <GraficosDashboard
                metricas={{
                  faturamentoServicos: metrics.faturamentoServicos,
                  faturamentoProdutos: metrics.faturamentoProdutos,
                  faturamentoDispositivos: metrics.faturamentoDispositivos,
                  custoServicos: metrics.custoServicos,
                  custoProdutos: metrics.custoProdutos,
                  custoDispositivos: metrics.custoDispositivos,
                }}
                produtosMenosVendidos={produtosMenosVendidos}
                isDemoMode={isTrialExpirado}
              />
            </Suspense>
          </div>

          {/* Ações Rápidas */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Button
              size="lg"
              className="h-auto py-4 sm:py-6"
              onClick={() => navigate("/os")}
            >
              <div className="flex flex-col items-center gap-1 sm:gap-2">
                <Wrench className="h-5 w-5 sm:h-6 sm:w-6" />
                <span className="text-xs sm:text-sm">{t("acoes.novaOS")}</span>
              </div>
            </Button>

            <Button
              size="lg"
              variant="secondary"
              className="h-auto py-4 sm:py-6"
              onClick={() => navigate("/pdv")}
            >
              <div className="flex flex-col items-center gap-1 sm:gap-2">
                <DollarSign className="h-5 w-5 sm:h-6 sm:w-6" />
                <span className="text-xs sm:text-sm">{t("acoes.pdv")}</span>
              </div>
            </Button>

            <Button
              size="lg"
              variant="outline"
              className="h-auto py-4 sm:py-6 col-span-2"
              onClick={() => navigate("/produtos")}
            >
              <div className="flex flex-col items-center gap-1 sm:gap-2">
                <Package className="h-5 w-5 sm:h-6 sm:w-6" />
                <span className="text-xs sm:text-sm">{t("acoes.estoque")}</span>
              </div>
            </Button>
          </div>

          {/* Card de Feedback */}
          <div className="mt-6">
            <CardFeedback />
          </div>
        </>
      )}
      
    </main>
      </FormatoMoedaProvider>
  </AppLayout>
  );
};

export default Dashboard;
