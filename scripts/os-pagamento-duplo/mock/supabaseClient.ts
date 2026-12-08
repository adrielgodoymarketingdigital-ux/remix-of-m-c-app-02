// Cliente Supabase falso para os testes Deno de ajustarCaixasFechadosOS:
// `select` devolve os caixas de `estadoMock.caixas`; `update` só registra.
export interface CaixaMock {
  id: string;
  status: string;
  empresa_id: string | null;
  data_abertura: string;
  data_fechamento: string | null;
  total_dinheiro: number;
  total_pix: number;
  total_cartao: number;
  total_a_receber: number;
  total_servicos: number;
  total_vendas: number;
  saldo_final: number;
}

export const estadoMock: {
  caixas: CaixaMock[];
  updates: Array<{ id: string; valores: Record<string, number> }>;
} = { caixas: [], updates: [] };

function consulta() {
  const resultado = { data: estadoMock.caixas, error: null };
  const q = {
    select: () => q,
    eq: () => q,
    or: () => q,
    lte: () => q,
    gte: () => q,
    then: (ok: (r: typeof resultado) => unknown) => Promise.resolve(resultado).then(ok),
  };
  return q;
}

export const supabase = {
  from: (_tabela: string) => ({
    ...consulta(),
    update: (valores: Record<string, number>) => ({
      eq: (_col: string, id: string) => {
        estadoMock.updates.push({ id, valores });
        return Promise.resolve({ error: null });
      },
    }),
  }),
};
