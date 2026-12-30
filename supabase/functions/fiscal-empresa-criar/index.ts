import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { comAvisoCapacidade } from "../_shared/fiscal/avisosAdmin.ts";
import { avisosReais } from "../_shared/fiscal/avisosAdminReais.ts";
import { configurarNfseSandbox } from "../_shared/fiscal/configurarNfse.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarHandler } from "./criarEmpresa.ts";

// Conecta a matriz ao emissor (Spedy, SÓ sandbox): cria a empresa com a chave da
// titular e guarda a chave da empresa cifrada em fiscal_segredos.
//   - verify_jwt = true (config.toml) e user_id sempre do token; admin ou dono liberado (autenticarDonoLiberado).
//   - Só matriz (empresa_id nulo) e só homologação (recusa outro ambiente).
//   - Idempotente: com spedy_company_id já gravado, não cria outra.
// Fluxo e ordem de gravação: criarEmpresa.ts.
//   - Dono de loja: depois de conectar, deixa a NFS-e do sandbox em homologação + Emissor Nacional.
//   - Vagas de teste da Spedy cheias (fiscal_vaga_homologacao_livre): o dono é avisado antes de criar.
const NOME = "FISCAL-EMPRESA-CRIAR";
const deps = dependenciasReais(NOME);
const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false },
});
serve(comAvisoCapacidade(criarHandler({
  ...deps,
  vagaLivre: async () => {
    const { data, error } = await supabase.rpc("fiscal_vaga_homologacao_livre");
    if (error || typeof data !== "boolean") throw new Error("fiscal_vaga_homologacao_livre indisponível");
    return data;
  },
  configurarNfse: (empresaId) =>
    configurarNfseSandbox({ fetch: (...a) => fetch(...a), chaveTitular: deps.chaveTitular(), titularId: deps.titularId() }, empresaId),
}), avisosReais(NOME)));
