// "Quanto falta entrar até o dia X": soma a lista recorrencia_falta_detalhes
// (que a admin-financeiro já devolve) só até a data escolhida.
// O dia de cada vencimento é o dia de Brasília, igual ao que o admin vê.

export interface ItemFaltaEntrar {
  user_id: string;
  data_vencimento: string;
  valor_mensal: number;
}

export interface ResultadoFaltaAte<T extends ItemFaltaEntrar> {
  total: number;
  quantidade: number;
  /** Vencimento antes de hoje: já deviam ter pago e seguem pendentes. */
  vencidos: number;
  itens: T[];
}

const FORMATO_DIA_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** "AAAA-MM-DD" do instante no fuso de Brasília. Data inválida → null. */
export function diaBrasilia(iso: string | Date): string | null {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return null;
  return FORMATO_DIA_BRASILIA.format(d);
}

/**
 * Soma quem vence até `diaLimite` ("AAAA-MM-DD", inclusive).
 * Sem dia limite, soma a lista toda. Vencimento sem data válida entra
 * (a função já o colocou como pendente deste mês).
 */
export function faltaEntrarAte<T extends ItemFaltaEntrar>(
  itens: T[],
  diaLimite: string | null,
  hoje: Date = new Date(),
): ResultadoFaltaAte<T> {
  const diaHoje = diaBrasilia(hoje);
  const filtrados = itens.filter((item) => {
    if (!diaLimite) return true;
    const dia = diaBrasilia(item.data_vencimento);
    return dia === null || dia <= diaLimite;
  });
  let total = 0;
  let vencidos = 0;
  for (const item of filtrados) {
    total += Number(item.valor_mensal) || 0;
    const dia = diaBrasilia(item.data_vencimento);
    if (dia !== null && diaHoje !== null && dia < diaHoje) vencidos++;
  }
  return {
    total: Math.round(total * 100) / 100,
    quantidade: filtrados.length,
    vencidos,
    itens: filtrados,
  };
}

/** Primeiro e último dia ("AAAA-MM-DD") do mês "AAAA-MM". */
export function limitesDoMes(mes: string): { primeiro: string; ultimo: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(mes);
  if (!m) return null;
  const ano = Number(m[1]);
  const mesNum = Number(m[2]);
  if (mesNum < 1 || mesNum > 12) return null;
  const ultimoDia = new Date(Date.UTC(ano, mesNum, 0)).getUTCDate();
  return {
    primeiro: `${m[1]}-${m[2]}-01`,
    ultimo: `${m[1]}-${m[2]}-${String(ultimoDia).padStart(2, "0")}`,
  };
}
