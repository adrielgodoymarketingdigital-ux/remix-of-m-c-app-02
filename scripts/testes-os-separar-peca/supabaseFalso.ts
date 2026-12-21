// Cliente Supabase falso para o teste de estoque: registra cada chamada.
// Substitui @/integrations/supabase/client no empacotamento (build.mjs).
export const chamadas: { tabela: string; op: string; dados?: unknown }[] = [];

function consulta(tabela: string) {
  let op = "select";
  let dados: unknown;
  const q = {
    select: () => q,
    insert: (d: unknown) => { op = "insert"; dados = d; return q; },
    update: (d: unknown) => { op = "update"; dados = d; return q; },
    eq: () => q, is: () => q, in: () => q, order: () => q,
    single: () => fim(),
    maybeSingle: () => fim(),
    then: (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) => fim().then(ok, erro),
  };
  const fim = () => {
    chamadas.push({ tabela, op, dados });
    if (tabela === "vendas" && op === "select") return Promise.resolve({ data: [], error: null });
    if (tabela === "vendas" && op === "insert") return Promise.resolve({ data: { id: "venda-1" }, error: null });
    if (op === "select") return Promise.resolve({ data: { quantidade: 10 }, error: null });
    return Promise.resolve({ data: null, error: null });
  };
  return q;
}

export const supabase = { from: (tabela: string) => consulta(tabela) };
