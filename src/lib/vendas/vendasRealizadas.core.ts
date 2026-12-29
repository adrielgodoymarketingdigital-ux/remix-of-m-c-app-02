import { normalizarTexto } from "../busca/normalizarBusca.ts";
import { toBrasilia } from "../dataBrasilia.ts";
import {
  isPagamentoDuploSecundario,
  isVendaPorCompetenciaRecebimento,
  type VendaFinanceiraLike,
} from "../vendasFinanceiras.ts";

/**
 * Contagem de "vendas realizadas" a partir das linhas de `vendas`, usada pelo
 * histórico do produto e pela seção "Vendas por dia da semana" do Dashboard.
 *
 * Mesma regra do "Total vendido" da tela de Vendas (pages/Vendas.tsx): vale a
 * data da VENDA, a prazo/a receber conta mesmo antes de recebida, valor = total
 * menos descontos. NÃO é a regra dos cards de faturamento do Dashboard, que só
 * contam o que já foi recebido, na data do recebimento.
 *
 * - cancelada ou apagada: fora;
 * - linha auxiliar da 2ª forma (pagamento duplo): fora, o total bruto já está na principal;
 * - parcelada a receber (uma linha por parcela): UMA venda, quantidade da
 *   primeira parcela ativa e valor = soma das parcelas;
 * - parcelada antiga em outra forma: só a parcela 1, vezes o nº de parcelas;
 * - item usado numa OS ("utilizado na OS"): separado, o valor já está na OS.
 */
export interface LinhaVendaItem extends VendaFinanceiraLike {
  id: string;
  produto_id?: string | null;
  peca_id?: string | null;
  dispositivo_id?: string | null;
  cliente_id?: string | null;
  funcionario_id?: string | null;
  deleted_at?: string | null;
  produtos?: { nome: string | null } | null;
  pecas?: { nome: string | null } | null;
}

export interface VendaRealizada {
  id: string;
  data: string | null;
  grupoVenda: string | null;
  produtoId: string | null;
  pecaId: string | null;
  /** Nome do produto ou da peça, quando a consulta trouxe. */
  nomeItem: string | null;
  clienteId: string | null;
  funcionarioId: string | null;
  quantidade: number;
  valor: number;
  /** null = a venda não tem custo gravado (não dá para calcular lucro). */
  custo: number | null;
  formaPagamento: string | null;
  segundaForma: string | null;
  observacoes: string | null;
  /** Nº de parcelas da venda a prazo; null = não parcelada. */
  parcelas: number | null;
  /** Número da OS quando o item foi usado numa OS. */
  numeroOS: string | null;
}

export interface VendasSeparadas {
  vendas: VendaRealizada[];
  usosEmOS: VendaRealizada[];
}

const num = (v: number | string | null | undefined) => Number(v || 0);
const centavos = (v: number) => Math.round(v * 100) / 100;
const qtdLinha = (l: LinhaVendaItem) => num(l.quantidade ?? 1);
const valorLinha = (l: LinhaVendaItem) => num(l.total) - num(l.valor_desconto_manual) - num(l.valor_desconto_cupom);
const instante = (data: string | null | undefined) => (data ? new Date(data).getTime() : 0);

const MARCA_ITEM_OS = "utilizado na OS";
const numeroDaOS = (observacoes?: string | null): string | null => {
  const i = (observacoes ?? "").indexOf(MARCA_ITEM_OS);
  return i < 0 ? null : (observacoes ?? "").slice(i + MARCA_ITEM_OS.length).trim();
};

const parcelada = (l: LinhaVendaItem) => num(l.total_parcelas) > 1;

function montar(linhas: LinhaVendaItem[], vezes: number): VendaRealizada {
  // A parcela mais baixa ainda ativa representa a venda (a 1 pode ter sido cancelada).
  const menorParcela = Math.min(...linhas.map((l) => num(l.parcela_numero)));
  const base = linhas.filter((l) => num(l.parcela_numero) === menorParcela);
  const principal = base[0];
  const custo = linhas.reduce((s, l) => s + num(l.custo_unitario) * qtdLinha(l), 0);
  return {
    id: principal.id,
    data: principal.data ?? null,
    grupoVenda: principal.grupo_venda ?? null,
    produtoId: principal.produto_id ?? null,
    pecaId: principal.peca_id ?? null,
    nomeItem: (principal.produto_id ? principal.produtos : principal.pecas)?.nome ?? null,
    clienteId: principal.cliente_id ?? null,
    funcionarioId: principal.funcionario_id ?? null,
    quantidade: base.reduce((s, l) => s + qtdLinha(l), 0),
    valor: centavos(linhas.reduce((s, l) => s + valorLinha(l), 0) * vezes),
    custo: custo > 0 ? centavos(custo) : null,
    formaPagamento: principal.forma_pagamento ?? null,
    segundaForma: principal.segunda_forma_pagamento ?? null,
    observacoes: principal.observacoes ?? null,
    parcelas: parcelada(principal) ? num(principal.total_parcelas) : null,
    numeroOS: numeroDaOS(principal.observacoes),
  };
}

/** Linhas de `vendas` → uma entrada por item vendido, da mais recente para a mais antiga. */
export function separarVendasRealizadas(linhas: readonly LinhaVendaItem[]): VendasSeparadas {
  const vendas: VendaRealizada[] = [];
  const usosEmOS: VendaRealizada[] = [];
  const parcelasPorItem = new Map<string, LinhaVendaItem[]>();

  for (const l of linhas) {
    if (l.cancelada || l.deleted_at || isPagamentoDuploSecundario(l)) continue;
    if (numeroDaOS(l.observacoes) !== null) {
      usosEmOS.push(montar([l], 1));
    } else if (parcelada(l) && l.grupo_venda && isVendaPorCompetenciaRecebimento(l)) {
      const chave = [l.grupo_venda, l.produto_id ?? l.peca_id ?? l.dispositivo_id ?? "", l.total_parcelas].join("|");
      const grupo = parcelasPorItem.get(chave);
      if (grupo) grupo.push(l);
      else parcelasPorItem.set(chave, [l]);
    } else if (num(l.parcela_numero) <= 1) {
      vendas.push(montar([l], parcelada(l) ? num(l.total_parcelas) : 1));
    }
  }
  for (const grupo of parcelasPorItem.values()) vendas.push(montar(grupo, 1));

  const maisRecente = (a: VendaRealizada, b: VendaRealizada) =>
    instante(b.data) - instante(a.data) || b.id.localeCompare(a.id);
  return { vendas: vendas.sort(maisRecente), usosEmOS: usosEmOS.sort(maisRecente) };
}

export interface ResumoVendasItem {
  unidades: number;
  valor: number;
  /** Soma só das vendas com custo gravado; null = nenhuma tem custo. */
  lucro: number | null;
  vendasSemCusto: number;
  primeira: string | null;
  ultima: string | null;
}

/** `vendas` já ordenadas da mais recente para a mais antiga (separarVendasRealizadas). */
export function resumirVendasItem(vendas: readonly VendaRealizada[]): ResumoVendasItem {
  const comCusto = vendas.filter((v) => v.custo !== null);
  const datas = vendas.filter((v) => v.data).map((v) => v.data);
  return {
    unidades: vendas.reduce((s, v) => s + v.quantidade, 0),
    valor: centavos(vendas.reduce((s, v) => s + v.valor, 0)),
    lucro: comCusto.length ? centavos(comCusto.reduce((s, v) => s + v.valor - (v.custo ?? 0), 0)) : null,
    vendasSemCusto: vendas.length - comCusto.length,
    primeira: datas[datas.length - 1] ?? null,
    ultima: datas[0] ?? null,
  };
}

export interface PontoDiaSemana {
  /** 0 = segunda ... 6 = domingo. */
  dia: number;
  valor: number;
  /** Vendas (carrinhos), não itens: vários itens do mesmo grupo_venda são uma venda. */
  quantidade: number;
}

/** Segunda a domingo, pelo dia de Brasília da venda (22h de sábado continua sábado). */
export function vendasPorDiaDaSemana(vendas: readonly VendaRealizada[]): PontoDiaSemana[] {
  const dias = Array.from({ length: 7 }, (_, dia) => ({ dia, valor: 0, grupos: new Set<string>() }));
  for (const v of vendas) {
    if (!v.data) continue;
    // toBrasilia devolve o horário de Brasília nos campos UTC; getUTCDay: 0 = domingo.
    const ponto = dias[(toBrasilia(new Date(v.data)).getUTCDay() + 6) % 7];
    ponto.valor += v.valor;
    ponto.grupos.add(v.grupoVenda ?? v.id);
  }
  return dias.map(({ dia, valor, grupos }) => ({ dia, valor: centavos(valor), quantidade: grupos.size }));
}

/** Dia com maior valor vendido (empate: mais vendas; depois, o primeiro). null = sem vendas. */
export function melhorDiaDaSemana(pontos: readonly PontoDiaSemana[]): number | null {
  const comVendas = pontos.filter((p) => p.quantidade > 0);
  if (!comVendas.length) return null;
  return comVendas.reduce((m, p) =>
    p.valor > m.valor || (p.valor === m.valor && p.quantidade > m.quantidade) ? p : m).dia;
}

export interface ItemRanking {
  produtoId: string;
  unidades: number;
  valor: number;
}

/** Produtos (não peças nem aparelhos) com mais unidades vendidas; empate: maior valor. */
export function rankingProdutos(vendas: readonly VendaRealizada[], limite = 5): ItemRanking[] {
  const porProduto = new Map<string, ItemRanking>();
  for (const v of vendas) {
    if (!v.produtoId) continue;
    const item = porProduto.get(v.produtoId) ?? { produtoId: v.produtoId, unidades: 0, valor: 0 };
    item.unidades += v.quantidade;
    item.valor = centavos(item.valor + v.valor);
    porProduto.set(v.produtoId, item);
  }
  return [...porProduto.values()]
    .sort((a, b) => b.unidades - a.unidades || b.valor - a.valor || a.produtoId.localeCompare(b.produtoId))
    .slice(0, limite);
}

export type TipoItem = "produto" | "peca";
export type OrdemRanking = "unidades" | "valor" | "lucro";

export interface ItemVendido {
  id: string;
  tipo: TipoItem;
  /** null = o cadastro não está mais disponível. */
  nome: string | null;
  unidades: number;
  valor: number;
  /** Mesma regra do histórico do item: só vendas com custo gravado; null = nenhuma tem. */
  lucro: number | null;
  ultima: string | null;
}

export interface OpcoesRanking {
  tipo?: TipoItem | "todos";
  ordenarPor?: OrdemRanking;
  /** Todas as palavras, sem acento nem maiúsculas. */
  busca?: string;
  limite?: number;
}

const decrescente = (a: number | null, b: number | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : b - a;

/**
 * Produtos e peças vendidos (aparelhos não: cada um é unidade única). Empate:
 * unidades, depois valor. Sem custo gravado vai para o fim na ordem por lucro.
 */
export function rankingItens(
  vendas: readonly VendaRealizada[],
  { tipo = "todos", ordenarPor = "unidades", busca = "", limite }: OpcoesRanking = {},
): ItemVendido[] {
  const porItem = new Map<string, { id: string; tipo: TipoItem; vendas: VendaRealizada[] }>();
  for (const v of vendas) {
    const id = v.produtoId ?? v.pecaId;
    if (!id) continue;
    const tipoDoItem: TipoItem = v.produtoId ? "produto" : "peca";
    if (tipo !== "todos" && tipo !== tipoDoItem) continue;
    const chave = `${tipoDoItem}|${id}`;
    const item = porItem.get(chave);
    if (item) item.vendas.push(v);
    else porItem.set(chave, { id, tipo: tipoDoItem, vendas: [v] });
  }

  const palavras = normalizarTexto(busca).split(" ").filter(Boolean);
  const itens: ItemVendido[] = [];
  for (const { id, tipo: tipoDoItem, vendas: doItem } of porItem.values()) {
    const nome = doItem.find((v) => v.nomeItem)?.nomeItem ?? null;
    if (palavras.length) {
      const texto = normalizarTexto(nome);
      if (!palavras.every((p) => texto.includes(p))) continue;
    }
    const { unidades, valor, lucro, ultima } = resumirVendasItem(doItem);
    itens.push({ id, tipo: tipoDoItem, nome, unidades, valor, lucro, ultima });
  }
  itens.sort((a, b) =>
    decrescente(a[ordenarPor], b[ordenarPor]) || b.unidades - a.unidades || b.valor - a.valor || a.id.localeCompare(b.id));
  return limite === undefined ? itens : itens.slice(0, limite);
}

export interface ResumoPeriodo {
  total: number;
  /** Vendas (carrinhos), não itens: mesma contagem do dia da semana. */
  vendas: number;
  ticketMedio: number;
  unidades: number;
}

export function resumoDoPeriodo(vendas: readonly VendaRealizada[]): ResumoPeriodo {
  const total = centavos(vendas.reduce((s, v) => s + v.valor, 0));
  const quantidade = new Set(vendas.map((v) => v.grupoVenda ?? v.id)).size;
  return {
    total,
    vendas: quantidade,
    ticketMedio: quantidade ? centavos(total / quantidade) : 0,
    unidades: vendas.reduce((s, v) => s + v.quantidade, 0),
  };
}
