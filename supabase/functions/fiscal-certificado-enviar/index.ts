import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarHandler } from "./enviarCertificado.ts";

// Envia o certificado A1 (.pfx + senha, multipart) da matriz ao emissor (Spedy,
// SÓ sandbox), com a chave da própria empresa. Arquivo e senha ficam só em memória:
// nada é gravado nem logado. Grava só certificado_validade e certificado_status.
// verify_jwt = true; user_id do token; admin ou dono liberado (produção só admin); só matriz; só homologação.
serve(criarHandler(dependenciasReais("FISCAL-CERTIFICADO-ENVIAR")));
