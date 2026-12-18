import { useCallback, useEffect, useRef, useState } from "react";
import {
  gravarSecoesRecolhidas,
  lerSecoesRecolhidas,
  type TelaOS,
} from "@/lib/ordemServico/secoesRecolhiveisOS";

/**
 * Quais seções do cadastro de OS estão recolhidas. A escolha do usuário fica
 * guardada no aparelho (separada por tela) e é relida a cada abertura do
 * diálogo; sem localStorage, tudo funciona sem lembrar. Abrir uma seção por
 * causa de um erro de validação não muda o que ficou guardado.
 */
export function useSecoesRecolhidasOS(tela: TelaOS, dialogoAberto: boolean) {
  // O que o usuário escolheu (vai para o aparelho).
  const lembradasRef = useRef<Set<string>>(new Set());
  // Seções em que o usuário clicou desde que o diálogo abriu.
  const tocadasRef = useRef<Set<string>>(new Set());
  // O que está recolhido agora na tela.
  const [recolhidas, setRecolhidas] = useState<ReadonlySet<string>>(() => {
    const lidas = new Set(lerSecoesRecolhidas(tela));
    lembradasRef.current = new Set(lidas);
    return lidas;
  });
  const recolhidasRef = useRef(recolhidas);
  recolhidasRef.current = recolhidas;

  useEffect(() => {
    if (!dialogoAberto) return;
    const lidas = lerSecoesRecolhidas(tela);
    lembradasRef.current = new Set(lidas);
    tocadasRef.current = new Set();
    setRecolhidas(new Set(lidas));
  }, [dialogoAberto, tela]);

  const estaAberta = useCallback((id: string) => !recolhidas.has(id), [recolhidas]);

  /** true se o usuário já abriu/recolheu esta seção desde que o diálogo abriu. */
  const foiTocada = useCallback((id: string) => tocadasRef.current.has(id), []);

  /** Clique no cabeçalho: muda a seção e lembra a escolha. */
  const definirAberta = useCallback(
    (id: string, aberta: boolean) => {
      tocadasRef.current.add(id);
      if (aberta) lembradasRef.current.delete(id);
      else lembradasRef.current.add(id);
      gravarSecoesRecolhidas(tela, lembradasRef.current);
      setRecolhidas((atual) => {
        const nova = new Set(atual);
        if (aberta) nova.delete(id);
        else nova.add(id);
        return nova;
      });
    },
    [tela],
  );

  /**
   * Abre as seções (erro de validação) sem mudar a escolha guardada. Retorna
   * true se alguma estava recolhida. Para rolar até o campo logo em seguida,
   * chame dentro de flushSync.
   */
  const abrirSemLembrar = useCallback((ids: readonly string[]) => {
    const fechadas = ids.filter((id) => recolhidasRef.current.has(id));
    if (fechadas.length === 0) return false;
    setRecolhidas((atual) => {
      const nova = new Set(atual);
      fechadas.forEach((id) => nova.delete(id));
      return nova;
    });
    return true;
  }, []);

  return { estaAberta, foiTocada, definirAberta, abrirSemLembrar };
}
