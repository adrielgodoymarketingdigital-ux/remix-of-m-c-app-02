import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarHandler } from "./aceitarTermos.ts";

// Grava o aceite dos termos de responsabilidade fiscal (fiscal_aceites), versão
// e texto de _shared/fiscal/termosFiscais.ts. verify_jwt = true; user_id do
// token; admin ou dono liberado (autenticarDonoLiberado). Não chama o emissor.
serve(criarHandler(dependenciasReais("FISCAL-TERMOS-ACEITAR")));
