import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TipoItemFiscal } from "@/lib/fiscal/dadosFiscais";
import { perfilValeParaLoja } from "@/lib/fiscal/notaProdutosOS";

export interface PerfilTributarioOpcao {
  id: string;
  nome: string;
  descricao: string | null;
  tipo_item: string;
  uf: string | null;
  versao: number;
  /** Perfil da própria loja (fase 6); false = modelo global validado. */
  daLoja: boolean;
}

/**
 * Perfis que podem ser OFERECIDOS ao usuário: os da própria loja, ativos,
 * confirmados com o contador e completos (fase 6), e os modelos globais já
 * validados (validado_em). A regra é a mesma da emissão (perfilValeParaLoja).
 * Nunca pré-selecionar nem aplicar automaticamente. O filtro por dono fica aqui
 * também porque o RLS deixa o admin ver os perfis de todas as lojas.
 */
export function usePerfisTributariosValidados(tipos: TipoItemFiscal[], habilitado: boolean) {
  return useQuery({
    queryKey: ["fiscal-perfis-validados", [...tipos].sort().join(",")],
    enabled: habilitado,
    queryFn: async (): Promise<PerfilTributarioOpcao[]> => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];
      const { data, error } = await supabase
        .from("fiscal_perfis_tributarios")
        .select("id, nome, descricao, tipo_item, uf, versao, user_id, ativo, validado_em, confirmado_em, regime_tributario, cfop, csosn_cst, origem, pis_cofins, aliquota_credito_sn")
        .eq("ativo", true)
        .or(`user_id.is.null,user_id.eq.${user.id}`)
        .in("tipo_item", tipos)
        .order("nome");
      if (error) throw error;
      return (data ?? [])
        .filter((p) => perfilValeParaLoja(p, user.id))
        .map(({ id, nome, descricao, tipo_item, uf, versao, user_id }) => ({ id, nome, descricao, tipo_item, uf, versao, daLoja: !!user_id }))
        // Os da loja primeiro; dentro de cada grupo, por nome (a ordem que veio do banco).
        .sort((a, b) => Number(b.daLoja) - Number(a.daLoja));
    },
  });
}
