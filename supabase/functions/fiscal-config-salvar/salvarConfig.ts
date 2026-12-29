// Fluxo de fiscal-config-salvar, com as dependências injetadas (token -> usuário,
// has_role, liberação, banco) para os testes simularem cada caso sem rede (salvarConfig.test.ts).
// index.ts só liga isto aos clientes reais do Supabase.
import { corsHeaders } from "../_shared/cors.ts";
import { autenticarDonoLiberado, type DependenciasAcesso, RespostaPronta } from "../_shared/fiscal/acesso.ts";
import { validarCorpo } from "./validarCorpo.ts";

/** Quem chama: admin do MecApp ou dono liberado (autenticarDonoLiberado). */
export interface Dependencias extends DependenciasAcesso {
  /** Cliente service role (ou o bancoFake dos testes). */
  // deno-lint-ignore no-explicit-any
  db: { from: (tabela: string) => any };
  novoId?: () => string;
}

/** Em produção o dono só muda estes; o resto é do suporte/admin (D3, decisão 3). pdv_ao_fechar é só a tela do PDV. */
export const CAMPOS_DONO_EM_PRODUCAO: readonly string[] = ["nfse_aliquota_simples", "nfse_atividade_simples", "pdv_ao_fechar"];

export const MSG_SALVAR = {
  soSimples: "Em produção, você pode mudar só a alíquota e a atividade do Simples Nacional. Para o resto, fale com o suporte.",
} as const;

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Só na criação da config: toda loja nasce em homologação e desativada. Numa
// config que já existe, ambiente, ativo e spedy_company_id NUNCA são tocados por
// aqui (produção é ligada à mão, por SQL; salvar a tela não pode desfazer isso).
// validarCorpo já recusa esses campos no corpo; o UPDATE leva só os validados.
const INICIAIS = { ambiente: "homologacao", ativo: false } as const;

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const novoId = deps.novoId ?? (() => crypto.randomUUID());

  const lerMatriz = async (userId: string) =>
    await deps.db.from("fiscal_config").select("*").eq("user_id", userId).is("empresa_id", null).maybeSingle();

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

    try {
      // user_id SEMPRE do token, nunca do corpo. Admin, ou dono liberado (nunca funcionário/gerente).
      const { userId, papel } = await autenticarDonoLiberado(req, deps);

      let corpo: unknown;
      try {
        corpo = await req.json();
      } catch {
        return json({ error: "Corpo inválido: envie um objeto JSON." }, 400);
      }
      const validacao = validarCorpo(corpo);
      if (!validacao.ok) return json({ error: validacao.erro }, 400);

      // Upsert em (user_id, empresa_id nulo): o índice único usa COALESCE(empresa_id, ...),
      // que o on_conflict do PostgREST não alcança — então lê, e atualiza ou insere.
      const existente = await lerMatriz(userId);
      if (existente.error) throw new Error(existente.error.message);

      let id: string;
      if (existente.data) {
        // Um campo a mais recusa a chamada INTEIRA (nada é gravado pela metade).
        const campos = Object.keys(validacao.dados);
        if (papel !== "admin" && existente.data.ambiente !== "homologacao" &&
          (campos.length === 0 || campos.some((c) => !CAMPOS_DONO_EM_PRODUCAO.includes(c)))) {
          return json({ error: MSG_SALVAR.soSimples, motivo: "producao_manual" }, 403);
        }
        id = existente.data.id;
        const up = await deps.db.from("fiscal_config").update({ ...validacao.dados }).eq("id", id);
        if (up.error) throw new Error(up.error.message);
      } else {
        id = novoId();
        const ins = await deps.db.from("fiscal_config")
          .insert({ id, user_id: userId, empresa_id: null, ...validacao.dados, ...INICIAIS });
        if (ins.error) {
          // Duas abas salvando ao mesmo tempo: o índice único barrou a segunda; atualiza a que entrou.
          if (ins.error.code !== "23505") throw new Error(ins.error.message);
          const corrida = await lerMatriz(userId);
          if (corrida.error || !corrida.data) throw new Error(corrida.error?.message ?? ins.error.message);
          id = corrida.data.id;
          // A linha que entrou já nasceu com os valores iniciais: só os campos validados.
          const up = await deps.db.from("fiscal_config").update({ ...validacao.dados }).eq("id", id);
          if (up.error) throw new Error(up.error.message);
        }
      }

      const salvo = await deps.db.from("fiscal_config").select("*").eq("id", id).maybeSingle();
      if (salvo.error || !salvo.data) throw new Error(salvo.error?.message ?? "Configuração não encontrada após salvar");
      log("salvo", { userId, id, campos: Object.keys(validacao.dados) });
      return json({ config: salvo.data });
    } catch (err) {
      if (err instanceof RespostaPronta) return err.resposta;
      log("erro", { message: err instanceof Error ? err.message : String(err) });
      return json({ error: "Não foi possível salvar a configuração fiscal." }, 500);
    }
  };
}
