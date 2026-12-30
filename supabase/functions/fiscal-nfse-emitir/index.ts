import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { comAvisoCapacidade } from "../_shared/fiscal/avisosAdmin.ts";
import { avisosReais } from "../_shared/fiscal/avisosAdminReais.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarHandler } from "./emitirNfse.ts";

// Emite a NFS-e da MÃO DE OBRA de uma OS no emissor (Spedy).
//   - verify_jwt = true (config.toml); user_id do token; admin ou dono liberado (produção só admin); só matriz.
//   - Homologação (sandbox) como antes. Produção controlada: só user_id em
//     FISCAL_PRODUCAO_USER_IDS, com confirmarNotaReal === true no corpo e os secrets
//     SPEDY_PROD_API_KEY / SPEDY_PROD_TITULAR_ID; o ambiente da empresa no emissor
//     precisa bater com o do MecApp.
//   - Uma NFS-e ativa por OS; nunca reenvia nota autorizada nem resultado incerto.
// Fluxo e ordem das guardas: emitirNfse.ts.
// Depois de responder, avisa o admin se um limite da Spedy foi cruzado (avisosAdmin.ts).
const NOME = "FISCAL-NFSE-EMITIR";
serve(comAvisoCapacidade(criarHandler(dependenciasNfseReais(NOME, { producao: true })), avisosReais(NOME)));
