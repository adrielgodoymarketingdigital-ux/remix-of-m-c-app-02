// Supabase falso e programável. cenario.tabela(nome, filtros) devolve
// { data, error } ou lança; cenario.sessao controla getSession/refreshSession.
export const cenario = {
  sessao: { user: { id: "dono" } },
  refreshSessao: null,          // sessão devolvida por refreshSession (null = falha)
  chamadasRefresh: 0,
  tabela: async () => ({ data: [], error: null }),
  consultas: [],
};
function construtor(nome) {
  const filtros = { tabela: nome };
  const q = {
    select() { return q; },
    eq(c, v) { filtros[c] = v; return q; },
    is() { return q; },
    or(f) { filtros.or = f; return q; },
    order() { return q; },
    range(a, b) { filtros.range = [a, b]; return q; },
    then(res, rej) {
      cenario.consultas.push({ ...filtros });
      return Promise.resolve().then(() => cenario.tabela(nome, filtros)).then(res, rej);
    },
  };
  return q;
}
export const supabase = {
  auth: {
    getSession: async () => ({ data: { session: cenario.sessao } }),
    refreshSession: async () => {
      cenario.chamadasRefresh++;
      const s = cenario.refreshSessao;
      if (s) cenario.sessao = s;
      return { data: { session: s }, error: s ? null : { message: "Auth session missing" } };
    },
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
  from: (nome) => construtor(nome),
  channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  removeChannel() {},
  rpc: async () => ({ data: null, error: null }),
};
