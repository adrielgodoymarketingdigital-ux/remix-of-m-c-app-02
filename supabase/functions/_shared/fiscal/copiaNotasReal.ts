// Cópia privada das notas no Supabase real (service role). Só dependências reais importam isto.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import type { ArmazenamentoCopias } from "./copiaNotas.ts";

export const BUCKET_COPIAS = "notas-fiscais-arquivos";

export function copiasReais(supabase: SupabaseClient): ArmazenamentoCopias {
  const bucket = () => supabase.storage.from(BUCKET_COPIAS);
  return {
    existentes: async (notaId) => {
      const { data, error } = await supabase.from("notas_fiscais_arquivos").select("tipo").eq("nota_id", notaId);
      if (error) throw new Error("notas_fiscais_arquivos indisponível");
      return (data ?? []).map((l: { tipo: string }) => l.tipo);
    },
    gravar: async (caminho, bytes, mime) => {
      const { error } = await bucket().upload(caminho, bytes, { contentType: mime, upsert: false });
      if (!error) return bytes;
      // Já existe um arquivo neste caminho: vale o guardado, nunca sobrescreve.
      const atual = await bucket().download(caminho);
      if (atual.error || !atual.data) throw new Error("cópia não gravada");
      return new Uint8Array(await atual.data.arrayBuffer());
    },
    registrar: async (linha) => {
      const { error } = await supabase.from("notas_fiscais_arquivos").insert(linha);
      if (error && error.code !== "23505") throw new Error("cópia não registrada");
    },
  };
}
