import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarSpedyProdutos } from "../_shared/fiscal/spedyProdutos.ts";
import { criarHandler } from "./salvarCsc.ts";

// Grava o CSC da NFC-e (ID + token) da matriz em fiscal_segredos, com o token
// cifrado (FISCAL_CIPHER_KEY), e em homologação envia à empresa no sandbox do emissor.
// O token nunca volta, nunca é logado. verify_jwt = true; user_id do token; admin ou dono liberado; só matriz.
// Produção: só admin com user_id em FISCAL_PRODUCAO_USER_IDS (senão 403).
serve(criarHandler({
  ...dependenciasReais("FISCAL-CSC-SALVAR"),
  usuariosLiberados: () => Deno.env.get("FISCAL_PRODUCAO_USER_IDS") ?? "",
  produtos: criarSpedyProdutos({ fetch: (...a) => fetch(...a) }),
}));
