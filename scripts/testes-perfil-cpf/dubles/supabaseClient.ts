// Dublê de @/integrations/supabase/client: as impressões não devem chamar o banco no render.
export const supabase = new Proxy({}, {
  get() {
    throw new Error("supabase não deve ser usado nestes testes");
  },
});
