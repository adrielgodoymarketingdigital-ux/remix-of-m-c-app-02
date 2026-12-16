import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarHandler } from "./sincronizarStatus.ts";

// Lê no emissor (Spedy, SÓ sandbox) o certificado da matriz e atualiza
// certificado_validade e certificado_status. Não emite nada.
// verify_jwt = true; user_id do token; só admin; só matriz; só homologação.
serve(criarHandler(dependenciasReais("FISCAL-STATUS-SINCRONIZAR")));
