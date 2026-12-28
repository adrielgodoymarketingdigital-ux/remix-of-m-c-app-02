import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarHandler } from "./salvarCsc.ts";

// Grava o CSC da NFC-e (ID + token) da matriz em fiscal_segredos, com o token
// cifrado (FISCAL_CIPHER_KEY). Não chama o emissor. O token nunca volta, nunca é
// logado. verify_jwt = true; user_id do token; só admin; só matriz.
// Produção: só user_id em FISCAL_PRODUCAO_USER_IDS (senão 403).
serve(criarHandler({
  ...dependenciasReais("FISCAL-CSC-SALVAR"),
  usuariosLiberados: () => Deno.env.get("FISCAL_PRODUCAO_USER_IDS") ?? "",
}));
