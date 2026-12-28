// Cliente Supabase falso dos testes de tela da 5B: nada de rede; registra chamadas.
export const chamadas: { tipo: string; nome: string; corpo?: unknown }[] = [];
const vazio = () => Promise.resolve({ data: null, error: null });
function consulta(nome: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "ilike", "order", "limit", "not"]) q[m] = () => q;
  q.maybeSingle = () => { chamadas.push({ tipo: "from", nome }); return vazio(); };
  q.then = (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) => { chamadas.push({ tipo: "from", nome }); return vazio().then(ok, erro); };
  return q;
}
export const supabase = {
  from: (nome: string) => consulta(nome),
  rpc: (nome: string, corpo?: unknown) => { chamadas.push({ tipo: "rpc", nome, corpo }); return vazio(); },
  functions: { invoke: (nome: string, o?: { body?: unknown }) => { chamadas.push({ tipo: "function", nome, corpo: o?.body }); return Promise.resolve({ data: { csc_configurado: true }, error: null }); } },
  auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
};
