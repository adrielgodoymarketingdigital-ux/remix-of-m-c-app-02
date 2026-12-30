import type { ReactNode } from "react";
import { ComVerificacaoPlano } from "@/components/auth/ComVerificacaoPlano";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";

/**
 * Plano para o dono; o funcionário já foi conferido pelo ComVerificacaoFuncionario
 * da rota. O ComVerificacaoPlano, para funcionário, exige a permissão do MÓDULO DO
 * PLANO ("vendas"), que quem só tem o Relatório do dia não tem.
 */
export function PlanoSoDoDono({ modulo, children }: { modulo: "vendas"; children: ReactNode }) {
  const { isFuncionario } = useFuncionarioPermissoes();
  return isFuncionario ? <>{children}</> : <ComVerificacaoPlano modulo={modulo}>{children}</ComVerificacaoPlano>;
}
