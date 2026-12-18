import { createContext, useContext } from "react";

/** Estado de uma seção recolhível do cadastro de OS (ver SecaoRecolhivel.tsx). */
export interface EstadoSecaoRecolhivel {
  aberta: boolean;
  resumo?: string | null;
}

export const ContextoSecaoRecolhivel = createContext<EstadoSecaoRecolhivel | null>(null);

/** Estado da seção em volta; null fora de uma seção recolhível (ou dentro do conteúdo dela). */
export const useSecaoRecolhivel = () => useContext(ContextoSecaoRecolhivel);

/** Rola até o campo com erro dentro da seção (ou até o topo dela, sem o campo). */
export function rolarAteErroNaSecao(secao: Element | null, idCampo?: string | null) {
  if (!secao) return;
  const campo = idCampo ? secao.querySelector(`#${CSS.escape(idCampo)}`) : null;
  (campo ?? secao).scrollIntoView({ behavior: "smooth", block: campo ? "center" : "start" });
}
