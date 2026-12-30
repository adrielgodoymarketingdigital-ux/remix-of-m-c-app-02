import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { ItemEstoque } from "@/types/produto";
import { bloqueiaCadastro, exigeDecisao, indexarIdentidades, procurarDuplicadas, type Duplicidade, type ItemIdentificavel } from "@/lib/produtos/identidadePeca";
import { DialogPecaDuplicada } from "@/components/produtos/PecaDuplicada";

/** Leitura de confirmação no banco (useProdutos.buscarCandidatosDuplicados). */
export type BuscarCandidatos = (nome: string, codigos: string[]) => Promise<ItemEstoque[]>;

interface Pendente {
  duplicidades: Duplicidade<ItemEstoque>[];
  bloqueada: boolean;
  responder: (seguir: boolean) => void;
}

export interface OpcoesConferencia {
  /** Edição: avisa, mas nunca impede (o duplicado pode ser antigo). */
  editando?: boolean;
  /** Nome para a leitura no banco; ausente = o do primeiro item. */
  nomeParaBanco?: string;
}

/**
 * "Esta peça já existe?" antes de cadastrar. `conferir` devolve true se pode gravar: nada
 * parecido, ou a pessoa confirmou que é outra peça. Nunca altera nem mescla cadastro.
 */
export function useConferirDuplicidade({ itens, buscarCandidatos, onUsarExistente, rotuloUsar }: {
  itens: readonly ItemEstoque[];
  buscarCandidatos?: BuscarCandidatos;
  /** Ausente: o diálogo só oferece voltar ou confirmar que é outra. */
  onUsarExistente?: (item: ItemEstoque) => void;
  rotuloUsar?: string;
}): { indice: ReturnType<typeof indexarIdentidades<ItemEstoque>>; conferir: (alvos: ItemIdentificavel[], opcoes?: OpcoesConferencia) => Promise<boolean>; dialogo: ReactNode } {
  const indice = useMemo(() => indexarIdentidades(itens), [itens]);
  const [pendente, setPendente] = useState<Pendente | null>(null);

  const conferir = useCallback(async (alvos: ItemIdentificavel[], { editando = false, nomeParaBanco }: OpcoesConferencia = {}) => {
    if (alvos.length === 0) return true;
    const codigos = alvos.flatMap((a) => [a.sku ?? "", a.codigo_barras ?? ""]);
    const doBanco = buscarCandidatos ? await buscarCandidatos(nomeParaBanco ?? alvos[0].nome, codigos) : [];
    const naTela = new Set(itens.map((i) => i.id));
    const completo = { entradas: [...indice.entradas, ...indexarIdentidades(doBanco.filter((i) => !naTela.has(i.id))).entradas] };
    const achadas = new Map<string, Duplicidade<ItemEstoque>>();
    for (const alvo of alvos) {
      for (const d of procurarDuplicadas(alvo, completo)) if (exigeDecisao(d) && !achadas.has(d.item.id)) achadas.set(d.item.id, d);
    }
    if (achadas.size === 0) return true;
    const duplicidades = [...achadas.values()];
    return new Promise<boolean>((responder) => {
      setPendente({ duplicidades, bloqueada: !editando && duplicidades.some(bloqueiaCadastro), responder });
    });
  }, [buscarCandidatos, indice, itens]);

  const responder = (seguir: boolean) => {
    pendente?.responder(seguir);
    setPendente(null);
  };

  const dialogo = pendente && (
    <DialogPecaDuplicada
      duplicidades={pendente.duplicidades}
      bloqueada={pendente.bloqueada}
      rotuloUsar={rotuloUsar}
      onUsar={onUsarExistente && ((item) => { responder(false); onUsarExistente(item); })}
      onEhOutra={() => responder(true)}
      onVoltar={() => responder(false)}
    />
  );
  return { indice, conferir, dialogo };
}
