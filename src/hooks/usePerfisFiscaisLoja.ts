import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { DadosPerfilFiscal, PerfilFiscal } from "@/lib/fiscal/perfilFiscalLoja";

const COLUNAS =
  "id, user_id, nome, descricao, ativo, validado_em, confirmado_em, regime_tributario, cfop, csosn_cst, origem, pis_cofins, aliquota_credito_sn, uf, tipo_item";

const idDoUsuario = async (): Promise<string> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("sem sessão");
  return user.id;
};

/**
 * Perfis fiscais da loja e modelos globais (fase 6). O filtro por dono fica aqui
 * também porque o RLS deixa o admin do MecApp ver os perfis de todas as lojas.
 * Quem grava data e autor da confirmação é o banco; não existe apagar, só desativar.
 */
export function usePerfisFiscaisLoja(habilitado: boolean) {
  const queryClient = useQueryClient();

  const consulta = useQuery({
    queryKey: ["fiscal-perfis-loja"],
    enabled: habilitado,
    queryFn: async (): Promise<{ modelos: PerfilFiscal[]; meus: PerfilFiscal[] }> => {
      const uid = await idDoUsuario();
      const { data, error } = await supabase
        .from("fiscal_perfis_tributarios")
        .select(COLUNAS)
        .eq("tipo_item", "produto")
        .or(`user_id.is.null,user_id.eq.${uid}`)
        .order("nome");
      if (error) throw error;
      const linhas: PerfilFiscal[] = data ?? [];
      return {
        modelos: linhas.filter((p) => !p.user_id && p.ativo),
        // Desativados por último.
        meus: linhas.filter((p) => p.user_id === uid).sort((a, b) => Number(b.ativo) - Number(a.ativo)),
      };
    },
  });

  const recarregar = () => {
    void queryClient.invalidateQueries({ queryKey: ["fiscal-perfis-loja"] });
    void queryClient.invalidateQueries({ queryKey: ["fiscal-perfis-validados"] });
    void queryClient.invalidateQueries({ queryKey: ["nota-produtos-os"] });
  };

  const salvar = useMutation({
    mutationFn: async ({ id, dados, confirmado }: { id: string | null; dados: DadosPerfilFiscal; confirmado: boolean }): Promise<void> => {
      const uid = await idDoUsuario();
      const linha = { ...dados, confirmado_em: confirmado ? new Date().toISOString() : null };
      const tabela = supabase.from("fiscal_perfis_tributarios");
      const { data, error } = id
        ? await tabela.update(linha).eq("id", id).eq("user_id", uid).select("id")
        : await tabela.insert({ ...linha, user_id: uid, tipo_item: "produto", ativo: true }).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("perfil não gravado");
    },
    onSettled: recarregar,
  });

  const definirAtivo = useMutation({
    mutationFn: async ({ id, ativo }: { id: string; ativo: boolean }): Promise<void> => {
      const uid = await idDoUsuario();
      const { data, error } = await supabase.from("fiscal_perfis_tributarios")
        .update({ ativo }).eq("id", id).eq("user_id", uid).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("perfil não gravado");
    },
    onSettled: recarregar,
  });

  return { consulta, salvar, definirAtivo };
}
