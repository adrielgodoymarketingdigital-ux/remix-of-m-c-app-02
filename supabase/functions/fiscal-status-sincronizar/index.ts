import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarHandler } from "./sincronizarStatus.ts";

// Lê no emissor o certificado da matriz e atualiza certificado_validade e
// certificado_status. Não emite nada e não grava nada no emissor.
// verify_jwt = true; user_id do token; admin ou dono liberado (produção só admin); só matriz. Homologação lê no
// sandbox; produção exige FISCAL_PRODUCAO_USER_IDS e lê na produção.
serve(criarHandler(dependenciasNfseReais("FISCAL-STATUS-SINCRONIZAR", { producao: true })));
