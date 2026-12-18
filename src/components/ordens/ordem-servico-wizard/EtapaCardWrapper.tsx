import { ReactNode } from "react";
import { SecaoRecolhivel } from "../SecaoRecolhivel";

interface EtapaCardWrapperProps {
  children: ReactNode;
  dataEtapa?: number;
  /** Etapa com botão Esconder/Mostrar no cabeçalho (ausente = sempre aberta). */
  recolhivel?: {
    id: string;
    aberta: boolean;
    onAbertaChange: (aberta: boolean) => void;
    resumo?: string | null;
  };
}

/** Envolve uma etapa do wizard em um card visualmente separado, usado no layout de rolagem única (PWA mobile). */
export function EtapaCardWrapper({ children, dataEtapa, recolhivel }: EtapaCardWrapperProps) {
  return (
    <div
      data-etapa={dataEtapa}
      className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm"
    >
      {recolhivel ? <SecaoRecolhivel {...recolhivel}>{children}</SecaoRecolhivel> : children}
    </div>
  );
}
