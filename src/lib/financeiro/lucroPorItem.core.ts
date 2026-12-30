import type { LucroPorItem } from "../../types/relatorio.ts";
import {
  deveContarSecundarioNoLucro,
  diaBrasiliaDaData,
  distribuirCustoParcelasGrupo,
  getValorFaturavelOS,
  getVendaDataCompetencia,
  getVendaReceitaLiquida,
  isCustoNaoConfirmado,
  isPagamentoDuploSecundario,
  isVendaLinhaParcial,
  isVendaPorCompetenciaRecebimento,
  resolverCustoVendaParaLucro,
  shouldIncludeVendaInFinancialTotals,
  type OrdemFaturavelLike,
  type VendaFinanceiraLike,
} from "../vendasFinanceiras.ts";

/**
 * Receita e custo de cada venda, OS e avulso do período. É a ÚNICA conta: o
 * resumo (Financeiro, Dashboard, cartões do DRE) e o detalhe do DRE por produto
 * somam os mesmos lançamentos, então os totais batem por construção.
 */

type Numero = number | string | null | undefined;
const num = (v: Numero) => Number(v || 0);

export type OrigemLucro =
  | "pdvProdutos"
  | "pdvAparelhos"
  | "vendasAvulsas"
  | "pecasOS"
  | "servicosOS"
  | "servicosAvulsos"
  | "custosAdicionaisOS";

export interface VendaLucroLinha extends VendaFinanceiraLike {
  id: string;
  tipo?: string | null;
  dispositivo_id?: string | null;
  produto_id?: string | null;
  peca_id?: string | null;
  dispositivos?: { marca?: string | null; modelo?: string | null; custo?: Numero } | null;
  produtos?: { nome?: string | null; custo?: Numero } | null;
  pecas?: { nome?: string | null; custo?: Numero } | null;
}

interface ItemOS {
  id?: string;
  nome?: string | null;
  tipo?: string | null;
  quantidade?: number | null;
  custo_unitario?: Numero;
  preco_total?: Numero;
  avulso?: boolean;
}

export interface OrdemLucroLinha extends Omit<OrdemFaturavelLike, "avarias"> {
  id: string;
  data_saida?: string | null;
  created_at?: string | null;
  servico_id?: string | null;
  servico?: { nome?: string | null; custo?: Numero } | null;
  avarias?: (NonNullable<OrdemFaturavelLike["avarias"]> & {
    servicos_realizados?: { nome?: string | null; custo?: Numero }[] | null;
    custos_adicionais?: { id?: string; tipo?: string; descricao?: string | null; valor: number; repassar_cliente?: boolean }[] | null;
    produtos_utilizados?: ItemOS[] | null;
  }) | null;
}

export interface DadosLucro {
  vendas: VendaLucroLinha[];
  ordens: OrdemLucroLinha[];
  /** Situação da conta a receber de cada OS, pelo número. */
  statusContaPorOS: ReadonlyMap<string, string>;
  servicos: { id: string; nome?: string | null; custo?: Numero }[];
  servicosAvulsos: { id: string; nome: string; preco?: Numero; custo?: Numero; created_at?: string | null }[];
  vendasAvulsas: { id: string; descricao: string; valor?: Numero; created_at?: string | null }[];
}

export interface PeriodoLucro {
  /** "AAAA-MM-DD", dia de Brasília; vazio = sem limite. */
  dataInicio?: string;
  dataFim?: string;
}

/** Uma linha de venda, de OS ou de avulso já com a receita e o custo do período. */
export interface LancamentoLucro {
  itemId: string;
  nome: string;
  tipo: LucroPorItem["tipo"];
  quantidade: number;
  receita: number;
  custo: number;
  parcelamento?: NonNullable<LucroPorItem["parcelamentoDetalhes"]>[number];
  origem: OrigemLucro;
  /** Só produto, peça e aparelho: junta o mesmo item vendido em lugares diferentes. */
  produto?: {
    chave: string;
    nome: string;
    /** Unidades que saíram; 0 na 2ª parcela em diante e na 2ª forma recebida depois. */
    unidades: number;
  };
  semCusto: boolean;
  /** A venda não guardou o custo: usado o do cadastro de hoje. */
  custoAtual: boolean;
  /** Só uma parte do valor da venda ou da OS entrou neste período. */
  parcial: boolean;
}

export interface LancamentosDoPeriodo {
  lancamentos: LancamentoLucro[];
  /** Peças vendidas direto no PDV: nenhuma tela do app soma essas linhas no resultado. */
  pecasPdv: LancamentoLucro[];
  /** Parcelas recebidas sem custo confirmado, fora do lucro e do faturamento. */
  custoNaoConfirmado: { quantidade: number; receita: number };
}

/** Mês "AAAA-MM" de Brasília. Data pura ("AAAA-MM-DD") é o próprio dia, sem fuso. */
export const mesBrasilia = (valor?: string | null): string | null => diaBrasiliaDaData(valor)?.slice(0, 7) ?? null;

/** Mesma regra de isVendaInOptionalFinancialPeriod, com o dia de Brasília e não o do navegador. */
export function vendaNoPeriodo(venda: VendaFinanceiraLike, { dataInicio, dataFim }: PeriodoLucro): boolean {
  if (!shouldIncludeVendaInFinancialTotals(venda)) return false;
  if (!dataInicio && !dataFim) return true;
  const dia = diaBrasiliaDaData(getVendaDataCompetencia(venda));
  return !!dia && (!dataInicio || dia >= dataInicio) && (!dataFim || dia <= dataFim);
}

const daOS = (v: VendaFinanceiraLike) => typeof v.observacoes === "string" && v.observacoes.includes("utilizado na OS");
/** O PDV grava o nome do item em `observacoes` ("Nome [forma:X]"): serve quando o cadastro sumiu. */
const nomeGravado = (v: VendaLucroLinha) =>
  isPagamentoDuploSecundario(v) ? "" : (v.observacoes ?? "").replace(/\s*\[forma:.*\]\s*$/, "").trim();
const semRepetirEspaco = (t: string) => t.replace(/\s+/g, " ").trim();
const chaveDoNome = (prefixo: string, nome: string) => `${prefixo}:${semRepetirEspaco(nome).toLowerCase()}`;

function lancarVenda(venda: VendaLucroLinha): LancamentoLucro | "naoConfirmado" | null {
  let itemId: string, nome: string, chave: string, nomeProduto: string, custoCadastro: number;
  if (venda.tipo === "dispositivo") {
    itemId = venda.dispositivo_id || `dispositivo_venda_${venda.id}`;
    const doCadastro = [venda.dispositivos?.marca, venda.dispositivos?.modelo].filter(Boolean).join(" ");
    nome = doCadastro || `Dispositivo vendido ${String(itemId).slice(0, 8)}`;
    nomeProduto = semRepetirEspaco(doCadastro || nomeGravado(venda) || nome);
    chave = chaveDoNome("aparelho", nomeProduto);
    custoCadastro = num(venda.dispositivos?.custo);
  } else if (venda.tipo === "produto") {
    itemId = (venda.peca_id ?? venda.produto_id) || `produto_venda_${venda.id}`;
    const cadastro = venda.peca_id ? venda.pecas : venda.produtos;
    nome = cadastro?.nome || `Produto vendido ${String(itemId).slice(0, 8)}`;
    nomeProduto = semRepetirEspaco(cadastro?.nome || nomeGravado(venda) || nome);
    chave = `item:${itemId}`;
    custoCadastro = num(cadastro?.custo);
  } else if (venda.tipo === "servico") {
    itemId = `servico_venda_${venda.id}`;
    nome = nomeProduto = "Serviço";
    chave = "";
    custoCadastro = 0;
  } else {
    return null;
  }

  // Sem custo salvo numa linha PARCIAL (parcela), o custo cheio do cadastro contra uma
  // fatia da receita seria prejuízo fantasma: fica fora do lucro até ser confirmado.
  const { custo, naoConfirmado } = resolverCustoVendaParaLucro(venda, custoCadastro);
  if (naoConfirmado) return "naoConfirmado";

  const receita = getVendaReceitaLiquida(venda);
  const parcelada = isVendaPorCompetenciaRecebimento(venda) && num(venda.total_parcelas) > 1;
  const quantidade = !parcelada || Number(venda.parcela_numero || 1) === 1 ? Number(venda.quantidade || 1) : 0;
  const temCustoSalvo = num(venda.custo_unitario) > 0;
  const ehServico = venda.tipo === "servico";
  return {
    itemId,
    nome,
    tipo: venda.tipo as LucroPorItem["tipo"],
    quantidade,
    receita,
    custo,
    parcelamento: parcelada
      ? {
          formaPagamento: venda.forma_pagamento as "a_receber" | "a_prazo",
          parcelaNumero: venda.parcela_numero ?? null,
          totalParcelas: venda.total_parcelas ?? null,
          valorParcela: receita,
        }
      : undefined,
    origem: ehServico ? "servicosAvulsos" : venda.tipo === "dispositivo" ? "pdvAparelhos" : "pdvProdutos",
    produto: ehServico
      ? undefined
      : { chave, nome: nomeProduto, unidades: isPagamentoDuploSecundario(venda) ? 0 : quantidade },
    semCusto: !ehServico && !temCustoSalvo && custoCadastro <= 0,
    custoAtual: !temCustoSalvo && custoCadastro > 0,
    parcial: isVendaLinhaParcial(venda),
  };
}

function lancarOrdem(ordem: OrdemLucroLinha, dados: DadosLucro): LancamentoLucro[] {
  const avarias = ordem.avarias ?? {};
  const base = { tipo: "servico" as const, semCusto: false, custoAtual: false, parcial: false };

  // 1 conserto por OS. A receita é o total da OS, exceto com saldo pendente/cancelado (só a entrada).
  const faturado = getValorFaturavelOS(ordem as OrdemFaturavelLike, dados.statusContaPorOS.get(ordem.numero_os ?? ""));
  const totalOS = num(ordem.total);
  const fatorFaturado = totalOS > 0 ? Math.min(1, faturado / totalOS) : 0;
  const parcial = totalOS > 0 && fatorFaturado < 1;

  let custo = 0;
  let nome = `OS ${ordem.numero_os}`;
  let custoAtual = false;
  const servicos = avarias.servicos_realizados || [];
  if (servicos.length > 0) {
    custo = servicos.reduce((soma, s) => soma + num(s.custo), 0);
    const nomes = servicos.map((s) => String(s.nome || "").trim()).filter(Boolean);
    if (nomes.length === 1) nome = `${nomes[0]} (${ordem.numero_os})`;
    else if (nomes.length > 1) nome = `${nomes[0]} +${nomes.length - 1} serviço(s) (${ordem.numero_os})`;
  } else {
    // OS antiga: o serviço vinculado, com o custo do cadastro de hoje.
    const doCadastro = num(ordem.servico?.custo) > 0 ? ordem.servico : dados.servicos.find((s) => s.id === ordem.servico_id);
    if (doCadastro) {
      custo = num(doCadastro.custo);
      nome = `${doCadastro.nome} (${ordem.numero_os})`;
      custoAtual = custo > 0;
    }
  }
  const conserto: LancamentoLucro = {
    ...base, itemId: `servico_ordem_${ordem.id}`, nome, quantidade: 1, receita: faturado, custo, origem: "servicosOS", custoAtual, parcial,
  };
  const saida = [conserto];

  const vistos = new Set<string>();
  for (const c of avarias.custos_adicionais || []) {
    if (!(c.valor > 0)) continue;
    const itemId = `custo_adicional_${ordem.id}_${c.id}`;
    const rotulo = c.tipo === "frete" ? "Frete" : c.tipo === "brinde" ? "Brinde" : "Custo";
    saida.push({
      ...base,
      itemId,
      nome: c.descricao ? `${rotulo}: ${c.descricao} (${ordem.numero_os})` : `${rotulo} (${ordem.numero_os})`,
      quantidade: vistos.has(itemId) ? 0 : 1,
      // Cliente paga: receita e custo. Loja assume: só custo.
      receita: c.repassar_cliente ? Number(c.valor) : 0,
      custo: Number(c.valor),
      origem: "custosAdicionaisOS",
    });
    vistos.add(itemId);
  }

  // O preço da peça JÁ está no total da OS: a receita é MOVIDA da linha do conserto para a
  // da peça, na proporção do que a OS faturou.
  for (const p of avarias.produtos_utilizados || []) {
    const receita = num(p.preco_total) * fatorFaturado;
    const quantidade = p.quantidade || 1;
    const nomeProduto = semRepetirEspaco(p.nome || "") || "Item";
    const avulso = !p.id || p.avulso === true || p.id.startsWith("avulso-");
    saida.push({
      itemId: `produto_os_${ordem.id}_${p.id}`,
      nome: `${p.nome} (${ordem.numero_os})`,
      tipo: "produto",
      quantidade,
      receita,
      custo: num(p.custo_unitario) * quantidade,
      origem: "pecasOS",
      produto: { chave: avulso ? chaveDoNome("avulso", nomeProduto) : `item:${p.id}`, nome: nomeProduto, unidades: quantidade },
      semCusto: num(p.custo_unitario) <= 0,
      custoAtual: false,
      parcial,
    });
    conserto.receita -= receita;
  }
  return saida;
}

export function montarLancamentos(dados: DadosLucro, periodo: PeriodoLucro): LancamentosDoPeriodo {
  const saida: LancamentosDoPeriodo = { lancamentos: [], pecasPdv: [], custoNaoConfirmado: { quantidade: 0, receita: 0 } };
  const ficaDeFora = (venda: VendaLucroLinha) => {
    saida.custoNaoConfirmado.quantidade += 1;
    saida.custoNaoConfirmado.receita += getVendaReceitaLiquida(venda);
  };

  for (const venda of distribuirCustoParcelasGrupo(dados.vendas) as VendaLucroLinha[]) {
    if (!vendaNoPeriodo(venda, periodo)) continue;
    // Item usado numa OS: o valor já está no total da OS.
    if (daOS(venda)) continue;
    // 2ª forma do pagamento duplo: só entra a parte a receber já recebida e com custo gravado.
    if (isPagamentoDuploSecundario(venda) && !deveContarSecundarioNoLucro(venda)) {
      if (isCustoNaoConfirmado(venda)) ficaDeFora(venda);
      continue;
    }
    const lancamento = lancarVenda(venda);
    if (lancamento === null) continue;
    if (lancamento === "naoConfirmado") {
      console.warn("[lucro] custo não confirmado — linha fora do lucro até confirmar o custo:", {
        vendaId: venda.id,
        grupoVenda: venda.grupo_venda,
        total: venda.total,
      });
      ficaDeFora(venda);
    } else if (venda.peca_id) {
      saida.pecasPdv.push(lancamento);
    } else {
      saida.lancamentos.push(lancamento);
    }
  }

  for (const ordem of dados.ordens) saida.lancamentos.push(...lancarOrdem(ordem, dados));

  for (const sa of dados.servicosAvulsos) {
    saida.lancamentos.push({
      itemId: `servico_avulso_${sa.id}`, nome: `${sa.nome} (Avulso)`, tipo: "servico", quantidade: 1,
      receita: num(sa.preco), custo: num(sa.custo), origem: "servicosAvulsos", semCusto: false, custoAtual: false, parcial: false,
    });
  }

  // Venda avulsa não tem campo de custo no banco.
  for (const va of dados.vendasAvulsas) {
    const nome = semRepetirEspaco(va.descricao || "") || "Venda avulsa";
    saida.lancamentos.push({
      itemId: `venda_avulsa_${va.id}`, nome: `${va.descricao} (Venda Avulsa)`, tipo: "produto", quantidade: 1,
      receita: num(va.valor), custo: 0, origem: "vendasAvulsas",
      produto: { chave: chaveDoNome("venda-avulsa", nome), nome, unidades: 1 }, semCusto: true, custoAtual: false, parcial: false,
    });
  }
  return saida;
}

/** Uma linha por item, do maior lucro para o menor (Financeiro, Dashboard e o resumo do DRE). */
export function agruparLucroPorItem(lancamentos: readonly LancamentoLucro[]): LucroPorItem[] {
  const itens = new Map<string, LucroPorItem>();
  for (const l of lancamentos) {
    let item = itens.get(l.itemId);
    if (!item) {
      item = { id: l.itemId, nome: l.nome, tipo: l.tipo, quantidadeVendida: 0, custoTotal: 0, receitaTotal: 0, lucroTotal: 0, margemLucro: 0 };
      itens.set(l.itemId, item);
    }
    item.quantidadeVendida += l.quantidade;
    item.custoTotal += l.custo;
    item.receitaTotal += l.receita;
    const p = l.parcelamento;
    if (p && !item.parcelamentoDetalhes?.some((d) =>
      d.formaPagamento === p.formaPagamento && d.parcelaNumero === p.parcelaNumero &&
      d.totalParcelas === p.totalParcelas && d.valorParcela === p.valorParcela)) {
      item.parcelamentoDetalhes = [...(item.parcelamentoDetalhes || []), p];
    }
  }
  return [...itens.values()]
    .map((item) => ({
      ...item,
      lucroTotal: item.receitaTotal - item.custoTotal,
      margemLucro: item.receitaTotal > 0 ? ((item.receitaTotal - item.custoTotal) / item.receitaTotal) * 100 : 0,
    }))
    .sort((a, b) => b.lucroTotal - a.lucroTotal);
}
