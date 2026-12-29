// De onde sai a nota de produtos: a OS ou a venda do PDV (Fiscal 9). Só o que muda de
// uma para a outra: qual id vem no corpo, como ler o documento e os textos. Acesso,
// produção, CSC, numeração, "O que falta" e envio são os mesmos (emitirProdutos.ts).
import type { Linha } from "./acesso.ts";
import { matrizIdDoDono, MSG_NFSE_FLUXO, uuidDoCorpo } from "./nfseAcesso.ts";
import { osEhDaMatriz } from "./nfseRegras.ts";
import {
  type ItemNotaProdutosOS,
  itensNotaProdutosOS,
  metodoPagamentoNota,
  type PagamentoNota,
  type SituacaoNotaProdutos,
  situacaoNotaItens,
  situacaoNotaProdutosOS,
} from "./notaProdutosOS.ts";
import { COLUNAS_VENDA_NOTA, type LinhaVendaNota, situacaoNotaVenda, vendaParaNota } from "./notaProdutosVenda.ts";
import { type DependenciasProdutos, MSG_PRODUTOS } from "./produtosAcesso.ts";
import { MSG_PRODUTOS_PRODUCAO } from "./produtosProducao.ts";

type DadosComuns = Omit<Parameters<typeof situacaoNotaItens>[0], "itens" | "comDesconto" | "proprias" | "emissao"> & {
  emissao: { perfis: NonNullable<Parameters<typeof situacaoNotaItens>[0]["emissao"]>["perfis"]; ufLoja: string | null };
};

/** O que a nota usa do documento de origem, já lido do banco. */
export interface DocumentoProdutos {
  clienteId: unknown;
  itens: ItemNotaProdutosOS[];
  situacao: (comum: DadosComuns) => SituacaoNotaProdutos;
  /** Formas de pagamento da nota, dado o valor dela. null = não dá para declarar. */
  pagamentos: (valor: number) => PagamentoNota[] | null;
}

export type LeituraFonte = { documento: DocumentoProdutos } | { error: string; status: number };

export interface FonteProdutos {
  /** notas_fiscais.origem */
  origem: "os" | "venda";
  /** notas_fiscais.origem_id: id da OS, ou o grupo_venda (toda venda do PDV tem um). */
  id: string;
  /** Vai nos eventos (só ids). */
  contexto: Linha;
  msgOutroAmbiente: string;
  ler: (deps: DependenciasProdutos, userId: string) => Promise<LeituraFonte>;
  /** Conferência depois da linha gravada e antes do envio: a venda pode ter sido cancelada no meio. */
  aindaVale?: (deps: DependenciasProdutos, userId: string) => Promise<boolean>;
}

export const MSG_VENDA = {
  naoEncontrada: "Venda não encontrada.",
  clientes: "Os itens desta venda estão com clientes diferentes. Corrija a venda antes de emitir a nota.",
  canceladaNoMeio: "A venda foi cancelada antes do envio. Nenhuma nota foi emitida.",
  outroAmbiente: "Esta venda já tem uma nota ativa em outro ambiente (teste ou real). Não é possível emitir outra para a mesma venda.",
} as const;

function fonteOS(osId: string): FonteProdutos {
  return {
    origem: "os",
    id: osId,
    contexto: { ordem_servico_id: osId },
    msgOutroAmbiente: MSG_PRODUTOS_PRODUCAO.outroAmbiente,
    ler: async (deps, userId) => {
      const rOs = await deps.db.from("ordens_servico")
        .select("id,user_id,empresa_id,avarias,cliente_id,deleted_at,forma_pagamento,segunda_forma_pagamento,valor_segunda_forma")
        .eq("id", osId).eq("user_id", userId).maybeSingle();
      if (rOs.error) throw new Error(rOs.error.message);
      const os = rOs.data as Linha | null;
      if (!os || os.deleted_at) return { error: MSG_NFSE_FLUXO.osNaoEncontrada, status: 404 };
      if (os.empresa_id !== null && os.empresa_id !== undefined && !osEhDaMatriz(os.empresa_id, await matrizIdDoDono(deps, userId))) {
        return { error: MSG_PRODUTOS.filial, status: 409 };
      }
      return {
        documento: {
          clienteId: os.cliente_id,
          itens: itensNotaProdutosOS(os.avarias),
          situacao: (c) => situacaoNotaProdutosOS({ ...c, avarias: os.avarias, emissao: { ...c.emissao, pagamento: os } }),
          pagamentos: (valor) => {
            const metodo = metodoPagamentoNota(os.avarias, os);
            return metodo ? [{ metodo, valor }] : null;
          },
        },
      };
    },
  };
}

function fonteVenda(grupo: string): FonteProdutos {
  const linhasDaVenda = async (deps: DependenciasProdutos, userId: string): Promise<Linha[]> => {
    const r = await deps.db.from("vendas").select(`${COLUNAS_VENDA_NOTA},cliente_id,empresa_id,data`)
      .eq("grupo_venda", grupo).eq("user_id", userId).order("data", { ascending: true });
    if (r.error) throw new Error(r.error.message);
    return (r.data as Linha[] | null) ?? [];
  };
  return {
    origem: "venda",
    id: grupo,
    contexto: { grupo_venda: grupo },
    msgOutroAmbiente: MSG_VENDA.outroAmbiente,
    ler: async (deps, userId) => {
      const linhas = await linhasDaVenda(deps, userId);
      if (linhas.length === 0 || linhas.every((l) => l.deleted_at)) return { error: MSG_VENDA.naoEncontrada, status: 404 };
      const empresas = [...new Set(linhas.map((l) => l.empresa_id).filter(Boolean))];
      if (empresas.length > 0) {
        const matriz = await matrizIdDoDono(deps, userId);
        if (!empresas.every((e) => osEhDaMatriz(e, matriz))) return { error: MSG_PRODUTOS.filial, status: 409 };
      }
      if (new Set(linhas.map((l) => l.cliente_id ?? null)).size > 1) return { error: MSG_VENDA.clientes, status: 409 };
      const venda = vendaParaNota(linhas as unknown as LinhaVendaNota[]);
      return {
        documento: {
          clienteId: linhas[0].cliente_id,
          itens: venda.itens,
          situacao: (c) => situacaoNotaVenda({ ...c, venda }),
          pagamentos: () => venda.pagamentos,
        },
      };
    },
    aindaVale: async (deps, userId) => {
      const linhas = await linhasDaVenda(deps, userId);
      return linhas.length > 0 && linhas.every((l) => l.cancelada !== true && !l.deleted_at);
    },
  };
}

/** { ordem_servico_id } OU { grupo_venda }, nunca os dois. null = corpo inválido. */
export async function fonteDoCorpo(req: Request, corpo: Record<string, unknown> | null): Promise<FonteProdutos | null> {
  if (corpo?.grupo_venda !== undefined) {
    if (corpo.ordem_servico_id !== undefined) return null;
    const grupo = await uuidDoCorpo(req, "grupo_venda");
    return grupo ? fonteVenda(grupo) : null;
  }
  const osId = await uuidDoCorpo(req, "ordem_servico_id");
  return osId ? fonteOS(osId) : null;
}
