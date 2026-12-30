import { useAssinatura } from "@/hooks/useAssinatura";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";

/**
 * Mostra os atalhos do Relatório do dia: a mesma regra da rota. Funcionário, pela
 * permissão própria; dono e gerente, pelo plano (módulo "vendas", como Relatórios).
 */
export function usePodeVerRelatorioDoDia(): boolean {
  const { temAcessoModulo: planoTem, assinatura, carregando: carregandoAssinatura } = useAssinatura();
  const { isFuncionario, carregando, temAcessoModulo } = useFuncionarioPermissoes();
  if (carregando) return false;
  if (isFuncionario) return temAcessoModulo("relatorio_do_dia");
  return !(carregandoAssinatura && !assinatura) && planoTem("vendas");
}
