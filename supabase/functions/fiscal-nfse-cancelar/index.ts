import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarHandler } from "./cancelarNfse.ts";

// Pede ao emissor (Spedy) o cancelamento de uma NFS-e AUTORIZADA da OS, no
// ambiente GRAVADO NA NOTA: homologação no sandbox; produção na produção (só
// user_id em FISCAL_PRODUCAO_USER_IDS). Assíncrono: a nota só vira 'cancelada'
// quando o emissor confirma (aqui ou em fiscal-nfse-consultar). verify_jwt = true;
// user_id do token; admin ou dono liberado (produção só admin); só matriz; corpo com confirmarCancelamento: true.
serve(criarHandler(dependenciasNfseReais("FISCAL-NFSE-CANCELAR", { producao: true })));
