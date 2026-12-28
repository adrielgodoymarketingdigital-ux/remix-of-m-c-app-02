// Liga a autenticação fiscal (DependenciasAcesso, acesso.ts) ao Supabase real.
// Usado por dependenciasReais.ts, fiscal-config-salvar e fiscal-cidade-verificar;
// os testes injetam fakes.
//   - ehAdmin: RPC has_role(user_id, 'admin').
//   - acessoDono: RPC fiscal_acesso_dono(user_id) (só service_role; migration
//     20261228120000). Erro de leitura LANÇA (autenticarDonoLiberado recusa).
//   - ativacaoDesligada: secret FISCAL_ATIVACAO_DESLIGADA=1 (opcional).
import type { DependenciasAcesso, StatusDonoFiscal } from "./acesso.ts";
import { ativacaoDesligadaPorSecret } from "./acesso.ts";

interface ClienteRpc {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export function acessoReal(
  supabase: ClienteRpc,
  log: (passo: string, detalhes?: Record<string, unknown>) => void,
): Pick<DependenciasAcesso, "ehAdmin" | "acessoDono" | "ativacaoDesligada"> {
  return {
    ehAdmin: async (userId) => {
      const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
      if (error) log("has_role falhou", { message: error.message });
      return data === true;
    },
    acessoDono: async (userId) => {
      const { data, error } = await supabase.rpc("fiscal_acesso_dono", { p_user_id: userId });
      if (error) {
        log("fiscal_acesso_dono falhou", { message: error.message });
        throw new Error("fiscal_acesso_dono indisponível");
      }
      return data as StatusDonoFiscal;
    },
    ativacaoDesligada: () => ativacaoDesligadaPorSecret(Deno.env.get("FISCAL_ATIVACAO_DESLIGADA")),
  };
}
