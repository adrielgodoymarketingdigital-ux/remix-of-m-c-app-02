import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useIdentidade } from "@/hooks/useResolvedUserId";
import { podeVerMovimentosDono } from "@/lib/financeiro/movimentosDono";

/** Painel "Aplicações", retiradas e bloco dos relatórios: só dono e admin (regra de tela). */
export function usePodeVerMovimentosDono(): boolean {
  const { isDonoLoja, isFuncionario, carregando } = useFuncionarioPermissoes();
  const { isGerenteFilial, carregando: identidadeCarregando } = useIdentidade();
  // O dono já pode: só pergunta se é admin quando faz diferença.
  const { data: isAdmin } = useIsAdminMecApp({ enabled: isFuncionario || isGerenteFilial });
  return podeVerMovimentosDono({
    carregando: carregando || identidadeCarregando,
    isDonoLoja,
    isGerenteFilial,
    isAdmin: isAdmin === true,
  });
}
