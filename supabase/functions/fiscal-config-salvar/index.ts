import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { acessoReal } from "../_shared/fiscal/acessoReal.ts";
import { criarHandler } from "./salvarConfig.ts";

// Grava a configuração fiscal da MATRIZ (fiscal_config com empresa_id nulo).
//   - verify_jwt = true (config.toml) e, aqui, user_id sempre do token.
//   - Admin (has_role) ou dono liberado (fiscal_acesso_dono), conferidos no servidor;
//     dono só altera config de homologação.
//   - Só os campos de validarCorpo.ts. Config nova nasce com ambiente = 'homologacao' e
//     ativo = false; numa existente, ambiente/ativo/spedy_company_id nunca mudam aqui.
//   - Service role: o navegador só tem SELECT em fiscal_config (RLS da etapa 1).
// Sem Spedy, certificado ou segredo nesta etapa.

const log = (passo: string, detalhes?: Record<string, unknown>) =>
  console.log(`[FISCAL-CONFIG-SALVAR] ${passo}${detalhes ? ` - ${JSON.stringify(detalhes)}` : ""}`);

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

serve(criarHandler({
  usuarioDoToken: async (token) => {
    const { data, error } = await supabase.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  },
  ...acessoReal(supabase, log),
  db: supabase,
  log,
}));
