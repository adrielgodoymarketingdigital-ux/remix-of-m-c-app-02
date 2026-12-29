/** Dias de calendário de Brasília, AAAA-MM-DD, os dois inclusos. */
export interface Periodo {
  inicio: string;
  fim: string;
}

/** Sem "ano" de propósito: as vendas vêm linha a linha, e um ano seria pesado demais. */
export const OPCOES_PERIODO = ["mesSelecionado", "mesAnterior", "ultimos7", "ultimos30", "ultimos90"] as const;
export type OpcaoPeriodo = (typeof OPCOES_PERIODO)[number];

const DIAS = { ultimos7: 7, ultimos30: 30, ultimos90: 90 } as const;
const iso = (ano: number, mes: number, dia: number) => new Date(Date.UTC(ano, mes, dia)).toISOString().slice(0, 10);

/**
 * `mes` = mês escolhido no Dashboard; "mês anterior" é o que vem antes dele.
 * Os "últimos N dias" incluem `hoje` (dataBrasiliaISO()).
 */
export function periodoDaOpcao(opcao: OpcaoPeriodo, mes: Periodo, hoje: string): Periodo {
  if (opcao === "mesSelecionado") return mes;
  if (opcao === "mesAnterior") {
    const [ano, m] = mes.inicio.split("-").map(Number);
    return { inicio: iso(ano, m - 2, 1), fim: iso(ano, m - 1, 0) };
  }
  const [ano, m, d] = hoje.split("-").map(Number);
  return { inicio: iso(ano, m - 1, d - (DIAS[opcao] - 1)), fim: hoje };
}
