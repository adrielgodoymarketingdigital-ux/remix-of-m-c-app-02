/**
 * Movimentos do dono lançados no Extrato: retirada, aplicação, resgate e
 * rendimento (extrato_lancamentos_manuais.natureza). Nenhum deles é venda nem
 * despesa: não entram em faturamento, lucro, margem, comissão nem caixa.
 *
 *                              Saldo do Extrato   Saldo aplicado
 *   retirada                        diminui          não muda
 *   aplicação                       diminui          aumenta
 *   resgate                         aumenta          diminui
 *   rendimento na conta da loja     aumenta          não muda
 *   rendimento na aplicação         não muda         aumenta
 *
 * conta_no_saldo só decide o Saldo do Extrato. No rendimento é ela que guarda o
 * destino (true = conta da loja). Nos demais, false = o valor já tinha saído (ou
 * entrado) no saldo, ex.: por uma sangria.
 *
 * Arquivo sem imports de valor: roda direto em `node --test`.
 */
import type { OrigemEventoExtrato } from "./origensExtrato";

export type NaturezaMovimento = "retirada" | "aplicacao" | "resgate" | "rendimento";
export type TipoPeriodo = "dia" | "mes" | "periodo";
export type DestinoRendimento = "conta" | "aplicacao";

const NATUREZA_POR_ORIGEM: Partial<Record<OrigemEventoExtrato, NaturezaMovimento>> = {
  retirada_dono: "retirada",
  aplicacao: "aplicacao",
  resgate: "resgate",
  rendimento: "rendimento",
};

/** Tipo do movimento do dono, ou null para todas as origens de sempre. */
export const naturezaDaOrigem = (origem: OrigemEventoExtrato): NaturezaMovimento | null =>
  NATUREZA_POR_ORIGEM[origem] ?? null;

export const tipoDaNatureza = (n: NaturezaMovimento): "entrada" | "saida" =>
  n === "retirada" || n === "aplicacao" ? "saida" : "entrada";

/** Só dono e admin. Enquanto a permissão carrega, não pode (mostra o rótulo neutro). */
export function podeVerMovimentosDono(e: {
  carregando: boolean;
  isDonoLoja: boolean;
  isGerenteFilial: boolean;
  isAdmin: boolean;
}): boolean {
  if (e.isAdmin) return true;
  return !e.carregando && e.isDonoLoja && !e.isGerenteFilial;
}

type Traduzir = (chave: string, valores?: Record<string, string>) => string;

interface EventoBase {
  origem: OrigemEventoExtrato;
  descricao: string;
  conta_no_saldo: boolean;
}

/** O que a lista do Extrato mostra no lugar dos textos padrão da linha. */
export interface TextosEvento {
  rotuloOrigem?: string;
  /** Troca o selo "Fora do caixa". */
  seloForaDoSaldo?: string;
  /** Linha com menu de editar/excluir (movimento do dono, para quem pode ver). */
  movimentoEditavel?: boolean;
}

/** Descrição gerada por fn_extrato_eventos_raw: "Tipo[ de D1[ a D2]][: observação]". */
const DESCRICAO_SQL =
  /^(?:Retirada do dono|Aplicação|Resgate|Rendimento)(?: de (\d{2}\/\d{2}\/\d{4})(?: a (\d{2}\/\d{2}\/\d{4}))?)?(?:: ([\s\S]+))?$/;

/**
 * Textos da linha do Extrato. Origem de sempre: devolve o MESMO objeto (nada
 * muda). Movimento do dono: com permissão, o tipo no idioma da conta; sem
 * permissão, texto neutro, sem tipo, período nem observação.
 */
export function apresentarEvento<T extends EventoBase>(evento: T, podeVer: boolean, t: Traduzir): T & TextosEvento {
  const natureza = naturezaDaOrigem(evento.origem);
  if (!natureza) return evento;
  if (!podeVer) {
    return { ...evento, descricao: t("extrato.neutro"), rotuloOrigem: t("extrato.neutroRotulo") };
  }
  const partes = DESCRICAO_SQL.exec(evento.descricao);
  const [, inicio, fim, observacao] = partes ?? [];
  let descricao = t(`tipos.${natureza}`);
  if (inicio) {
    descricao = fim ? t("extrato.rendimentoPeriodo", { inicio, fim }) : t("extrato.rendimentoDia", { dia: inicio });
  }
  return {
    ...evento,
    descricao: partes ? (observacao ? `${descricao}: ${observacao}` : descricao) : evento.descricao,
    rotuloOrigem: t("extrato.rotulo"),
    seloForaDoSaldo: t(
      natureza === "rendimento" ? "extrato.seloNaAplicacao" : natureza === "resgate" ? "extrato.seloJaEntrou" : "extrato.seloJaSaiu",
    ),
    movimentoEditavel: true,
  };
}

/** Uma linha de fn_aplicacoes_resumo. */
export interface LinhaResumoAplicacoes {
  /** Primeiro dia do mês (YYYY-MM-DD). */
  mes: string;
  aplicado: number;
  resgatado: number;
  rendimento_aplicado: number;
  rendimento_conta: number;
  retirado: number;
}

export interface MesAplicacoes {
  mes: string;
  aplicado: number;
  resgatado: number;
  /** Os dois destinos somados. */
  rendimento: number;
  saldoFim: number;
}

export interface ResumoAplicacoes {
  saldoAplicado: number;
  rendimentoAcumulado: number;
  /** Mais recente primeiro. Mês só com retirada não entra. */
  meses: MesAplicacoes[];
}

const centavos = (v: number) => Math.round(Number(v || 0) * 100);

export function montarResumoAplicacoes(linhas: LinhaResumoAplicacoes[]): ResumoAplicacoes {
  let saldo = 0;
  let rendimentoTotal = 0;
  const meses: MesAplicacoes[] = [];
  for (const l of [...linhas].sort((a, b) => a.mes.localeCompare(b.mes))) {
    const aplicado = centavos(l.aplicado);
    const resgatado = centavos(l.resgatado);
    const naAplicacao = centavos(l.rendimento_aplicado);
    const rendimento = naAplicacao + centavos(l.rendimento_conta);
    if (!aplicado && !resgatado && !rendimento) continue;
    saldo += aplicado - resgatado + naAplicacao;
    rendimentoTotal += rendimento;
    meses.push({
      mes: l.mes,
      aplicado: aplicado / 100,
      resgatado: resgatado / 100,
      rendimento: rendimento / 100,
      saldoFim: saldo / 100,
    });
  }
  return { saldoAplicado: saldo / 100, rendimentoAcumulado: rendimentoTotal / 100, meses: meses.reverse() };
}

/** Totais do período para o bloco dos relatórios. */
export interface TotaisMovimentos {
  rendimento: number;
  aplicado: number;
  resgatado: number;
  retirado: number;
}

/** null = nenhum movimento no período (o relatório fica igual ao de sempre). */
export function totalizarMovimentos(linhas: LinhaResumoAplicacoes[]): TotaisMovimentos | null {
  if (linhas.length === 0) return null;
  const soma = (f: (l: LinhaResumoAplicacoes) => number) => linhas.reduce((acc, l) => acc + centavos(f(l)), 0) / 100;
  return {
    rendimento: soma((l) => Number(l.rendimento_aplicado) + Number(l.rendimento_conta)),
    aplicado: soma((l) => l.aplicado),
    resgatado: soma((l) => l.resgatado),
    retirado: soma((l) => l.retirado),
  };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12" → 2026-12-01 a 2026-12-31, sem passar pelo fuso do aparelho. */
export function limitesDoMes(anoMes: string): { inicio: string; fim: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(anoMes);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const ultimo = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { inicio: `${anoMes}-01`, fim: `${anoMes}-${String(ultimo).padStart(2, "0")}` };
}

/** Período a que o rendimento se refere. null = incompleto ou invertido. */
export function periodoDoRendimento(p: {
  tipo: TipoPeriodo;
  dia: string;
  mes: string;
  inicio: string;
  fim: string;
}): { inicio: string; fim: string } | null {
  if (p.tipo === "mes") return limitesDoMes(p.mes);
  const inicio = p.tipo === "dia" ? p.dia : p.inicio;
  const fim = p.tipo === "dia" ? p.dia : p.fim;
  if (!ISO.test(inicio) || !ISO.test(fim) || inicio > fim) return null;
  return { inicio, fim };
}

/** Como reabrir na edição um período já gravado. */
export function tipoDoPeriodo(inicio: string | null, fim: string | null): TipoPeriodo {
  if (!inicio || !fim) return "mes";
  if (inicio === fim) return "dia";
  const mes = limitesDoMes(inicio.slice(0, 7));
  return mes?.inicio === inicio && mes.fim === fim ? "mes" : "periodo";
}

/** Dia do crédito sugerido: o fim do período, sem passar de hoje. */
export const dataSugerida = (fimPeriodo: string, hoje: string) => (fimPeriodo < hoje ? fimPeriodo : hoje);

/**
 * Resgate maior que o saldo aplicado (só avisa). `resgateOriginal`: na edição, o
 * valor já gravado volta para o saldo antes de comparar.
 */
export const resgateAcimaDoSaldo = (valor: number, saldoAplicado: number, resgateOriginal = 0) =>
  centavos(valor) > centavos(saldoAplicado) + centavos(resgateOriginal);

/** Colunas novas da tabela. Lançamento manual e balanço nunca as enviam. */
export interface CamposMovimento {
  natureza: NaturezaMovimento;
  periodo_inicio: string | null;
  periodo_fim: string | null;
}

/** Movimento pronto para gravar. */
export interface MovimentoDono {
  natureza: NaturezaMovimento;
  valor: number;
  /** Dia em que o dinheiro se moveu (YYYY-MM-DD, Brasília). */
  data: string;
  motivo: string;
  contaNoSaldo: boolean;
  periodo: { inicio: string; fim: string } | null;
}

export const camposDoMovimento = (m: Pick<MovimentoDono, "natureza" | "periodo">): CamposMovimento => ({
  natureza: m.natureza,
  periodo_inicio: m.natureza === "rendimento" ? m.periodo?.inicio ?? null : null,
  periodo_fim: m.natureza === "rendimento" ? m.periodo?.fim ?? null : null,
});

/** O que o formulário tem, ou null enquanto falta alguma coisa. */
export function montarMovimento(f: {
  natureza: NaturezaMovimento;
  valor: number;
  data: string;
  motivo: string;
  jaNoSaldo: boolean;
  destino: DestinoRendimento | null;
  periodo: { inicio: string; fim: string } | null;
}): MovimentoDono | null {
  if (!(f.valor > 0) || !ISO.test(f.data)) return null;
  const rendimento = f.natureza === "rendimento";
  if (rendimento && (!f.destino || !f.periodo)) return null;
  return {
    natureza: f.natureza,
    valor: f.valor,
    data: f.data,
    motivo: f.motivo.trim(),
    contaNoSaldo: rendimento ? f.destino === "conta" : !f.jaNoSaldo,
    periodo: rendimento ? f.periodo : null,
  };
}
