import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { comAvisoCapacidade } from "../_shared/fiscal/avisosAdmin.ts";
import { avisosReais } from "../_shared/fiscal/avisosAdminReais.ts";
import { configurarNfseProducao } from "../_shared/fiscal/configurarNfseProducao.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarSpedyEmpresaProducao } from "../_shared/fiscal/spedyEmpresaProducao.ts";
import { criarHandler } from "./ativar.ts";
import { bancoAtivacaoReal } from "./banco.ts";

// Ativa a NOTA REAL (NFS-e) da loja do dono liberado, ou troca o certificado de loja já ativa.
//   - verify_jwt = true (config.toml); user_id do token; só o DONO, nunca o admin/titular; só matriz.
//   - Emissor: SÓ a URL de produção. Secrets SPEDY_PROD_API_KEY, SPEDY_PROD_TITULAR_ID e FISCAL_CIPHER_KEY.
//   - Certificado e senha só em memória. Nunca exclui empresa na Spedy.
// Fluxo, falhas e o procedimento da vaga incerta: ativar.ts.
const NOME = "FISCAL-PRODUCAO-ATIVAR";
const deps = dependenciasNfseReais(NOME, { producao: true });
const chaveTitular = () => (Deno.env.get("SPEDY_PROD_API_KEY") ?? "").trim();
const titularId = () => (Deno.env.get("SPEDY_PROD_TITULAR_ID") ?? "").trim();
const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false },
});
serve(comAvisoCapacidade(criarHandler({
  ...deps,
  // Troca o provedor e a titular do sandbox pelos de produção: nada do sandbox sobra aqui.
  provedor: criarSpedyEmpresaProducao({ fetch: (...a) => fetch(...a), chaveTitular: chaveTitular(), log: deps.log }),
  chaveTitular,
  titularId,
  banco: bancoAtivacaoReal(supabase),
  configurarNfse: (empresaId, numeracao) =>
    configurarNfseProducao({ fetch: (...a) => fetch(...a), chaveTitular: chaveTitular(), titularId: titularId() }, empresaId, numeracao),
}), avisosReais(NOME)));
