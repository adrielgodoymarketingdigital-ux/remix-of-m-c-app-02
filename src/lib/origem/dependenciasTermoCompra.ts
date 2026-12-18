// Leituras REAIS (Supabase) usadas por reunirDadosTermoCompra no cadastro da compra.
// Separadas de termoCompraCadastro.ts para os testes Deno usarem falsos.
import { supabase } from "@/integrations/supabase/client";
import { buscarConfiguracaoLojaPorEmpresa } from "@/hooks/useConfiguracaoLoja";
import type { OrigemPessoa } from "@/types/origem";
import type { Dispositivo } from "@/types/dispositivo";
import type { ConfiguracaoLoja } from "@/types/configuracao-loja";

/** Vendedor do próprio usuário (mesmo filtro de useOrigemPessoas), ativo ou não. */
export async function buscarVendedorDaCompra(id: string): Promise<OrigemPessoa | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) throw new Error("Usuário não autenticado");
  const { data, error } = await supabase
    .from("origem_pessoas")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return (data as OrigemPessoa | null) ?? null;
}

/** Mesma leitura que a página já fazia para o aparelho fora da lista. */
export async function buscarAparelhoDaCompra(id: string): Promise<Dispositivo | null> {
  const { data, error } = await supabase.from("dispositivos").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as Dispositivo | null) ?? null;
}

/** A mesma configuração que useConfiguracaoLoja() (sem filial) carrega na página: a da matriz. */
export function buscarLojaDaCompra(): Promise<ConfiguracaoLoja | null> {
  return buscarConfiguracaoLojaPorEmpresa(null);
}
