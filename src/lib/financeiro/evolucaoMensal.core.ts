import type { EvolucaoMensal } from "../../types/relatorio.ts";
import {
  deveContarSecundarioNoLucro,
  distribuirCustoParcelasGrupo,
  getValorFaturavelOS,
  getVendaDataCompetencia,
  getVendaReceitaLiquida,
  isPagamentoDuploSecundario,
  resolverCustoVendaParaLucro,
  type OrdemFaturavelLike,
} from "../vendasFinanceiras.ts";
import { mesBrasilia, vendaNoPeriodo, type DadosLucro, type PeriodoLucro, type VendaLucroLinha } from "./lucroPorItem.core.ts";

type ContaDoMes = { data: string; valor: number | string | null };

export interface ContasEvolucao {
  /** Contas a pagar pagas que são despesa operacional (ehDespesaOperacional). */
  operacionais: readonly ContaDoMes[];
  taxasCartao: readonly ContaDoMes[];
  /** Só as receitas lançadas à mão (sem OS e sem venda). */
  receitasManuais: readonly ContaDoMes[];
}

/** Receita, custo (com despesas e taxas) e lucro por mês de Brasília. */
export function montarEvolucaoMensal(dados: DadosLucro, contas: ContasEvolucao, periodo: PeriodoLucro): EvolucaoMensal[] {
  const meses = new Map<string, EvolucaoMensal>();
  const somar = (data: string | null | undefined, receita: number, custo: number) => {
    const mes = mesBrasilia(data);
    if (!mes) return;
    const atual = meses.get(mes) ?? { mes, receita: 0, custo: 0, lucro: 0 };
    atual.receita += receita;
    atual.custo += custo;
    meses.set(mes, atual);
  };

  for (const venda of distribuirCustoParcelasGrupo(dados.vendas) as VendaLucroLinha[]) {
    if (!vendaNoPeriodo(venda, periodo)) continue;
    // Item usado numa OS: o valor já está no total da OS.
    if (typeof venda.observacoes === "string" && venda.observacoes.includes("utilizado na OS")) continue;
    if (venda.peca_id) continue;
    // 2ª forma do pagamento duplo: só entra a parte a receber já recebida e com custo gravado.
    if (isPagamentoDuploSecundario(venda) && !deveContarSecundarioNoLucro(venda)) continue;

    // Sem custo salvo numa linha PARCIAL: fora do lucro até o custo ser confirmado.
    const custoReferencia =
      venda.tipo === "dispositivo" ? Number(venda.dispositivos?.custo || 0)
      : venda.tipo === "produto" ? Number(venda.produtos?.custo || 0)
      : 0;
    const { custo, naoConfirmado } = resolverCustoVendaParaLucro(venda, custoReferencia);
    if (naoConfirmado) {
      console.warn("[lucro] custo não confirmado — linha fora da evolução mensal:", {
        vendaId: venda.id,
        grupoVenda: venda.grupo_venda,
        total: venda.total,
      });
      continue;
    }
    somar(getVendaDataCompetencia(venda), getVendaReceitaLiquida(venda), custo);
  }

  // OS pela data de saída; sem ela, pela criação.
  for (const ordem of dados.ordens) {
    const avarias = ordem.avarias ?? {};
    const servicos = avarias.servicos_realizados || [];
    let custo = 0;
    if (servicos.length > 0) {
      custo += servicos.reduce((soma, s) => soma + Number(s.custo || 0), 0);
    } else if (Number(ordem.servico?.custo || 0) > 0) {
      custo += Number(ordem.servico?.custo);
    } else if (ordem.servico_id) {
      custo += Number(dados.servicos.find((s) => s.id === ordem.servico_id)?.custo || 0);
    }
    // Só o custo assumido pela loja; o repassado ao cliente não entra aqui.
    for (const c of avarias.custos_adicionais || []) if (c.valor > 0 && !c.repassar_cliente) custo += Number(c.valor);
    for (const p of avarias.produtos_utilizados || []) custo += Number(p.custo_unitario || 0) * (p.quantidade || 1);

    const receita = getValorFaturavelOS(ordem as OrdemFaturavelLike, dados.statusContaPorOS.get(ordem.numero_os ?? ""));
    somar(ordem.data_saida || ordem.created_at, receita, custo);
  }

  for (const sa of dados.servicosAvulsos) somar(sa.created_at, Number(sa.preco || 0), Number(sa.custo || 0));
  for (const va of dados.vendasAvulsas) somar(va.created_at, Number(va.valor || 0), 0);
  for (const c of contas.operacionais) somar(c.data, 0, Number(c.valor || 0));
  for (const c of contas.taxasCartao) somar(c.data, 0, Number(c.valor || 0));
  for (const c of contas.receitasManuais) somar(c.data, Number(c.valor || 0), 0);

  return [...meses.values()]
    .map((m) => ({ ...m, lucro: m.receita - m.custo }))
    .sort((a, b) => a.mes.localeCompare(b.mes));
}
