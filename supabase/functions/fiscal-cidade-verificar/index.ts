import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarSpedyNfse } from "../_shared/fiscal/spedyNfse.ts";
import { criarHandler } from "./verificarCidade.ts";

// Só leitura: diz se a cidade da loja é atendida pela NFS-e do MecApp (Emissor
// Nacional na PRODUÇÃO da Spedy) para o regime. Não emite nem grava nada.
//   - verify_jwt = true (config.toml); qualquer usuário autenticado (não exige
//     admin nem FISCAL_PRODUCAO_USER_IDS).
//   - Secret: SPEDY_PROD_API_KEY (vai só no X-Api-Key da consulta do município).
//     Ausente = status "indisponivel" (falha fechada). Valor nunca no log.
// Fluxo: verificarCidade.ts.
const base = dependenciasReais("FISCAL-CIDADE-VERIFICAR");

serve(criarHandler({
  usuarioDoToken: base.usuarioDoToken,
  db: base.db,
  log: base.log,
  nfseProducao: criarSpedyNfse({ fetch: (...a) => fetch(...a), ambiente: "producao" }),
  chaveProducao: () => Deno.env.get("SPEDY_PROD_API_KEY") ?? "",
}));
