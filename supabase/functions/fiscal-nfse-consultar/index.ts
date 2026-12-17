import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarHandler } from "./consultarNfse.ts";

// Consulta no emissor (Spedy, SÓ sandbox) o status de uma NFS-e da OS (polling).
// Autorizada: guarda XML e PDF no bucket privado notas-fiscais. Rejeitada: motivo
// em português na nota, texto bruto só em notas_fiscais_eventos.
// verify_jwt = true; user_id do token; só admin; só matriz; só homologação.
serve(criarHandler(dependenciasNfseReais("FISCAL-NFSE-CONSULTAR")));
