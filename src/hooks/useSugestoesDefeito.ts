import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useIdentidade } from "@/hooks/useResolvedUserId";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import {
  CHAVES_SUGESTOES_PADRAO,
  interpretarLeitura,
  LEITURA_VAZIA,
  mesclarSugestoes,
  type ChipSugestao,
  type LeituraSugestoes,
  type SugestaoPadraoTexto,
} from "@/lib/ordemServico/sugestoesDefeito";

export const CHAVE_SUGESTOES_DEFEITO = "os-defeitos-sugeridos";

/**
 * Tabela ausente (front publicado antes da migration): na primeira resposta
 * "tabela não existe", para de consultar até recarregar a página.
 */
let tabelaAusenteNaSessao = false;

export interface PadraoNaLista extends SugestaoPadraoTexto {
  oculta: boolean;
}

/** Erro de gravação já traduzido em motivo (o diálogo mostra a mensagem). */
export class ErroSugestaoDefeito extends Error {
  constructor(public motivo: "duplicada" | "salvar") {
    super(motivo);
  }
}

const ehDuplicada = (erro: { code?: string | null } | null) => erro?.code === "23505";

/**
 * Sugestões de defeito da OS (tabela os_defeitos_sugeridos), lidas pelo id do DONO:
 * funcionário e gerente de filial usam as da loja (matriz e filiais, a mesma lista).
 * Só o dono gerencia. Sem a tabela, ou com erro de leitura, ficam só as padrão,
 * sem toast e sem "Gerenciar".
 */
export function useSugestoesDefeito() {
  const { t } = useTranslation("servicos");
  const queryClient = useQueryClient();
  const { userId, carregando: identidadeCarregando, isGerenteFilial } = useIdentidade();
  const { isFuncionario, carregando: permissoesCarregando } = useFuncionarioPermissoes();
  const identidadePronta = !identidadeCarregando && !permissoesCarregando && !!userId;
  const ehDono = identidadePronta && !isFuncionario && !isGerenteFilial;

  const consulta = useQuery({
    queryKey: [CHAVE_SUGESTOES_DEFEITO, userId],
    enabled: identidadePronta && !tabelaAusenteNaSessao,
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async (): Promise<LeituraSugestoes> => {
      const { data, error } = await supabase
        .from("os_defeitos_sugeridos")
        .select("id, texto, padrao_chave, created_at")
        .eq("user_id", userId as string)
        .order("created_at", { ascending: false })
        .limit(200);
      const leitura = interpretarLeitura(data, error);
      if (!leitura.tabelaDisponivel) tabelaAusenteNaSessao = true;
      return leitura;
    },
  });

  const leitura: LeituraSugestoes = tabelaAusenteNaSessao
    ? { ...LEITURA_VAZIA, tabelaDisponivel: false }
    : (consulta.data ?? LEITURA_VAZIA);

  const padroesTexto = useMemo<SugestaoPadraoTexto[]>(
    () => CHAVES_SUGESTOES_PADRAO.map((chave) => ({ chave, texto: t(`sugestoesDefeito.padrao.${chave}`) })),
    [t],
  );

  const chips = useMemo<ChipSugestao[]>(
    () => mesclarSugestoes(padroesTexto, leitura.proprias, leitura.ocultas),
    [padroesTexto, leitura.proprias, leitura.ocultas],
  );

  const padroes = useMemo<PadraoNaLista[]>(() => {
    const ocultas = new Set(leitura.ocultas);
    return padroesTexto.map((p) => ({ ...p, oculta: ocultas.has(p.chave) }));
  }, [padroesTexto, leitura.ocultas]);

  const invalidar = () => queryClient.invalidateQueries({ queryKey: [CHAVE_SUGESTOES_DEFEITO] });
  const exigirDono = () => {
    if (!ehDono || !userId) throw new ErroSugestaoDefeito("salvar");
    return userId;
  };

  const adicionar = useMutation({
    mutationFn: async (texto: string) => {
      const dono = exigirDono();
      const { error } = await supabase.from("os_defeitos_sugeridos").insert({ user_id: dono, texto });
      if (error) throw new ErroSugestaoDefeito(ehDuplicada(error) ? "duplicada" : "salvar");
    },
    onSettled: invalidar,
  });

  const editar = useMutation({
    mutationFn: async ({ id, texto }: { id: string; texto: string }) => {
      const dono = exigirDono();
      const { error } = await supabase.from("os_defeitos_sugeridos").update({ texto }).eq("id", id).eq("user_id", dono);
      if (error) throw new ErroSugestaoDefeito(ehDuplicada(error) ? "duplicada" : "salvar");
    },
    onSettled: invalidar,
  });

  const excluir = useMutation({
    mutationFn: async (id: string) => {
      const dono = exigirDono();
      const { error } = await supabase.from("os_defeitos_sugeridos").delete().eq("id", id).eq("user_id", dono);
      if (error) throw new ErroSugestaoDefeito("salvar");
    },
    onSettled: invalidar,
  });

  /** Ocultar = gravar a chave; mostrar = apagar a linha da chave. */
  const alternarPadrao = useMutation({
    mutationFn: async ({ chave, ocultar }: { chave: string; ocultar: boolean }) => {
      const dono = exigirDono();
      const { error } = ocultar
        ? await supabase.from("os_defeitos_sugeridos").insert({ user_id: dono, padrao_chave: chave })
        : await supabase.from("os_defeitos_sugeridos").delete().eq("user_id", dono).eq("padrao_chave", chave);
      // Ocultar de novo (outra aba já ocultou) não é erro.
      if (error && !(ocultar && ehDuplicada(error))) throw new ErroSugestaoDefeito("salvar");
    },
    onSettled: invalidar,
  });

  const restaurarPadrao = useMutation({
    mutationFn: async () => {
      const dono = exigirDono();
      const { error } = await supabase.from("os_defeitos_sugeridos").delete().eq("user_id", dono).not("padrao_chave", "is", null);
      if (error) throw new ErroSugestaoDefeito("salvar");
    },
    onSettled: invalidar,
  });

  const salvando =
    adicionar.isPending || editar.isPending || excluir.isPending || alternarPadrao.isPending || restaurarPadrao.isPending;

  return {
    chips,
    proprias: leitura.proprias,
    padroes,
    tabelaDisponivel: leitura.tabelaDisponivel,
    /** Dono com a tabela lida sem erro. Funcionário/gerente só usam. */
    podeGerenciar: ehDono && leitura.tabelaDisponivel && !leitura.falhou && consulta.isSuccess,
    adicionar: adicionar.mutateAsync,
    editar: editar.mutateAsync,
    excluir: excluir.mutateAsync,
    alternarPadrao: alternarPadrao.mutateAsync,
    restaurarPadrao: restaurarPadrao.mutateAsync,
    salvando,
  };
}
