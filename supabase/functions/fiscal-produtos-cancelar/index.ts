import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasProdutosReais } from "../_shared/fiscal/produtosDependenciasReais.ts";
import { criarHandler } from "./cancelarProdutos.ts";

// Pede à Sefaz, pelo emissor, o cancelamento de uma nota de produtos (NFC-e/NF-e) do
// próprio dono, no ambiente gravado na nota. "cancelada" só com a confirmação do emissor.
// verify_jwt = true; user_id do token.
serve(criarHandler(dependenciasProdutosReais("FISCAL-PRODUTOS-CANCELAR")));
