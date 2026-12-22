// Cliente Supabase falso (nenhum teste daqui chama o banco).
const q: Record<string, unknown> = {};
const fim = () => Promise.resolve({ data: null, error: null });
for (const m of ["select", "insert", "update", "eq", "is", "in", "order", "limit"]) q[m] = () => q;
q.single = fim;
q.maybeSingle = fim;
q.then = (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) => fim().then(ok, erro);
export const supabase = {
  from: () => q,
  rpc: fim,
  auth: { getSession: async () => ({ data: { session: null } }), refreshSession: async () => ({ data: { session: null }, error: null }) },
};
