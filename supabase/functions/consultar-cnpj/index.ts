import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { criarHandler } from "./consultar.ts";

// Consulta pública de CNPJ (BrasilAPI, reserva CNPJ.ws) para preencher Dados da
// loja e a tela Fiscal. verify_jwt = true (config.toml); qualquer usuário logado.
// Só leitura: não grava nada. Não registra CNPJ, nome nem a resposta da fonte.

const log = (passo: string, detalhes?: Record<string, unknown>) =>
  console.log(`[CONSULTAR-CNPJ] ${passo}${detalhes ? ` - ${JSON.stringify(detalhes)}` : ""}`);

const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
  auth: { persistSession: false },
});

serve(criarHandler({
  usuarioDoToken: async (token) => {
    const { data, error } = await supabase.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  },
  fetch: (input, init) => fetch(input, init),
  log,
}));
