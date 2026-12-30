// Liga as Edge Functions de NFS-e (fase 4) aos clientes reais. Reaproveita
// dependenciasReais() SEM alterá-la (outra branch mexe nela) e acrescenta o
// provedor de NFS-e (Spedy sandbox) e o Storage (bucket privado notas-fiscais).
// Secrets: os mesmos da etapa 3. SPEDY_SANDBOX_API_KEY (chave TITULAR, via
// chaveTitular) lê GET /companies/{id}/settings; FISCAL_CIPHER_KEY abre a chave
// da empresa, usada na emissão e na consulta da nota.
//
// Produção controlada: SÓ quando quem chama pede { producao: true }:
// fiscal-nfse-emitir e fiscal-nfse-consultar (emissão/consulta) e
// fiscal-nfse-info e fiscal-status-sincronizar (só leitura). Secrets (nomes exatos; valores nunca
// no código nem no log):
//   SPEDY_PROD_API_KEY        chave da empresa TITULAR na produção da Spedy
//   SPEDY_PROD_TITULAR_ID     id dessa empresa na produção
//   FISCAL_PRODUCAO_USER_IDS  user_ids liberados, separados por vírgula
// Ausente/vazio = produção bloqueada (as travas ficam em nfseAcesso.ts).
//   FISCAL_PRODUCAO_DESLIGADA opcional; qualquer valor diferente de vazio ou "0" é o
//                             FREIO: nenhum dono emite nota real (admin continua)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { copiasReais } from "./copiaNotasReal.ts";
import { dependenciasReais } from "./dependenciasReais.ts";
import type { DependenciasNfse } from "./nfseAcesso.ts";
import { freioProducaoLigado } from "./producaoLoja.ts";
import { criarSpedyLeituraEmpresa, criarSpedyNfse } from "./spedyNfse.ts";

export const BUCKET_NOTAS = "notas-fiscais";

export function dependenciasNfseReais(nome: string, opcoes: { producao?: boolean } = {}): DependenciasNfse {
  const base = dependenciasReais(nome);
  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false },
  });
  return {
    ...base,
    nfse: criarSpedyNfse({ fetch: (...a) => fetch(...a), ambiente: "homologacao" }),
    producao: opcoes.producao
      ? {
        nfse: criarSpedyNfse({ fetch: (...a) => fetch(...a), ambiente: "producao" }),
        chaveTitular: () => Deno.env.get("SPEDY_PROD_API_KEY") ?? "",
        titularId: () => Deno.env.get("SPEDY_PROD_TITULAR_ID") ?? "",
        usuariosLiberados: () => Deno.env.get("FISCAL_PRODUCAO_USER_IDS") ?? "",
        empresa: criarSpedyLeituraEmpresa({ fetch: (...a) => fetch(...a), ambiente: "producao" }),
        // Travas do dono (D3). Migration ainda não aplicada ou RPC fora = recusa.
        loja: {
          freioLigado: () => freioProducaoLigado(Deno.env.get("FISCAL_PRODUCAO_DESLIGADA")),
          situacao: async (userId) => {
            const { data, error } = await supabase.rpc("fiscal_producao_situacao", { p_user_id: userId });
            if (error || typeof data !== "string") throw new Error("fiscal_producao_situacao indisponível");
            return data;
          },
        },
      }
      : undefined,
    // Parte D (D6): uso/limite do mês (só para dono liberado, em fiscal-nfse-emitir).
    usoNotasMes: async (userId) => {
      const { data, error } = await supabase.rpc("fiscal_uso_e_limite_v2", { p_user_id: userId });
      if (error) throw new Error("fiscal_uso_e_limite_v2 indisponível");
      const linha = Array.isArray(data) ? data[0] : data;
      // limite null só vale com sem_limite = true: Number(null) daria 0 e bloquearia a loja.
      return { usadas: Number(linha?.usadas), limite: linha?.limite ?? null, semLimite: linha?.sem_limite === true };
    },
    lojaSemLimite: async (userId) => {
      const { data, error } = await supabase.rpc("fiscal_loja_sem_limite", { p_user_id: userId });
      if (error) throw new Error("fiscal_loja_sem_limite indisponível");
      return data === true;
    },
    origemLimite: async (userId) => {
      const { data, error } = await supabase.rpc("fiscal_limite_origem", { p_user_id: userId });
      if (error) throw new Error("fiscal_limite_origem indisponível");
      return String(data);
    },
    copias: copiasReais(supabase),
    armazenamento: {
      gravar: async (caminho, bytes, tipo) => {
        const { error } = await supabase.storage.from(BUCKET_NOTAS).upload(caminho, bytes, { contentType: tipo, upsert: true });
        if (error) throw new Error(`storage: ${error.message}`);
      },
    },
  };
}
