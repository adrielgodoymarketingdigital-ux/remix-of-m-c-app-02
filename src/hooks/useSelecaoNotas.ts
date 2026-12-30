import { useState } from "react";
import { useEmpresa } from "@/contexts/EmpresaContext";
import type { NotaEntrada, NotaSaida } from "@/lib/fiscal/listaNotas";
import { type Selecao, selecoesDaLoja, selecoesVazias } from "@/lib/fiscal/selecaoNotas";

export interface SelecaoDaAba<T> {
  selecao: Selecao<T>;
  onSelecao: (nova: Selecao<T>) => void;
}

/**
 * Notas marcadas em cada aba. Fica na página, e não na aba, porque trocar de aba desmonta a lista.
 * Só memória: nenhuma leitura no banco. Trocar de loja/filial zera as duas.
 */
export function useSelecaoNotas(): { saida: SelecaoDaAba<NotaSaida>; entrada: SelecaoDaAba<NotaEntrada> } {
  const { empresaAtiva, matrizId, userIdAtivo } = useEmpresa();
  const loja = `${userIdAtivo ?? ""}|${!empresaAtiva || empresaAtiva === matrizId ? "matriz" : empresaAtiva}`;
  const [guardadas, setGuardadas] = useState(() => selecoesVazias(loja));
  const atuais = selecoesDaLoja(guardadas, loja);
  // No próprio render: a seleção da loja anterior não chega a aparecer, e não volta se a pessoa voltar.
  if (atuais !== guardadas) setGuardadas(atuais);
  return {
    saida: { selecao: atuais.saida, onSelecao: (saida) => setGuardadas((s) => ({ ...selecoesDaLoja(s, loja), saida })) },
    entrada: { selecao: atuais.entrada, onSelecao: (entrada) => setGuardadas((s) => ({ ...selecoesDaLoja(s, loja), entrada })) },
  };
}
