import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarHandler } from "./emitirNfse.ts";

// Emite a NFS-e da MÃO DE OBRA de uma OS no emissor (Spedy, SÓ sandbox/homologação).
//   - verify_jwt = true (config.toml); user_id do token; só admin; só matriz.
//   - Recusa se o ambiente (MecApp ou empresa no emissor) não for homologação.
//   - Uma NFS-e ativa por OS; nunca reenvia nota autorizada nem resultado incerto.
// Fluxo e ordem das guardas: emitirNfse.ts.
serve(criarHandler(dependenciasNfseReais("FISCAL-NFSE-EMITIR")));
