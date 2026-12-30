import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { limitesDiaBrasilia } from "@/lib/dataBrasilia";
import {
  LucroPorItem,
  CustoOperacional,
  ContaPagaDetalhe,
  TaxaCartaoDetalhe,
  EvolucaoMensal,
  ResumoFinanceiro,
  FiltrosRelatorio,
} from "@/types/relatorio";
import { useRef, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { getFinancialQueryDateBounds } from "@/lib/vendasFinanceiras";
import { buscarTodasAsLinhas, emLotes, OS_POR_CONSULTA } from "@/lib/financeiro/buscarPaginado";
import { agruparLucroPorItem, mesBrasilia, montarLancamentos, type DadosLucro, type OrdemLucroLinha } from "@/lib/financeiro/lucroPorItem.core";
import { montarEvolucaoMensal } from "@/lib/financeiro/evolucaoMensal.core";
import { montarDREDetalhe, type DREDetalhe } from "@/lib/financeiro/dreDetalhado.core";
import { useIdentidadeLeitura } from "./useResolvedUserId";
import { ehDespesaOperacional } from "@/lib/financeiro/despesasOperacionais";

export interface DREDoPeriodo {
  resumo: ResumoFinanceiro;
  evolucao: EvolucaoMensal[];
  detalhe: DREDetalhe;
  avulsasDeTodasAsLojas: boolean;
  /** Contas pagas com categoria vazia no banco: a consulta dos custos operacionais não as traz. */
  contasSemCategoria: { quantidade: number; valor: number };
}

const somarValores = (contas: readonly { valor: number | null }[]) => contas.reduce((soma, c) => soma + Number(c.valor || 0), 0);

export const useRelatorios = () => {
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { userId: resolvedUserId, empresaId: empresaFiltro, carregando: identidadeCarregando, isFilial } = useIdentidadeLeitura();
  const empresaFiltroRef = useRef(empresaFiltro);
  const isFilialRef = useRef(isFilial);
  const resolvedUserIdRef = useRef(resolvedUserId);
  const identidadeCarregandoRef = useRef(identidadeCarregando);
  useEffect(() => { empresaFiltroRef.current = empresaFiltro; isFilialRef.current = isFilial; }, [empresaFiltro, isFilial]);
  useEffect(() => { resolvedUserIdRef.current = resolvedUserId; }, [resolvedUserId]);
  useEffect(() => { identidadeCarregandoRef.current = identidadeCarregando; }, [identidadeCarregando]);

  const parseFiltroDate = (date: string, endOfDay = false) => {
    const [year, month, day] = date.split("-").map(Number);
    return endOfDay
      ? new Date(year, month - 1, day, 23, 59, 59, 999)
      : new Date(year, month - 1, day, 0, 0, 0, 0);
  };

  // ATENÇÃO: réplica em SQL no bloco 5 de fn_extrato_eventos_raw (migration
  // supabase/migrations/20260909150000_extrato_financeiro.sql), usada pela
  // tela Financeiro → Extrato. Se mudar esta função, atualize a migration
  // também — ver scripts/verificar-extrato-financeiro/. O filtro
  // `.eq("status", "recebido")` em calcularReceitaManual (logo abaixo) também
  // tem réplica lá — é ele que mantém a linha-espelho do Serviço Avulso
  // (status='pago', bug de nomenclatura) fora dessa contagem.
  const isContaReceitaManual = (conta: { os_numero?: string | null; descricao?: string | null }) => {
    const descricao = conta.descricao ?? "";
    const ehContaDeOS = Boolean(conta.os_numero);
    const ehContaVinculadaVenda = descricao.startsWith("venda_id:");

    return !ehContaDeOS && !ehContaVinculadaVenda;
  };

  /** Dono dos dados da consulta; null = ninguém logado ou a identidade ainda está carregando. */
  const resolverUserId = async (): Promise<string | null> => {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user || identidadeCarregandoRef.current) return null;
    return resolvedUserIdRef.current ?? user.id;
  };

  /** Situação da conta a receber de cada OS, em lotes: a lista de números vai na URL. */
  const buscarStatusContasOS = async (userId: string, numerosOS: string[]) => {
    const status = new Map<string, string>();
    for (const lote of emLotes(numerosOS, OS_POR_CONSULTA)) {
      let query = supabase
        .from("contas")
        .select("os_numero, status")
        .eq("user_id", userId)
        .eq("tipo", "receber")
        .in("os_numero", lote)
        .order("id");
      if (empresaFiltroRef.current) { query = isFilialRef.current ? query.eq("empresa_id", empresaFiltroRef.current) : query.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }
      for (const c of await buscarTodasAsLinhas(query)) {
        if (c.os_numero) status.set(c.os_numero, c.status);
      }
    }
    return status;
  };

  /** Tudo o que forma receita e custo do período. Lança o erro: quem chama decide o que mostrar. */
  const carregarDadosLucro = async (userId: string, filtros: FiltrosRelatorio): Promise<DadosLucro> => {
    const inicioPeriodo = filtros.dataInicio ? parseFiltroDate(filtros.dataInicio) : null;
    const fimPeriodo = filtros.dataFim ? parseFiltroDate(filtros.dataFim, true) : null;
    const { queryInicio, queryFim } = getFinancialQueryDateBounds(inicioPeriodo, fimPeriodo);

    // Vendas NÃO canceladas, com um dia de folga: vendaNoPeriodo decide pelo dia de Brasília.
    let queryVendas = supabase
      .from("vendas")
      .select(
        `
        *,
        dispositivos (marca, modelo, preco, custo),
        produtos (nome, preco, custo),
        pecas (nome, custo)
      `
      )
      .eq("user_id", userId)
      .neq("cancelada", true)
      .order("data", { ascending: false })
      .order("id");

    if (queryInicio && queryFim) {
      queryVendas = queryVendas.or(
        `and(data.gte.${queryInicio},data.lte.${queryFim}T23:59:59),and(data_recebimento.not.is.null,data_recebimento.gte.${queryInicio},data_recebimento.lte.${queryFim}T23:59:59)`
      );
    } else if (queryInicio) {
      queryVendas = queryVendas.or(
        `data.gte.${queryInicio},and(data_recebimento.not.is.null,data_recebimento.gte.${queryInicio})`
      );
    } else if (queryFim) {
      queryVendas = queryVendas.or(
        `data.lte.${queryFim}T23:59:59,and(data_recebimento.not.is.null,data_recebimento.lte.${queryFim}T23:59:59)`
      );
    }
    if (filtros.tipo && filtros.tipo !== "todos") {
      queryVendas = queryVendas.eq("tipo", filtros.tipo);
    }
    if (empresaFiltroRef.current) { queryVendas = isFilialRef.current ? queryVendas.eq("empresa_id", empresaFiltroRef.current) : queryVendas.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }

    // Buscar ordens de serviço finalizadas/entregues (somente do usuário)
    // data_saida preenchida apenas em "entregue". Fallback: created_at (nunca muda),
    // jamais updated_at (muda a cada edição e traz OS antigas para o mês errado)
    let queryOrdens = supabase
      .from("ordens_servico")
      .select(`
        *,
        servico:servicos!ordens_servico_servico_id_fkey(id, nome, preco, custo)
      `)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .in("status", ["finalizado", "entregue", "garantia"])
      .order("data_saida", { ascending: false, nullsFirst: false })
      .order("id");

    // OS pelo dia de Brasília (00:00 a 23:59:59.999 locais, em UTC): data crua e
    // "…T23:59:59" eram lidas em UTC pelo banco e cortavam a OS entregue após as 21h.
    const osInicioISO = filtros.dataInicio ? limitesDiaBrasilia(filtros.dataInicio).inicioISO : null;
    const osFimISO = filtros.dataFim ? limitesDiaBrasilia(filtros.dataFim).fimISO : null;
    if (osInicioISO && osFimISO) {
      queryOrdens = queryOrdens.or(
        `and(data_saida.not.is.null,data_saida.gte.${osInicioISO},data_saida.lte.${osFimISO}),and(data_saida.is.null,created_at.gte.${osInicioISO},created_at.lte.${osFimISO})`
      );
    } else if (osInicioISO) {
      queryOrdens = queryOrdens.or(
        `and(data_saida.not.is.null,data_saida.gte.${osInicioISO}),and(data_saida.is.null,created_at.gte.${osInicioISO})`
      );
    } else if (osFimISO) {
      queryOrdens = queryOrdens.or(
        `and(data_saida.not.is.null,data_saida.lte.${osFimISO}),and(data_saida.is.null,created_at.lte.${osFimISO})`
      );
    }
    if (empresaFiltroRef.current) { queryOrdens = isFilialRef.current ? queryOrdens.eq("empresa_id", empresaFiltroRef.current) : queryOrdens.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }

    // Buscar todos os serviços (somente do usuário)
    const queryServicos = supabase
      .from("servicos")
      .select("id, nome, preco, custo")
      .eq("user_id", userId)
      .order("id");

    // Buscar serviços avulsos (apenas entregues ou finalizados)
    let queryAvulsos = supabase
      .from("servicos_avulsos")
      .select("id, nome, preco, custo, created_at")
      .eq("user_id", userId)
      .in("status", ["finalizado", "entregue", "garantia"])
      .order("created_at", { ascending: false })
      .order("id");
    // Mesmo filtro de loja do faturamento do Dashboard.
    if (empresaFiltroRef.current) { queryAvulsos = isFilialRef.current ? queryAvulsos.eq("empresa_id", empresaFiltroRef.current) : queryAvulsos.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }

    // Vendas avulsas: a tabela não tem loja (empresa_id), entram todas as do dono.
    let queryVendasAvulsas = supabase
      .from("vendas_avulsas")
      .select("id, descricao, valor, created_at")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id");
    if (osInicioISO) {
      queryAvulsos = queryAvulsos.gte("created_at", osInicioISO);
      queryVendasAvulsas = queryVendasAvulsas.gte("created_at", osInicioISO);
    }
    if (osFimISO) {
      queryAvulsos = queryAvulsos.lte("created_at", osFimISO);
      queryVendasAvulsas = queryVendasAvulsas.lte("created_at", osFimISO);
    }

    const [vendas, linhasOrdens, servicos, servicosAvulsos, vendasAvulsas] = await Promise.all([
      buscarTodasAsLinhas(queryVendas),
      buscarTodasAsLinhas(queryOrdens),
      buscarTodasAsLinhas(queryServicos),
      buscarTodasAsLinhas(queryAvulsos),
      buscarTodasAsLinhas(queryVendasAvulsas),
    ]);
    // `avarias` é JSON no banco: o formato é o que a tela da OS grava.
    const ordens = linhasOrdens as unknown as OrdemLucroLinha[];
    const numerosOS = Array.from(new Set(ordens.map((o) => o.numero_os).filter((n): n is string => !!n)));
    const statusContaPorOS = await buscarStatusContasOS(userId, numerosOS);
    return { vendas, ordens, statusContaPorOS, servicos, servicosAvulsos, vendasAvulsas };
  };

  const calcularLucroPorItem = async (
    filtros: FiltrosRelatorio
  ): Promise<LucroPorItem[]> => {
    try {
      setLoading(true);
      const userId = await resolverUserId();
      if (!userId) return [];
      return agruparLucroPorItem(montarLancamentos(await carregarDadosLucro(userId, filtros), filtros).lancamentos);
    } catch (error: any) {
      console.error("Erro ao calcular lucro:", error);
      if (!error?.message?.includes("Auth") && !error?.message?.includes("JWT") && !error?.message?.includes("refresh_token") && !error?.message?.includes("Usuário não autenticado")) {
        toast({
          title: "Erro ao calcular lucro",
          description: error.message,
          variant: "destructive",
        });
      }
      return [];
    } finally {
      setLoading(false);
    }
  };

  /** Despesas pagas no período, pela data do pagamento (sem ela, a data da conta). */
  const buscarDespesasPagas = async (userId: string, filtros: FiltrosRelatorio, semCategoria: boolean) => {
    let query = supabase
      .from("contas")
      .select("*")
      .eq("user_id", userId)
      .eq("tipo", "pagar")
      .eq("status", "pago")
      .is("os_numero", null)
      .order("id");
    // No banco, "diferente de Taxa de Cartão" já descarta a categoria nula.
    query = semCategoria ? query.is("categoria", null) : query.neq("categoria", "Taxa de Cartão");

    if (empresaFiltroRef.current) { query = isFilialRef.current ? query.eq("empresa_id", empresaFiltroRef.current) : query.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }

    if (filtros.dataInicio && filtros.dataFim) {
      query = query.or(
        `and(data_pagamento.gte.${filtros.dataInicio},data_pagamento.lte.${filtros.dataFim}),and(data_pagamento.is.null,data.gte.${filtros.dataInicio},data.lte.${filtros.dataFim})`
      );
    } else if (filtros.dataInicio) {
      query = query.or(`data_pagamento.gte.${filtros.dataInicio},and(data_pagamento.is.null,data.gte.${filtros.dataInicio})`);
    } else if (filtros.dataFim) {
      query = query.or(`data_pagamento.lte.${filtros.dataFim},and(data_pagamento.is.null,data.lte.${filtros.dataFim})`);
    }

    // Excluir peças de OS (já entram no custo total de produtos/peças) e
    // compras de mercadoria para estoque (custo entra no lucro na venda)
    return (await buscarTodasAsLinhas(query)).filter(ehDespesaOperacional);
  };

  const carregarCustosOperacionais = async (userId: string, filtros: FiltrosRelatorio) => {
    const contasOperacionais = await buscarDespesasPagas(userId, filtros, false);

    // Store raw accounts for detail view
    const contasDetalhes: ContaPagaDetalhe[] = contasOperacionais.map((c) => ({
      id: c.id,
      nome: c.nome,
      categoria: c.categoria,
      valor: Number(c.valor || 0),
      data: c.data,
    }));

    // Agrupar por mês
    const custosMap = new Map<string, CustoOperacional>();

    contasOperacionais.forEach((conta) => {
      const mes = mesBrasilia(conta.data) ?? "";

      if (!custosMap.has(mes)) {
        custosMap.set(mes, {
          mes,
          contas: 0,
          total: 0,
        });
      }

      const custo = custosMap.get(mes)!;
      custo.contas += 1;
      custo.total += Number(conta.valor || 0);
    });

    return {
      agrupados: Array.from(custosMap.values()).sort((a, b) => a.mes.localeCompare(b.mes)),
      detalhes: contasDetalhes,
    };
  };

  const calcularCustosOperacionais = async (
    filtros: FiltrosRelatorio
  ): Promise<{ agrupados: CustoOperacional[]; detalhes: ContaPagaDetalhe[] }> => {
    try {
      const userId = await resolverUserId();
      return userId ? await carregarCustosOperacionais(userId, filtros) : { agrupados: [], detalhes: [] };
    } catch (error: any) {
      console.error("Erro ao calcular custos:", error);
      if (!error?.message?.includes("Auth") && !error?.message?.includes("JWT") && !error?.message?.includes("refresh_token") && !error?.message?.includes("Usuário não autenticado")) {
        toast({
          title: "Erro ao calcular custos",
          description: error.message,
          variant: "destructive",
        });
      }
      return { agrupados: [], detalhes: [] };
    }
  };

  const carregarTaxasCartao = async (userId: string, filtros: FiltrosRelatorio) => {
    let query = supabase
      .from("contas")
      .select("id, valor, nome, descricao, data")
      .eq("user_id", userId)
      .eq("tipo", "pagar")
      .eq("status", "pago")
      .eq("categoria", "Taxa de Cartão")
      .order("id");

    if (empresaFiltroRef.current) { query = isFilialRef.current ? query.eq("empresa_id", empresaFiltroRef.current) : query.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }

    if (filtros.dataInicio) {
      query = query.gte("data", filtros.dataInicio);
    }
    if (filtros.dataFim) {
      query = query.lte("data", filtros.dataFim);
    }

    const data = await buscarTodasAsLinhas(query);

    const detalhes: TaxaCartaoDetalhe[] = data.map((c) => {
      // Extrair bandeira da descrição (formato: "Taxa X% da bandeira NOME sobre ...")
      let bandeira = "Não identificada";
      const match = c.descricao?.match(/bandeira\s+(.+?)\s+sobre/i);
      if (match) bandeira = match[1];
      
      return {
        id: c.id,
        nome: c.nome,
        bandeira,
        valor: Number(c.valor || 0),
        data: c.data,
        descricao: c.descricao || "",
      };
    });

    const total = detalhes.reduce((acc, t) => acc + t.valor, 0);
    return { total, detalhes };
  };

  const calcularTaxasCartao = async (
    filtros: FiltrosRelatorio
  ): Promise<{ total: number; detalhes: TaxaCartaoDetalhe[] }> => {
    try {
      const userId = await resolverUserId();
      return userId ? await carregarTaxasCartao(userId, filtros) : { total: 0, detalhes: [] };
    } catch (error: any) {
      console.error("Erro ao calcular taxas de cartão:", error);
      return { total: 0, detalhes: [] };
    }
  };


  const carregarReceitasManuais = async (userId: string, filtros: FiltrosRelatorio) => {
    let query = supabase
      .from("contas")
      .select("valor, data, descricao, os_numero")
      .eq("user_id", userId)
      .eq("tipo", "receber")
      .eq("status", "recebido")
      .order("id");

    if (empresaFiltroRef.current) { query = isFilialRef.current ? query.eq("empresa_id", empresaFiltroRef.current) : query.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }

    if (filtros.dataInicio) {
      query = query.gte("data", filtros.dataInicio);
    }
    if (filtros.dataFim) {
      query = query.lte("data", filtros.dataFim);
    }

    return (await buscarTodasAsLinhas(query)).filter(isContaReceitaManual);
  };

  // Pela data da conta (o resumo usa a data do pagamento). Sem Taxa de Cartão (à parte) e
  // sem contas de OS, peças de OS e compras de estoque (já estão no custo direto).
  const carregarDespesasDaEvolucao = async (userId: string, filtros: FiltrosRelatorio) => {
    let queryContasPagar = supabase
      .from("contas")
      .select("nome, descricao, categoria, os_numero, compra_estoque, valor, data")
      .eq("user_id", userId)
      .eq("tipo", "pagar")
      .eq("status", "pago")
      .neq("categoria", "Taxa de Cartão")
      .is("os_numero", null)
      .order("id");

    if (filtros.dataInicio) {
      queryContasPagar = queryContasPagar.gte("data", filtros.dataInicio);
    }
    if (filtros.dataFim) {
      queryContasPagar = queryContasPagar.lte("data", filtros.dataFim);
    }
    if (empresaFiltroRef.current) { queryContasPagar = isFilialRef.current ? queryContasPagar.eq("empresa_id", empresaFiltroRef.current) : queryContasPagar.or(`empresa_id.eq.${empresaFiltroRef.current},empresa_id.is.null`); }
    return (await buscarTodasAsLinhas(queryContasPagar)).filter(ehDespesaOperacional);
  };

  const calcularEvolucaoMensal = async (
    filtros: FiltrosRelatorio
  ): Promise<EvolucaoMensal[]> => {
    try {
      const userId = await resolverUserId();
      if (!userId) return [];
      const periodo = { dataInicio: filtros.dataInicio, dataFim: filtros.dataFim };
      const [dados, operacionais, taxas, receitasManuais] = await Promise.all([
        carregarDadosLucro(userId, periodo),
        carregarDespesasDaEvolucao(userId, periodo),
        carregarTaxasCartao(userId, periodo),
        carregarReceitasManuais(userId, periodo),
      ]);
      return montarEvolucaoMensal(dados, { operacionais, taxasCartao: taxas.detalhes, receitasManuais }, periodo);
    } catch (error: any) {
      console.error("Erro ao calcular evolução:", error);
      if (!error?.message?.includes("Auth") && !error?.message?.includes("JWT") && !error?.message?.includes("refresh_token") && !error?.message?.includes("Usuário não autenticado")) {
        toast({
          title: "Erro ao calcular evolução",
          description: error.message,
          variant: "destructive",
        });
      }
      return [];
    }
  };

  const calcularReceitaManual = async (
    filtros: FiltrosRelatorio
  ): Promise<number> => {
    try {
      const userId = await resolverUserId();
      return userId ? somarValores(await carregarReceitasManuais(userId, filtros)) : 0;
    } catch {
      return 0;
    }
  };

  const montarResumo = (
    lucros: LucroPorItem[],
    custos: { agrupados: CustoOperacional[]; detalhes: ContaPagaDetalhe[] },
    receitaManual: number,
    taxasCartao: { total: number; detalhes: TaxaCartaoDetalhe[] }
  ): ResumoFinanceiro => {
    const receitaVendasOS = lucros.reduce((acc, item) => acc + item.receitaTotal, 0);
    const receitaTotal = receitaVendasOS + receitaManual;
    
    const custoProdutosServicos = lucros.reduce((acc, item) => acc + item.custoTotal, 0);
    const custoTotal = custoProdutosServicos + taxasCartao.total;
    const custoOperacional = custos.agrupados.reduce((acc, custo) => acc + custo.total, 0);

    // Lucro bruto = receita total (vendas/OS + receitas manuais) - custo total (produtos/serviços + taxas cartão)
    const lucroTotal = receitaTotal - custoTotal;

    // Lucro líquido = lucro bruto - custos operacionais
    const lucroLiquido = lucroTotal - custoOperacional;

    const margemLucroMedia =
      receitaTotal > 0 ? (lucroTotal / receitaTotal) * 100 : 0;

    return {
      receitaTotal,
      custoTotal,
      lucroTotal,
      margemLucroMedia,
      custoOperacional,
      lucroLiquido,
      taxasCartao: taxasCartao.total,
      taxasCartaoDetalhes: taxasCartao.detalhes,
      contasPagasDetalhes: custos.detalhes,
    };
  };

  const calcularResumo = async (
    filtros: FiltrosRelatorio
  ): Promise<ResumoFinanceiro> => {
    try {
      const [lucros, custos, receitaManual, taxasCartao] = await Promise.all([
        calcularLucroPorItem(filtros),
        calcularCustosOperacionais(filtros),
        calcularReceitaManual(filtros),
        calcularTaxasCartao(filtros),
      ]);

      return montarResumo(lucros, custos, receitaManual, taxasCartao);
    } catch (error: any) {
      console.error("Erro ao calcular resumo:", error);
      return {
        receitaTotal: 0,
        custoTotal: 0,
        lucroTotal: 0,
        margemLucroMedia: 0,
        custoOperacional: 0,
        lucroLiquido: 0,
        taxasCartao: 0,
      };
    }
  };

  /**
   * Resumo, evolução e detalhe do DRE (PDF de Relatórios) a partir de UMA leitura:
   * os três somam as mesmas linhas. Lança o erro em vez de devolver zeros, para
   * nunca sair um PDF zerado ou pela metade.
   */
  const carregarDRE = async (filtros: FiltrosRelatorio): Promise<DREDoPeriodo> => {
    const userId = await resolverUserId();
    if (!userId) throw new Error("Identidade da loja ainda não carregada");
    const [dados, custos, semCategoria, operacionais, taxasCartao, receitasManuais] = await Promise.all([
      carregarDadosLucro(userId, filtros),
      carregarCustosOperacionais(userId, filtros),
      buscarDespesasPagas(userId, filtros, true),
      carregarDespesasDaEvolucao(userId, filtros),
      carregarTaxasCartao(userId, filtros),
      carregarReceitasManuais(userId, filtros),
    ]);
    const lancado = montarLancamentos(dados, filtros);
    const receitaManual = somarValores(receitasManuais);
    return {
      resumo: montarResumo(agruparLucroPorItem(lancado.lancamentos), custos, receitaManual, taxasCartao),
      evolucao: montarEvolucaoMensal(dados, { operacionais, taxasCartao: taxasCartao.detalhes, receitasManuais }, filtros),
      detalhe: montarDREDetalhe(lancado, { receitaManual, despesas: custos.detalhes, taxas: taxasCartao.detalhes }),
      // Venda avulsa não guarda a loja: com multiempresa, entram as de todas.
      avulsasDeTodasAsLojas: !!empresaFiltroRef.current && dados.vendasAvulsas.length > 0,
      contasSemCategoria: { quantidade: semCategoria.length, valor: somarValores(semCategoria) },
    };
  };

  return {
    loading,
    identidadeCarregando,
    calcularLucroPorItem,
    calcularCustosOperacionais,
    calcularEvolucaoMensal,
    calcularResumo,
    carregarDRE,
  };
};
