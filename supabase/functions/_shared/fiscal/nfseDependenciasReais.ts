// Liga as Edge Functions de NFS-e (fase 4) aos clientes reais. Reaproveita
// dependenciasReais() SEM alterá-la (outra branch mexe nela) e acrescenta o
// provedor de NFS-e (Spedy sandbox) e o Storage (bucket privado notas-fiscais).
// Secrets: os mesmos da etapa 3. SPEDY_SANDBOX_API_KEY (chave TITULAR, via
// chaveTitular) lê GET /companies/{id}/settings; FISCAL_CIPHER_KEY abre a chave
// da empresa, usada na emissão e na consulta da nota.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { dependenciasReais } from "./dependenciasReais.ts";
import type { DependenciasNfse } from "./nfseAcesso.ts";
import { criarSpedyNfse } from "./spedyNfse.ts";

export const BUCKET_NOTAS = "notas-fiscais";

export function dependenciasNfseReais(nome: string): DependenciasNfse {
  const base = dependenciasReais(nome);
  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false },
  });
  return {
    ...base,
    nfse: criarSpedyNfse({ fetch: (...a) => fetch(...a) }),
    armazenamento: {
      gravar: async (caminho, bytes, tipo) => {
        const { error } = await supabase.storage.from(BUCKET_NOTAS).upload(caminho, bytes, { contentType: tipo, upsert: true });
        if (error) throw new Error(`storage: ${error.message}`);
      },
    },
  };
}
