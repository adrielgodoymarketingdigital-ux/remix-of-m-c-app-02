// Liga as Edge Functions fiscais da etapa 3 aos clientes reais (Supabase service
// role, Spedy sandbox, secrets). Só os index.ts importam isto; os testes injetam fakes.
//
// Secrets necessários (nomes exatos; valores nunca no código):
//   SPEDY_SANDBOX_API_KEY  chave da empresa TITULAR no sandbox da Spedy
//   SPEDY_SANDBOX_TITULAR_ID  id da empresa TITULAR no sandbox (modo titular)
//   FISCAL_CIPHER_KEY      32 bytes aleatórios em base64 (chave mestra AES-256-GCM)
//   FISCAL_ATIVACAO_DESLIGADA  opcional; "1" recusa todos os donos (o admin continua)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import type { DependenciasFiscais } from "./acesso.ts";
import { acessoReal } from "./acessoReal.ts";
import { importarChaveMestra } from "./cifra.ts";
import { criarSpedy } from "./spedy.ts";
import { tentativasSenhaReais } from "./tentativasSenha.ts";

export function dependenciasReais(nome: string): DependenciasFiscais {
  // Log sem corpo de requisição: só passo e detalhes escolhidos a dedo pelo fluxo.
  const log = (passo: string, detalhes?: Record<string, unknown>) =>
    console.log(`[${nome}] ${passo}${detalhes ? ` - ${JSON.stringify(detalhes)}` : ""}`);

  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false },
  });

  const chaveTitular = () => Deno.env.get("SPEDY_SANDBOX_API_KEY") ?? "";

  return {
    usuarioDoToken: async (token) => {
      const { data, error } = await supabase.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    // has_role, fiscal_acesso_dono e o secret FISCAL_ATIVACAO_DESLIGADA (Parte D).
    ...acessoReal(supabase, log),
    db: supabase,
    provedor: criarSpedy({ fetch: (...a) => fetch(...a), chaveTitular: chaveTitular(), log }),
    chaveMestra: () => importarChaveMestra(Deno.env.get("FISCAL_CIPHER_KEY")),
    chaveTitular,
    titularId: () => Deno.env.get("SPEDY_SANDBOX_TITULAR_ID") ?? "",
    tentativasSenha: tentativasSenhaReais(supabase),
    log,
  };
}
