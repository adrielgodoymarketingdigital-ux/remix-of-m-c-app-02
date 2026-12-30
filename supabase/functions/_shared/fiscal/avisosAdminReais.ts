// Liga os avisos ao admin ao Supabase real (RPC e Edge Function notify-admin).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import type { AlertaCapacidade, DependenciasAviso } from "./avisosAdmin.ts";

const ESPERA_MS = 10_000;

export function avisosReais(nome: string): DependenciasAviso {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabase = createClient(url, chave, { auth: { persistSession: false } });
  return {
    alertasNovos: async () => {
      const { data, error } = await supabase.rpc("fiscal_alertas_novos");
      if (error) throw new Error("fiscal_alertas_novos indisponível");
      return (data ?? []) as AlertaCapacidade[];
    },
    enviar: async (aviso) => {
      const r = await fetch(`${url}/functions/v1/notify-admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${chave}` },
        body: JSON.stringify(aviso),
        signal: AbortSignal.timeout(ESPERA_MS),
      });
      await r.body?.cancel();
      if (!r.ok) throw new Error("notify-admin recusou");
    },
    depois: (tarefa) => {
      const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      runtime?.waitUntil?.(tarefa);
    },
    log: (passo, detalhes) => console.log(`[${nome}] ${passo}${detalhes ? ` - ${JSON.stringify(detalhes)}` : ""}`),
  };
}
