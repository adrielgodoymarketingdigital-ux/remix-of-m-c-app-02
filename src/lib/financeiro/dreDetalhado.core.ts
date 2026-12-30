import type { LancamentoLucro, LancamentosDoPeriodo, OrigemLucro } from "./lucroPorItem.core.ts";

/** Detalhe do DRE: por produto, por origem e por categoria, a partir dos lançamentos que formam o resumo. */

export type OrigemDRE = OrigemLucro | "outrasReceitas";

export interface LinhaOrigem {
  origem: OrigemDRE;
  receita: number;
  custo: number;
  lucro: number;
}

export interface LinhaProduto {
  chave: string;
  nome: string;
  unidades: number;
  receita: number;
  /** Custo total ÷ unidades; null sem custo informado ou sem unidade no período. */
  custoUnitario: number | null;
  custo: number;
  /** null = custo não informado: nunca vira lucro de 100%. */
  lucro: number | null;
  margem: number | null;
  custoAtual: boolean;
  parcial: boolean;
}

export interface TotalProdutos {
  /** Itens diferentes (o mesmo item com e sem custo conta uma vez). */
  itens: number;
  unidades: number;
  receita: number;
  custo: number;
  lucro: number;
  margem: number | null;
}

export interface TabelaProdutos {
  linhas: LinhaProduto[];
  total: TotalProdutos;
  comCusto: TotalProdutos;
  semCusto: TotalProdutos;
}

export interface LinhaValor {
  /** null = sem categoria. */
  nome: string | null;
  quantidade: number;
  valor: number;
}

export interface DREDetalhe {
  origens: LinhaOrigem[];
  totalOrigens: { receita: number; custo: number; lucro: number };
  produtos: TabelaProdutos;
  /** Fora dos totais, como em todo o app (ver LancamentosDoPeriodo.pecasPdv). */
  pecasPdv: TabelaProdutos;
  custoNaoConfirmado: { quantidade: number; receita: number };
  /** Serviços de OS antigas sem custo gravado, calculados com o custo atual do serviço. */
  servicosComCustoAtual: number;
  /** Custos repassados ao cliente: o valor já está no total da OS e o resumo soma de novo na receita. */
  custosRepassados: number;
  despesas: LinhaValor[];
  taxas: LinhaValor[];
}

const ORDEM_ORIGENS: OrigemDRE[] = [
  "pdvProdutos", "pdvAparelhos", "vendasAvulsas", "pecasOS", "servicosOS", "custosAdicionaisOS", "servicosAvulsos", "outrasReceitas",
];

const margemDe = (lucro: number, receita: number) => (receita > 0 ? (lucro / receita) * 100 : null);

function totalizar(linhas: readonly LinhaProduto[]): TotalProdutos {
  const soma = (campo: "unidades" | "receita" | "custo") => linhas.reduce((s, l) => s + l[campo], 0);
  const receita = soma("receita"), custo = soma("custo"), lucro = receita - custo;
  return { itens: new Set(linhas.map((l) => l.chave)).size, unidades: soma("unidades"), receita, custo, lucro, margem: margemDe(lucro, receita) };
}

/**
 * Uma linha por produto, somando PDV, venda avulsa e OS. O que saiu sem custo
 * informado fica numa linha própria do produto, para não misturar lucro real com
 * receita sem custo. Maior lucro primeiro; sem custo no fim, pela receita.
 */
export function agruparProdutos(lancamentos: readonly LancamentoLucro[]): TabelaProdutos {
  const porProduto = new Map<string, LinhaProduto & { semCusto: boolean }>();
  for (const l of lancamentos) {
    if (!l.produto) continue;
    const chave = `${l.produto.chave}|${l.semCusto}`;
    let linha = porProduto.get(chave);
    if (!linha) {
      linha = {
        chave: l.produto.chave, nome: l.produto.nome, unidades: 0, receita: 0, custo: 0, custoUnitario: null, lucro: null, margem: null,
        custoAtual: false, parcial: false, semCusto: l.semCusto,
      };
      porProduto.set(chave, linha);
    }
    linha.unidades += l.produto.unidades;
    linha.receita += l.receita;
    linha.custo += l.custo;
    linha.custoAtual ||= l.custoAtual;
    linha.parcial ||= l.parcial;
  }

  const linhas = [...porProduto.values()].map(({ semCusto, ...l }): LinhaProduto => {
    if (semCusto) return l;
    const lucro = l.receita - l.custo;
    return { ...l, lucro, margem: margemDe(lucro, l.receita), custoUnitario: l.unidades > 0 ? l.custo / l.unidades : null };
  });
  linhas.sort((a, b) =>
    (a.lucro === null ? 1 : 0) - (b.lucro === null ? 1 : 0) ||
    (b.lucro ?? b.receita) - (a.lucro ?? a.receita) ||
    a.nome.localeCompare(b.nome, "pt-BR"));
  return {
    linhas,
    total: totalizar(linhas),
    comCusto: totalizar(linhas.filter((l) => l.lucro !== null)),
    semCusto: totalizar(linhas.filter((l) => l.lucro === null)),
  };
}

export function agruparPorNome(itens: readonly { nome?: string | null; valor: number }[]): LinhaValor[] {
  const grupos = new Map<string, LinhaValor>();
  for (const { nome, valor } of itens) {
    const limpo = (nome ?? "").trim();
    const grupo = grupos.get(limpo) ?? { nome: limpo || null, quantidade: 0, valor: 0 };
    grupo.quantidade += 1;
    grupo.valor += valor;
    grupos.set(limpo, grupo);
  }
  return [...grupos.values()].sort((a, b) => b.valor - a.valor);
}

export function montarDREDetalhe(
  periodo: LancamentosDoPeriodo,
  extras: {
    receitaManual: number;
    despesas: readonly { categoria: string | null; valor: number }[];
    taxas: readonly { bandeira: string; valor: number }[];
  },
): DREDetalhe {
  const porOrigem = new Map<OrigemDRE, { receita: number; custo: number }>();
  const somar = (origem: OrigemDRE, receita: number, custo: number) => {
    const atual = porOrigem.get(origem) ?? { receita: 0, custo: 0 };
    porOrigem.set(origem, { receita: atual.receita + receita, custo: atual.custo + custo });
  };
  let custosRepassados = 0;
  for (const l of periodo.lancamentos) {
    somar(l.origem, l.receita, l.custo);
    if (l.origem === "custosAdicionaisOS") custosRepassados += l.receita;
  }
  if (extras.receitaManual !== 0) somar("outrasReceitas", extras.receitaManual, 0);

  const origens = ORDEM_ORIGENS.flatMap((origem): LinhaOrigem[] => {
    const v = porOrigem.get(origem);
    return v ? [{ origem, ...v, lucro: v.receita - v.custo }] : [];
  });
  const receita = origens.reduce((s, o) => s + o.receita, 0), custo = origens.reduce((s, o) => s + o.custo, 0);
  return {
    origens,
    totalOrigens: { receita, custo, lucro: receita - custo },
    produtos: agruparProdutos(periodo.lancamentos),
    pecasPdv: agruparProdutos(periodo.pecasPdv),
    custoNaoConfirmado: periodo.custoNaoConfirmado,
    servicosComCustoAtual: periodo.lancamentos.filter((l) => l.origem === "servicosOS" && l.custoAtual).length,
    custosRepassados,
    despesas: agruparPorNome(extras.despesas.map((d) => ({ nome: d.categoria, valor: d.valor }))),
    taxas: agruparPorNome(extras.taxas.map((t) => ({ nome: t.bandeira, valor: t.valor }))),
  };
}
