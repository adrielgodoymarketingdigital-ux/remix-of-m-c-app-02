import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasProdutosReais } from "../_shared/fiscal/produtosDependenciasReais.ts";
import { criarHandler } from "./emitirProdutos.ts";

// Emite a nota de PRODUTOS de uma OS (NFC-e ou NF-e, pelo documento do cliente) no
// SANDBOX do emissor. Produção: sempre recusada (etapa 5D). verify_jwt = true; user_id
// do token; admin ou dono liberado; só matriz. Fluxo e guardas: emitirProdutos.ts.
serve(criarHandler(dependenciasProdutosReais("FISCAL-PRODUTOS-EMITIR")));
