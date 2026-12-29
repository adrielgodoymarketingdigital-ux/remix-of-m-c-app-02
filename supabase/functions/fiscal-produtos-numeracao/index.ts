import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasProdutosReais } from "../_shared/fiscal/produtosDependenciasReais.ts";
import { criarHandler } from "./gravarNumeracao.ts";

// Grava no emissor, UMA única vez por modelo, a série e o próximo número da NFC-e ou da
// NF-e em PRODUÇÃO, informados pelo dono. Não emite nota. verify_jwt = true; user_id do
// token; só matriz; só com a nota de produtos em produção liberada para a loja.
serve(criarHandler(dependenciasProdutosReais("FISCAL-PRODUTOS-NUMERACAO")));
