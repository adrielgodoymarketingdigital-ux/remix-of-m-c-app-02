import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { comAvisoCapacidade } from "../_shared/fiscal/avisosAdmin.ts";
import { avisosReais } from "../_shared/fiscal/avisosAdminReais.ts";
import { dependenciasProdutosReais } from "../_shared/fiscal/produtosDependenciasReais.ts";
import { criarHandler } from "./emitirProdutos.ts";

// Emite a nota de PRODUTOS de uma OS (NFC-e ou NF-e, pelo documento do cliente).
// Homologação: sandbox do emissor. Produção (nota REAL): só com todas as travas da NFS-e
// real e a liberação própria da nota de produtos (Fiscal 8). verify_jwt = true; user_id
// do token; admin ou dono liberado; só matriz. Fluxo e guardas: emitirProdutos.ts.
// Depois de responder, avisa o admin se um limite da Spedy foi cruzado (avisosAdmin.ts).
const NOME = "FISCAL-PRODUTOS-EMITIR";
serve(comAvisoCapacidade(criarHandler(dependenciasProdutosReais(NOME)), avisosReais(NOME)));
