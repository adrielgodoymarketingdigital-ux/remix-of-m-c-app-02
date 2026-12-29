import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasProdutosReais } from "../_shared/fiscal/produtosDependenciasReais.ts";
import { criarHandler } from "./salvarCsc.ts";

// Grava o CSC da NFC-e (ID + token) da matriz em fiscal_segredos, com o token cifrado
// (FISCAL_CIPHER_KEY), e envia à empresa no emissor. Homologação e produção têm colunas
// separadas. O token nunca volta, nunca é logado. verify_jwt = true; user_id do token;
// admin ou dono liberado; só matriz. Produção: só com a nota de produtos em produção
// liberada para a loja (e as demais travas da nota real).
serve(criarHandler(dependenciasProdutosReais("FISCAL-CSC-SALVAR")));
