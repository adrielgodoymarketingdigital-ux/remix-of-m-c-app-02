/**
 * Relatório do dia: regras puras (sem React e sem banco).
 *
 * Nenhuma conta nova de dinheiro mora aqui. O valor de cada venda e o rateio por
 * forma vêm de lib/formaPagamento, o recebimento de OS vem de
 * lib/caixa/servicosCaixa e o dinheiro da gaveta vem de calcularDinheiroEsperado:
 * as mesmas funções do fechamento de caixa.
 *
 * Nenhum tipo deste arquivo tem custo, lucro ou margem, de propósito: o relatório
 * é impresso pela funcionária.
 */
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import {
  agruparVendasPorFormaPagamento,
  calcularDinheiroEsperado,
  type VendaFormaPagamento,
} from "@/lib/formaPagamento";
import {
  agregarServicosNoCaixa,
  derivarEventosRecebimentoOS,
  isVendaDeItemOS,
  type OrdemParaCaixa,
} from "@/lib/caixa/servicosCaixa";
import { getValorFaturavelOS, isPagamentoDuploSecundario } from "@/lib/vendasFinanceiras";
import { saldoInicialNaGaveta } from "@/lib/caixa/aberturaCaixa";

export type NomesFormas = Readonly<Record<string, string>>;

const centavos = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
const somar = <T>(lista: readonly T[], valor: (item: T) => number) => centavos(lista.reduce((s, i) => s + valor(i), 0));

// ── Dia ─────────────────────────────────────────────────────────────────────

/** Dia de Brasília `dias` antes ou depois ("AAAA-MM-DD"). */
export function deslocarDia(dia: string, dias: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** "AAAA-MM-DD" que existe no calendário e não é futuro. */
export function diaValido(dia: string | null | undefined, hoje: string): dia is string {
  return !!dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) && dia <= hoje && deslocarDia(dia, 0) === dia;
}

// ── Vendas ──────────────────────────────────────────────────────────────────

/** Linha de `vendas` como o relatório lê. Sem custo_unitario: nunca é pedido ao banco. */
export interface LinhaVendaDoDia extends VendaFormaPagamento {
  id: string;
  data: string | null;
  grupo_venda?: string | null;
  tipo?: string | null;
  quantidade?: number | null;
  parcela_numero?: number | null;
  cancelada?: boolean | null;
  funcionario_id?: string | null;
  produtos?: { nome: string | null } | null;
  pecas?: { nome: string | null } | null;
  dispositivos?: { marca: string | null; modelo: string | null } | null;
}

export interface ParteForma {
  chave: string;
  nome: string;
  valor: number;
}

export interface VendaDoDia {
  id: string;
  /** Instante ISO. */
  data: string | null;
  itens: { nome: string | null; quantidade: number }[];
  formas: ParteForma[];
  /** Líquido (com o desconto abatido), incluindo o aparelho recebido na troca. */
  valor: number;
  /** Aparelho recebido como pagamento: não é dinheiro. */
  troca: number;
  funcionarioId: string | null;
}

const partesPorForma = (linhas: VendaFormaPagamento[], nomes: NomesFormas): ParteForma[] =>
  agruparVendasPorFormaPagamento(linhas, nomes)
    .map((b) => ({ chave: b.chave, nome: b.nome, valor: centavos(b.total) }))
    .filter((p) => p.valor !== 0);

function nomeDoItem(l: LinhaVendaDoDia): string | null {
  const aparelho = [l.dispositivos?.marca, l.dispositivos?.modelo].filter(Boolean).join(" ");
  // Sem cadastro ligado: o nome fica em observacoes, com o sufixo da forma customizada.
  const observacao = (l.observacoes ?? "").replace(/\s*\[forma:.*?\]\s*/g, " ").trim();
  return aparelho || l.produtos?.nome || l.pecas?.nome || observacao || null;
}

const parcela = (l: LinhaVendaDoDia) => Number(l.parcela_numero) || 1;

/** Linhas que são venda de verdade: fora item de OS (já está no total da OS) e a auxiliar da 2ª forma. */
const ehVenda = (l: LinhaVendaDoDia) => !isVendaDeItemOS(l.observacoes) && !isPagamentoDuploSecundario(l);

/**
 * Uma entrada por venda (carrinho). O valor por forma sai do mesmo agrupador do
 * caixa, então a soma da lista é a soma do fechamento.
 */
export function montarVendas(linhas: readonly LinhaVendaDoDia[], nomes: NomesFormas): VendaDoDia[] {
  const grupos = new Map<string, LinhaVendaDoDia[]>();
  for (const l of linhas) {
    if (!ehVenda(l)) continue;
    const chave = l.grupo_venda || l.id;
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(l);
    else grupos.set(chave, [l]);
  }
  return [...grupos.entries()]
    .map(([id, g]): VendaDoDia => {
      const formas = partesPorForma(g, nomes);
      const troca = somar(g, (l) => Number(l.valor_troca) || 0);
      // Venda a prazo parcelada repete o item em cada parcela.
      const primeira = Math.min(...g.map(parcela));
      return {
        id,
        data: g.map((l) => l.data).filter((d): d is string => !!d).sort()[0] ?? null,
        itens: g.filter((l) => parcela(l) === primeira).map((l) => ({ nome: nomeDoItem(l), quantidade: Number(l.quantidade) || 1 })),
        formas,
        valor: centavos(somar(formas, (f) => f.valor) + troca),
        troca,
        funcionarioId: g.find((l) => l.funcionario_id)?.funcionario_id ?? null,
      };
    })
    .sort(porData);
}

const porData = (a: { data: string | null }, b: { data: string | null }) => (a.data ?? "").localeCompare(b.data ?? "");

export interface LinhaAvulsa {
  id: string;
  created_at: string | null;
  descricao: string | null;
  valor: number;
  forma_pagamento: string | null;
  funcionario_id: string | null;
}

/** Venda avulsa: entra no agrupador como o fechamento faz (sem desconto nem 2ª forma). */
export function montarAvulsas(linhas: readonly LinhaAvulsa[], nomes: NomesFormas): VendaDoDia[] {
  return linhas
    .map((l): VendaDoDia => ({
      id: l.id,
      data: l.created_at,
      itens: [{ nome: l.descricao, quantidade: 1 }],
      formas: partesPorForma([{ forma_pagamento: l.forma_pagamento, total: Number(l.valor) || 0 }], nomes),
      valor: centavos(l.valor),
      troca: 0,
      funcionarioId: l.funcionario_id,
    }))
    .sort(porData);
}

// ── Ordens de serviço ───────────────────────────────────────────────────────

export interface LinhaOS extends OrdemParaCaixa {
  id: string;
  numero_os: string | null;
  funcionario_id?: string | null;
}

export interface RecebimentoOS {
  numeroOs: string;
  cliente: string | null;
  parte: "entrada" | "saldo" | "total";
  forma: string;
  valor: number;
  funcionarioId: string | null;
}

/** A abertura da OS vira o dia de Brasília: é a data da entrada (sinal) em derivarEventosRecebimentoOS. */
const comAberturaEmBrasilia = (o: LinhaOS): LinhaOS =>
  o.created_at ? { ...o, created_at: dataBrasiliaISO(new Date(o.created_at)) } : o;

/** Recebimentos do dia das OS entregues ("Data no caixa"), pela mesma regra do fechamento. */
export function recebimentosDeOS(ordens: readonly LinhaOS[], statusConta: ReadonlyMap<string, string>, dia: string): RecebimentoOS[] {
  return ordens.flatMap((o) => {
    const eventos = derivarEventosRecebimentoOS(comAberturaEmBrasilia(o), statusConta.get(o.numero_os ?? ""));
    return agregarServicosNoCaixa(eventos, dia, dia).linhas.map((l) => ({
      numeroOs: l.numeroOs,
      cliente: o.clientes?.nome ?? null,
      parte: l.parte,
      forma: l.forma,
      valor: centavos(l.valor),
      funcionarioId: o.funcionario_id ?? null,
    }));
  });
}

// ── Resumo por forma ────────────────────────────────────────────────────────

/** Linhas fixas do quadro; qualquer outra forma (customizada, transferência) vira linha própria. */
export type GrupoForma = "dinheiro" | "pix" | "debito" | "credito" | "a_receber";
export const GRUPOS_FIXOS: readonly GrupoForma[] = ["dinheiro", "pix", "debito", "credito", "a_receber"];

const GRUPO_DA_FORMA: Readonly<Record<string, GrupoForma>> = {
  dinheiro: "dinheiro",
  pix: "pix",
  debito: "debito",
  credito: "credito",
  credito_parcelado: "credito",
  a_receber: "a_receber",
  a_prazo: "a_receber",
};

export interface LinhaResumoForma {
  /** Grupo fixo, ou null para outras formas (aí vale `nome`). */
  grupo: GrupoForma | null;
  nome: string;
  vendas: number;
  os: number;
  total: number;
}

export function resumirPorForma(
  vendas: readonly VendaDoDia[],
  recebimentosOS: readonly RecebimentoOS[],
  nomes: NomesFormas,
): LinhaResumoForma[] {
  const linhas = new Map<string, LinhaResumoForma>(
    GRUPOS_FIXOS.map((grupo) => [grupo, { grupo, nome: nomes[grupo] ?? grupo, vendas: 0, os: 0, total: 0 }]),
  );
  const acumular = (chave: string, nome: string, coluna: "vendas" | "os", valor: number) => {
    const grupo = GRUPO_DA_FORMA[chave];
    const id = grupo ?? chave;
    const linha = linhas.get(id) ?? { grupo: null, nome, vendas: 0, os: 0, total: 0 };
    linha[coluna] = centavos(linha[coluna] + valor);
    linha.total = centavos(linha.total + valor);
    linhas.set(id, linha);
  };
  for (const v of vendas) for (const f of v.formas) acumular(f.chave, f.nome, "vendas", f.valor);
  for (const r of recebimentosOS) acumular(r.forma, nomes[r.forma] ?? r.forma, "os", r.valor);
  return [...linhas.values()];
}

export interface TotaisDoDia {
  /** PDV + avulsas, já com desconto; inclui a troca e o que ficou a receber. */
  vendido: number;
  vendasPdv: number;
  avulsas: number;
  recebidoOS: number;
  /** vendido + recebidoOS. */
  total: number;
  aReceber: number;
  trocas: number;
}

export function totalizar(vendas: readonly VendaDoDia[], avulsas: readonly VendaDoDia[], os: readonly RecebimentoOS[]): TotaisDoDia {
  const vendasPdv = somar(vendas, (v) => v.valor);
  const totalAvulsas = somar(avulsas, (v) => v.valor);
  const recebidoOS = somar(os, (r) => r.valor);
  const todas = [...vendas, ...avulsas];
  const aReceber =
    somar(todas, (v) => somar(v.formas.filter((f) => GRUPO_DA_FORMA[f.chave] === "a_receber"), (f) => f.valor)) +
    somar(os.filter((r) => GRUPO_DA_FORMA[r.forma] === "a_receber"), (r) => r.valor);
  const vendido = centavos(vendasPdv + totalAvulsas);
  return { vendido, vendasPdv, avulsas: totalAvulsas, recebidoOS, total: centavos(vendido + recebidoOS), aReceber: centavos(aReceber), trocas: somar(todas, (v) => v.troca) };
}

// ── Caixa ───────────────────────────────────────────────────────────────────

export interface CaixaLido {
  id: string;
  user_id: string;
  data_abertura: string;
  data_fechamento: string | null;
  status: string;
  saldo_inicial: number;
  saldo_inicial_detalhe?: unknown;
  saldo_final: number | null;
  total_dinheiro: number | null;
  total_devolucoes_troca?: number | null;
}

export interface MovimentacaoLida {
  id: string;
  caixa_id: string;
  user_id: string;
  tipo: string;
  valor: number;
  motivo: string | null;
  created_at: string;
}

/** Totais de um caixa ABERTO, como useCaixa.calcularTotaisDoCaixa devolve. */
export interface TotaisCaixaAberto {
  total_dinheiro: number;
  totalSangrias: number;
  totalSuprimentos: number;
  devolucoes: { dinheiro: number };
}

export interface CaixaDoDia {
  id: string;
  aberturaPor: string;
  abertura: string;
  fechamento: string | null;
  aberto: boolean;
  /** Aberto antes deste dia: o saldo cobre mais de um dia. */
  desdeOutroDia: boolean;
  saldoInicial: number;
  dinheiro: number;
  suprimentos: number;
  sangrias: number;
  devolucoes: number;
  /** Dinheiro que deveria estar na gaveta. */
  esperado: number;
  /** Valor informado no fechamento; null com o caixa aberto. */
  contado: number | null;
  diferenca: number | null;
}

/**
 * Caixa aberto: os totais de agora, calculados pelo useCaixa. Caixa fechado: os
 * totais gravados no fechamento e as movimentações feitas até ele.
 */
export function montarCaixa(caixa: CaixaLido, movimentacoes: readonly MovimentacaoLida[], dia: string, totais: TotaisCaixaAberto | null): CaixaDoDia {
  const aberto = caixa.status === "aberto";
  const doCaixa = movimentacoes.filter((m) => m.caixa_id === caixa.id && !depoisDoFechamento(m, caixa));
  const doTipo = (tipo: string) => somar(doCaixa.filter((m) => m.tipo === tipo), (m) => Number(m.valor));
  const saldoInicial = Number(saldoInicialNaGaveta(caixa)) || 0;
  const dinheiro = Number(totais ? totais.total_dinheiro : caixa.total_dinheiro) || 0;
  const suprimentos = totais ? totais.totalSuprimentos : doTipo("suprimento");
  const sangrias = totais ? totais.totalSangrias : doTipo("sangria");
  const devolucoes = Number(totais ? totais.devolucoes.dinheiro : caixa.total_devolucoes_troca) || 0;
  const esperado = centavos(calcularDinheiroEsperado({ saldoInicial, totalDinheiro: dinheiro, suprimentos, sangrias, devolucoesDinheiro: devolucoes }));
  const contado = aberto || caixa.saldo_final == null ? null : centavos(caixa.saldo_final);
  return {
    id: caixa.id,
    aberturaPor: caixa.user_id,
    abertura: caixa.data_abertura,
    fechamento: aberto ? null : caixa.data_fechamento,
    aberto,
    desdeOutroDia: dataBrasiliaISO(new Date(caixa.data_abertura)) < dia,
    saldoInicial: centavos(saldoInicial),
    dinheiro: centavos(dinheiro),
    suprimentos: centavos(suprimentos),
    sangrias: centavos(sangrias),
    devolucoes: centavos(devolucoes),
    esperado,
    contado,
    diferenca: contado === null ? null : centavos(contado - esperado),
  };
}

const instante = (v: string) => new Date(v).getTime();

const depoisDoFechamento = (m: Pick<MovimentacaoLida, "created_at">, caixa: Pick<CaixaLido, "status" | "data_fechamento">) =>
  caixa.status !== "aberto" && !!caixa.data_fechamento && instante(m.created_at) > instante(caixa.data_fechamento);

// ── Conferir ────────────────────────────────────────────────────────────────

export type CodigoConferir =
  | "caixaAberto"
  | "semCaixa"
  | "diferencaCaixa"
  | "vendaForaDoCaixa"
  | "movimentacaoAposFechamento"
  | "osSemPagamento"
  | "osValorZero"
  | "osSemForma"
  | "osSemDataCaixa"
  | "sinalForaDoCaixa"
  | "formaNaoIdentificada"
  | "semVendedor"
  | "dinheiroForaDoCaixa"
  | "servicoAvulso"
  | "vendaCancelada";

export interface ItemConferir {
  codigo: CodigoConferir;
  /** info = bom saber; atencao = pode estar faltando algo. */
  nivel: "atencao" | "info";
  quantidade: number;
  valor: number | null;
  /** Números das OS envolvidas. */
  os: string[];
}

export interface OSAberta {
  numero_os: string | null;
  status: string | null;
  data_caixa: string | null;
  entrada: number;
}

export interface EntradaConferir {
  dia: string;
  hoje: string;
  vendas: readonly VendaDoDia[];
  avulsas: readonly VendaDoDia[];
  canceladas: readonly LinhaVendaDoDia[];
  recebimentosOS: readonly RecebimentoOS[];
  /** OS entregues com "Data no caixa" neste dia. */
  entregues: readonly LinhaOS[];
  statusConta: ReadonlyMap<string, string>;
  /** Entregues neste dia (data_saida) sem "Data no caixa". */
  entreguesSemDataCaixa: readonly { numero_os: string | null }[];
  /** OS abertas neste dia, com a entrada informada. */
  abertasNoDia: readonly OSAberta[];
  caixas: readonly CaixaDoDia[];
  caixasLidos: readonly CaixaLido[];
  /** Sangrias e suprimentos feitos neste dia. */
  movimentacoes: readonly MovimentacaoLida[];
  /** Os caixas delas, inclusive os fechados em outro dia. */
  caixasDasMovimentacoes: readonly Pick<CaixaLido, "id" | "status" | "data_fechamento">[];
  outrosRecebimentos: readonly { valor: number; forma: string | null }[];
  servicosAvulsos: readonly { valor: number }[];
  /** A loja tem equipe cadastrada: só aí "sem vendedor" quer dizer alguma coisa. */
  temEquipe: boolean;
}

const numeros = (lista: readonly { numero_os: string | null }[]) => lista.map((o) => o.numero_os).filter((n): n is string => !!n);
const STATUS_SEM_COBRANCA = ["cancelada", "estornado"];

/** Só critérios que saem de dado gravado; o que não dá para saber não aparece. */
export function itensConferir(e: EntradaConferir): ItemConferir[] {
  const itens: ItemConferir[] = [];
  const incluir = (codigo: CodigoConferir, nivel: ItemConferir["nivel"], quantidade: number, valor: number | null = null, os: string[] = []) => {
    if (quantidade > 0) itens.push({ codigo, nivel, quantidade, valor: valor === null ? null : centavos(valor), os });
  };
  const todas = [...e.vendas, ...e.avulsas];

  const abertos = e.caixas.filter((c) => c.aberto);
  incluir("caixaAberto", e.dia === e.hoje && !abertos.some((c) => c.desdeOutroDia) ? "info" : "atencao", abertos.length);
  if (e.caixas.length === 0) incluir("semCaixa", "atencao", todas.length + e.recebimentosOS.length);
  for (const c of e.caixas) if (c.diferenca !== null && Math.abs(c.diferenca) >= 0.01) incluir("diferencaCaixa", "atencao", 1, c.diferenca);

  if (e.caixas.length > 0) {
    const fora = todas.filter((v) => v.data && !e.caixasLidos.some((c) =>
      instante(v.data!) >= instante(c.data_abertura) && (c.status === "aberto" || !c.data_fechamento || instante(v.data!) <= instante(c.data_fechamento))));
    incluir("vendaForaDoCaixa", "atencao", fora.length, somar(fora, (v) => v.valor));
  }
  const tardias = e.movimentacoes.filter((m) => e.caixasDasMovimentacoes.some((c) => c.id === m.caixa_id && depoisDoFechamento(m, c)));
  incluir("movimentacaoAposFechamento", "atencao", tardias.length, somar(tardias, (m) => Number(m.valor)));

  const semPagamento: LinhaOS[] = [], valorZero: LinhaOS[] = [], semForma: LinhaOS[] = [];
  let falta = 0;
  for (const o of e.entregues) {
    const total = Number(o.total) || 0;
    if (total <= 0) { valorZero.push(o); continue; }
    const contado = getValorFaturavelOS(o, e.statusConta.get(o.numero_os ?? ""));
    const pagamento = o.avarias?.dados_pagamento;
    if (contado < total && pagamento?.saldo_cancelado !== true) { semPagamento.push(o); falta += total - contado; }
    // Sem forma, a conta do caixa assume dinheiro.
    if (contado > 0 && !pagamento?.forma && !o.forma_pagamento) semForma.push(o);
  }
  incluir("osSemPagamento", "atencao", semPagamento.length, falta, numeros(semPagamento));
  incluir("osSemForma", "atencao", semForma.length, null, numeros(semForma));
  incluir("osSemDataCaixa", "atencao", e.entreguesSemDataCaixa.length, null, numeros(e.entreguesSemDataCaixa));
  incluir("osValorZero", "atencao", valorZero.length, null, numeros(valorZero));

  // Entrada de OS que não foi entregue neste dia: o caixa só conta a OS na entrega.
  const sinais = e.abertasNoDia.filter((o) => o.entrada > 0 && !STATUS_SEM_COBRANCA.includes(o.status ?? "") && !(o.status === "entregue" && o.data_caixa === e.dia));
  incluir("sinalForaDoCaixa", "atencao", sinais.length, somar(sinais, (o) => o.entrada), numeros(sinais));

  const semNome = todas.filter((v) => v.formas.some((f) => f.chave === "outro" || f.chave === ""));
  incluir("formaNaoIdentificada", "atencao", semNome.length, somar(semNome, (v) => v.valor));
  const emDinheiro = e.outrosRecebimentos.filter((r) => r.forma === "dinheiro");
  incluir("dinheiroForaDoCaixa", "atencao", emDinheiro.length, somar(emDinheiro, (r) => r.valor));
  incluir("servicoAvulso", "atencao", e.servicosAvulsos.length, somar(e.servicosAvulsos, (s) => s.valor));
  if (e.temEquipe) {
    const semVendedor = todas.filter((v) => !v.funcionarioId);
    incluir("semVendedor", "atencao", semVendedor.length, somar(semVendedor, (v) => v.valor));
  }
  const canceladas = montarVendas(e.canceladas, {});
  incluir("vendaCancelada", "info", canceladas.length, somar(canceladas, (v) => v.valor));

  return itens.sort((a, b) => Number(a.nivel === "info") - Number(b.nivel === "info"));
}
