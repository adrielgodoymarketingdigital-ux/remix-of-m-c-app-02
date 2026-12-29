import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { CHAVE_COPIAS_NOTA } from "@/hooks/useCopiasNota";
import { invocar } from "@/hooks/useNfse";
import { lerDadosNotaItens } from "@/hooks/useNotaProdutosOS";
import { CHAVE_NOTAS_VENDAS, type NotaProdutosOS } from "@/hooks/useNotaProdutosEmissao";
import type { NotaVendaDisponivel } from "@/hooks/useNotaVendaDisponivel";
import { type ClienteNotaProdutos, idsCadastroItens, type SituacaoNotaProdutos } from "@/lib/fiscal/notaProdutosOS";
import { COLUNAS_VENDA_NOTA, type LinhaVendaNota, situacaoNotaVenda, vendaParaNota } from "@/lib/fiscal/notaProdutosVenda";
import type { StatusNotaVenda } from "@/lib/fiscal/pdvNota";

/**
 * "O que falta" para a nota da venda, com a mesma regra do servidor. `linhas` = como a
 * venda está (ou vai ser) gravada: no PDV vem do carrinho; em Vendas, do banco.
 */
export function useSituacaoNotaVenda(
  fiscal: Pick<NotaVendaDisponivel, "config" | "ambiente" | "producaoProdutos">,
  linhas: LinhaVendaNota[] | null,
  cliente: ClienteNotaProdutos | null,
  habilitado: boolean,
): { situacao: SituacaoNotaProdutos | null; carregando: boolean; erro: boolean; reconferir: () => void } {
  const venda = useMemo(() => (linhas ? vendaParaNota(linhas) : null), [linhas]);
  const ids = idsCadastroItens(venda?.itens ?? []);
  const dados = useQuery({
    queryKey: ["nota-produtos-venda", ids.produtos, ids.pecas],
    enabled: habilitado && !!venda,
    // O cadastro pode ter sido corrigido em outra aba: sempre lê de novo ao abrir.
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: () => lerDadosNotaItens(ids.produtos, ids.pecas, []),
  });
  const { config, ambiente, producaoProdutos } = fiscal;
  const producao = ambiente === "producao";
  const situacao = venda && dados.data
    ? situacaoNotaVenda({
      venda,
      cliente,
      cadastros: dados.data.cadastros,
      perfisValidados: dados.data.perfisValidados,
      perfisPendentes: dados.data.perfisPendentes,
      comXmlEntrada: dados.data.comXmlEntrada,
      config: {
        regime_tributario: config?.regime_tributario,
        serie_nfce: producao ? producaoProdutos.dados?.nfce_serie : config?.serie_nfce,
        serie_nfe: producao ? producaoProdutos.dados?.nfe_serie : config?.serie_nfe,
        // Coluna fora dos tipos gerados: ausente = regra desligada.
        exigir_nota_entrada: (config as { exigir_nota_entrada?: unknown } | null)?.exigir_nota_entrada === true,
      },
      loja: dados.data.loja,
      cscConfigurado: producao ? producaoProdutos.dados?.csc_salvo ?? null : dados.data.cscConfigurado,
      emissao: { perfis: dados.data.perfis, ufLoja: dados.data.loja?.estado ?? null },
    })
    : null;
  return { situacao, carregando: habilitado && dados.isLoading, erro: dados.isError, reconferir: () => void dados.refetch() };
}

export interface VendaGravada {
  linhas: LinhaVendaNota[];
  numero: string | null;
  cliente: (ClienteNotaProdutos & { nome: string | null }) | null;
}

/** A venda como está no banco (RLS), para o detalhe da nota em Vendas. */
export function useVendaGravada(grupoVenda: string, habilitado: boolean) {
  return useQuery({
    queryKey: ["venda-para-nota", grupoVenda],
    enabled: habilitado,
    staleTime: 0,
    queryFn: async (): Promise<VendaGravada> => {
      const colunas: string = `${COLUNAS_VENDA_NOTA},numero_venda,cliente_id`;
      const { data, error } = await supabase.from("vendas").select(colunas).eq("grupo_venda", grupoVenda).order("data", { ascending: true });
      if (error) throw error;
      const linhas = (data ?? []) as unknown as (LinhaVendaNota & { numero_venda: string | null; cliente_id: string | null })[];
      const clienteId = linhas[0]?.cliente_id;
      let cliente: VendaGravada["cliente"] = null;
      if (clienteId) {
        const r = await supabase.from("clientes")
          .select("nome, cpf, cnpj, endereco, numero, bairro, cidade, estado, cep, inscricao_estadual").eq("id", clienteId).maybeSingle();
        if (r.error) throw r.error;
        cliente = r.data;
      }
      return { linhas, numero: linhas[0]?.numero_venda ?? null, cliente };
    },
  });
}

const NOTAS_POR_PAGINA = 1000;

/** A nota mais recente de cada venda da loja (chave = grupo_venda). Erro de leitura = undefined: nenhum selo, não afirma o que não sabe. */
export function useNotasVendas(habilitado: boolean): Map<string, StatusNotaVenda> | undefined {
  const consulta = useQuery({
    queryKey: [CHAVE_NOTAS_VENDAS],
    enabled: habilitado,
    retry: 1,
    queryFn: async (): Promise<Map<string, StatusNotaVenda>> => {
      const mapa = new Map<string, StatusNotaVenda>();
      for (let de = 0; ; de += NOTAS_POR_PAGINA) {
        // Mais antiga primeiro: a última tentativa de cada venda é a que fica.
        const { data, error } = await supabase
          .from("notas_fiscais")
          .select("origem_id,status")
          .eq("origem", "venda")
          .in("tipo", ["nfce", "nfe"])
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(de, de + NOTAS_POR_PAGINA - 1);
        if (error) throw error;
        for (const n of data ?? []) mapa.set(n.origem_id, n.status as StatusNotaVenda);
        if ((data ?? []).length < NOTAS_POR_PAGINA) return mapa;
      }
    },
  });
  return consulta.data;
}

/** Mensagem do servidor, com o que falta. */
export function motivoDaFalha(err: unknown, padrao: string): string {
  if (!(err instanceof Error)) return padrao;
  const faltando = err instanceof ErroFiscal ? err.faltando : undefined;
  return faltando?.length ? `${err.message} ${faltando.join(", ")}.` : err.message;
}

export type FaseNotaVenda = "enviando" | "processando" | "demorando" | "autorizada" | "falhou";
export interface AndamentoNotaVenda {
  fase: FaseNotaVenda;
  nota: NotaProdutosOS | null;
  motivo: string | null;
}

/** Esperas entre as conferências automáticas depois de fechar o pedido (~30 s no total). */
const ESPERAS_MS = [3000, 4000, 6000, 8000, 10000];

/**
 * Emissão logo depois de fechar o pedido. A venda JÁ está gravada: nada aqui a altera.
 * Consultar só lê no emissor; nunca há uma segunda emissão automática.
 */
export function useAndamentoNotaVenda(motivoPadrao: string) {
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<AndamentoNotaVenda | null>(null);
  const vez = useRef(0);
  useEffect(() => () => { vez.current++; }, []);

  const iniciar = async (corpo: Record<string, unknown>): Promise<void> => {
    const minha = ++vez.current;
    const mostrar = (e: AndamentoNotaVenda) => { if (vez.current === minha) setEstado(e); };
    const situar = (nota: NotaProdutosOS) => {
      if (nota.status === "autorizada") mostrar({ fase: "autorizada", nota, motivo: null });
      else if (nota.status === "processando") mostrar({ fase: "processando", nota, motivo: null });
      else mostrar({ fase: "falhou", nota, motivo: nota.motivo_erro ?? motivoPadrao });
    };
    mostrar({ fase: "enviando", nota: null, motivo: null });
    let nota: NotaProdutosOS;
    try {
      nota = (await invocar<{ nota: NotaProdutosOS }>("fiscal-produtos-emitir", corpo, motivoPadrao)).nota;
    } catch (err) {
      mostrar({ fase: "falhou", nota: null, motivo: motivoDaFalha(err, motivoPadrao) });
      return;
    }
    situar(nota);
    for (const espera of ESPERAS_MS) {
      if (nota.status !== "processando") break;
      await new Promise((r) => setTimeout(r, espera));
      if (vez.current !== minha) return;
      try {
        nota = (await invocar<{ nota: NotaProdutosOS }>("fiscal-produtos-consultar", { nota_id: nota.id }, motivoPadrao)).nota;
        situar(nota);
      } catch {
        // Consulta falhou: a nota segue processando; tenta de novo na próxima espera.
      }
    }
    if (nota.status === "processando") mostrar({ fase: "demorando", nota, motivo: null });
    void Promise.all([[CHAVE_COPIAS_NOTA], [CHAVE_NOTAS_VENDAS]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };

  const fechar = () => {
    vez.current++;
    setEstado(null);
  };
  return { estado, iniciar, fechar };
}
