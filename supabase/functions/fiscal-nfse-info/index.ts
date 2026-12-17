import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasNfseReais } from "../_shared/fiscal/nfseDependenciasReais.ts";
import { criarHandler } from "./infoNfse.ts";

// Só leitura, para a seção "NFS-e (serviço)" da tela Fiscal: configurações de
// NFS-e da empresa no emissor (ambiente, método, série, próximo número) e os
// provedores do município. Não grava nada, nem no MecApp nem no emissor.
// verify_jwt = true; user_id do token; só admin; só matriz; só homologação.
serve(criarHandler(dependenciasNfseReais("FISCAL-NFSE-INFO")));
