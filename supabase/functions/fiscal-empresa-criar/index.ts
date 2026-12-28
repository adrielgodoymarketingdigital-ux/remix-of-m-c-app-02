import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { dependenciasReais } from "../_shared/fiscal/dependenciasReais.ts";
import { criarHandler } from "./criarEmpresa.ts";

// Conecta a matriz ao emissor (Spedy, SÓ sandbox): cria a empresa com a chave da
// titular e guarda a chave da empresa cifrada em fiscal_segredos.
//   - verify_jwt = true (config.toml) e user_id sempre do token; admin ou dono liberado (autenticarDonoLiberado).
//   - Só matriz (empresa_id nulo) e só homologação (recusa outro ambiente).
//   - Idempotente: com spedy_company_id já gravado, não cria outra.
// Fluxo e ordem de gravação: criarEmpresa.ts.
serve(criarHandler(dependenciasReais("FISCAL-EMPRESA-CRIAR")));
