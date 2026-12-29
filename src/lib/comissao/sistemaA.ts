import type { ComissaoCargo, ComissaoEscopo, ComissaoTipo } from "../../types/funcionario.ts";

/**
 * Comissão geral do funcionário ("Sistema A": escopo/cargo), usada nas vendas
 * do PDV, nas OS de quem não tem "Comissão por Tipo de Serviço" e nos avulsos
 * (comissaoAvulsos.ts). Movida de useComissoes.ts sem mudar o cálculo.
 */

/** O que a comissão geral lê do cadastro do funcionário. */
export interface ConfigComissaoGeral {
  cargo: string | null;
  comissao_tipo: ComissaoTipo | null;
  comissao_valor: number;
  comissao_escopo: ComissaoEscopo | null;
  comissoes_por_cargo: Record<string, ComissaoCargo> | null;
}

function calcularComissaoEscopo(
  escopo: ComissaoEscopo | string,
  tipo: ComissaoTipo | string,
  valor: number,
  vendasProdutos: number,
  vendasDispositivos: number,
  totalServicos: number,
  qtdVendas: number,
  qtdOS: number,
): number {
  let base = 0;
  let quantidade = 0;

  switch (escopo) {
    case "vendas_produtos":
      base = vendasProdutos;
      quantidade = qtdVendas;
      break;
    case "vendas_dispositivos":
      base = vendasDispositivos;
      quantidade = qtdVendas;
      break;
    case "vendas_todos":
      base = vendasProdutos + vendasDispositivos;
      quantidade = qtdVendas;
      break;
    case "servicos_os":
      base = totalServicos;
      quantidade = qtdOS;
      break;
    case "tudo":
    default:
      base = vendasProdutos + vendasDispositivos + totalServicos;
      quantidade = qtdVendas + qtdOS;
      break;
  }

  if (tipo === "porcentagem") {
    return base * (valor / 100);
  }
  return quantidade * valor;
}

export interface DetalheComissao {
  cargo: string;
  comissao: number;
  base: number;
  escopo: ComissaoEscopo | string;
}

export interface ResultadoSistemaA {
  total: number;
  /** parte da comissão que incide só sobre vendas (serviços/OS zerados) */
  parteVendas: number;
  /** parte da comissão que incide só sobre serviços/OS (vendas zeradas) */
  parteOS: number;
  detalhes: DetalheComissao[];
}

/**
 * Sistema A (escopo/cargo). Devolve `total` e as duas metades `parteVendas` /
 * `parteOS` — obtidas zerando o outro lado. A separação é algebricamente
 * idêntica ao total: `(vP+vD+tS)×% = vP×% + vD×% + tS×%` e
 * `(qV+qOS)×fixo = qV×fixo + qOS×fixo`. A Fase 2 substitui a `parteOS` pelo
 * snapshot do Sistema B para quem tem "Comissão por Tipo de Serviço".
 */
export function calcularComissaoSistemaA(
  f: ConfigComissaoGeral,
  vendasProdutos: number,
  vendasDispositivos: number,
  totalServicos: number,
  qtdVendas: number,
  qtdOS: number,
): ResultadoSistemaA {
  const detalhes: DetalheComissao[] = [];

  const um = (
    escopo: ComissaoEscopo | string,
    tipo: ComissaoTipo | string,
    valor: number,
    vp: number, vd: number, ts: number, qv: number, qos: number,
  ) => calcularComissaoEscopo(escopo, tipo, valor, vp, vd, ts, qv, qos);

  // comissões por cargo (formato atual)
  if (f.comissoes_por_cargo && Object.keys(f.comissoes_por_cargo).length > 0) {
    let total = 0, parteVendas = 0, parteOS = 0;
    Object.entries(f.comissoes_por_cargo).forEach(([cargo, config]) => {
      if (!config.tipo || !config.valor) return;
      total += um(config.escopo, config.tipo, config.valor, vendasProdutos, vendasDispositivos, totalServicos, qtdVendas, qtdOS);
      parteVendas += um(config.escopo, config.tipo, config.valor, vendasProdutos, vendasDispositivos, 0, qtdVendas, 0);
      parteOS += um(config.escopo, config.tipo, config.valor, 0, 0, totalServicos, 0, qtdOS);
      detalhes.push({ cargo, comissao: um(config.escopo, config.tipo, config.valor, vendasProdutos, vendasDispositivos, totalServicos, qtdVendas, qtdOS), base: config.valor, escopo: config.escopo });
    });
    return { total, parteVendas, parteOS, detalhes };
  }

  // legado: comissão única
  if (!f.comissao_tipo || !f.comissao_valor) {
    return { total: 0, parteVendas: 0, parteOS: 0, detalhes: [] };
  }
  const escopo = f.comissao_escopo || "tudo";
  const total = um(escopo, f.comissao_tipo, f.comissao_valor, vendasProdutos, vendasDispositivos, totalServicos, qtdVendas, qtdOS);
  const parteVendas = um(escopo, f.comissao_tipo, f.comissao_valor, vendasProdutos, vendasDispositivos, 0, qtdVendas, 0);
  const parteOS = um(escopo, f.comissao_tipo, f.comissao_valor, 0, 0, totalServicos, 0, qtdOS);
  detalhes.push({ cargo: f.cargo?.split(",")[0]?.trim() || "Geral", comissao: total, base: f.comissao_valor, escopo });
  return { total, parteVendas, parteOS, detalhes };
}
