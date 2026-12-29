// Dependências reais das funções da nota de produtos: fiscal-produtos-emitir, -consultar,
// -cancelar, -numeracao e fiscal-csc-salvar. Os mesmos secrets da NFS-e, em homologação e
// em produção; nenhum secret novo. Migration 20270105120000 não aplicada = produção recusada.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { dependenciasNfseReais } from "./nfseDependenciasReais.ts";
import type { DependenciasProdutos } from "./produtosAcesso.ts";
import type { ResultadoIniciar } from "./produtosProducao.ts";
import { criarSpedyProdutos } from "./spedyProdutos.ts";

export function dependenciasProdutosReais(nome: string): DependenciasProdutos {
  const { producao, ...base } = dependenciasNfseReais(nome, { producao: true });
  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false },
  });
  const rpc = async (funcao: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(funcao, args);
    if (error) throw new Error(`${funcao} indisponível`);
    return data;
  };
  return {
    ...base,
    produtos: criarSpedyProdutos({ fetch: (...a) => fetch(...a), ambiente: "homologacao" }),
    producao: producao && {
      ...producao,
      produtos: criarSpedyProdutos({ fetch: (...a) => fetch(...a), ambiente: "producao" }),
      decisaoProdutos: async (userId) => String(await rpc("fiscal_produtos_producao_decisao", { p_user_id: userId })),
      numeracao: {
        iniciar: async (configId, empresaId, modelo, operacao) => {
          const r = await rpc("fiscal_produtos_numeracao_iniciar", { p_config_id: configId, p_empresa: empresaId, p_modelo: modelo, p_operacao: operacao });
          const l = Array.isArray(r) ? r[0] : r;
          if (typeof l?.resultado !== "string") throw new Error("fiscal_produtos_numeracao_iniciar: resposta inesperada");
          return { resultado: l.resultado as ResultadoIniciar, token: l.token ?? null };
        },
        encerrar: async (configId, modelo, token, gravada) =>
          (await rpc("fiscal_produtos_numeracao_encerrar", {
            p_config_id: configId,
            p_modelo: modelo,
            p_token: token,
            p_serie: gravada?.serie ?? null,
            p_proximo: gravada?.proximoNumero ?? null,
          })) === true,
      },
    },
  };
}
