import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasProdutosReais } from "../_shared/fiscal/produtosDependenciasReais.ts";
import { criarHandler } from "./consultarProdutos.ts";

// "Consultar situação" da nota de produtos (NFC-e/NF-e) da OS, no
// ambiente gravado na nota. Só lê no emissor. Autorizada:
// guarda XML e PDF no bucket privado notas-fiscais. verify_jwt = true; user_id do token;
// admin ou dono liberado; só nota do próprio usuário.
serve(criarHandler(dependenciasProdutosReais("FISCAL-PRODUTOS-CONSULTAR")));
