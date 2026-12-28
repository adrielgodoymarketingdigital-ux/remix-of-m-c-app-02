import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarHandler } from "./consultarNfse.ts";

// Consulta no emissor (Spedy) o status de uma NFS-e da OS (polling), no ambiente
// GRAVADO NA NOTA: homologação no sandbox; produção na produção (só user_id em
// FISCAL_PRODUCAO_USER_IDS). Autorizada: guarda XML e PDF no bucket privado
// notas-fiscais. Rejeitada: motivo em português na nota, texto bruto só em
// notas_fiscais_eventos. verify_jwt = true; user_id do token; admin ou dono liberado (produção só admin); só matriz.
serve(criarHandler(dependenciasNfseReais("FISCAL-NFSE-CONSULTAR", { producao: true })));
