import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { avisosReais } from "../_shared/fiscal/avisosAdminReais.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarHandler } from "./pedir.ts";

// O dono pede para emitir nota REAL; quem decide é o admin, no painel Fiscal.
//   - verify_jwt = true (config.toml); user_id do token; só o DONO com acesso ao fiscal.
//   - Não chama o emissor e não ativa nada. Condições e ordem: pedir.ts.
const NOME = "FISCAL-PRODUCAO-PEDIR";
const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false },
});
serve(criarHandler({
  ...dependenciasReais(NOME),
  avisos: avisosReais(NOME),
  pedir: async (userId, tipos) => {
    const { data, error } = await supabase.rpc("fiscal_producao_pedir", { p_user_id: userId, p_tipos: tipos });
    if (error) throw new Error("fiscal_producao_pedir indisponível");
    return String((Array.isArray(data) ? data[0] : data)?.resultado ?? "");
  },
}));
