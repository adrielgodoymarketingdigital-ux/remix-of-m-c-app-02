/**
 * Regras puras da lista de vendedores (origem_pessoas) da tela Origem de
 * Dispositivos: quantas compras e quanto foi pago a cada vendedor, os aparelhos
 * comprados dele (o principal e os adicionais da mesma compra) e o que pode ser
 * feito com o cadastro. Sem dependências (testado com Deno em
 * scripts/testes-origem-vendedores/).
 *
 * Usa as compras que a tela já carregou (useComprasDispositivos): o filtro por
 * user_id e por empresa/filial (filtroEmpresaCompras) já foi aplicado lá; aqui
 * não há consulta nova nem acesso novo.
 */

export interface VendedorBase {
  id: string;
  nome: string;
  nome_fantasia?: string | null;
  cpf_cnpj?: string | null;
  telefone?: string | null;
  ativo?: boolean | null;
}

export interface AparelhoDaCompraLista {
  id: string;
  marca?: string | null;
  modelo?: string | null;
  imei?: string | null;
  imei2?: string | null;
  numero_serie?: string | null;
}

/** Os campos de compras_dispositivos (e dos joins da lista) que a tela de vendedores usa. */
export interface CompraDoVendedor {
  id: string;
  pessoa_id?: string | null;
  dispositivo_id?: string | null;
  data_compra: string;
  valor_pago: number | string | null;
  forma_pagamento?: string | null;
  condicao_aparelho?: string | null;
  /** Aparelho principal (join compras_dispositivos.dispositivo_id). */
  dispositivos?: (Omit<AparelhoDaCompraLista, "id"> & { id?: string | null }) | null;
  /** Todos os aparelhos com dispositivos.compra_id = esta compra. */
  aparelhos?: AparelhoDaCompraLista[] | null;
}

export interface ResumoVendedor<P extends VendedorBase> {
  pessoa: P;
  quantidadeCompras: number;
  quantidadeAparelhos: number;
  /** Soma de valor_pago das compras (cada compra já traz o total de todos os aparelhos). */
  valorTotal: number;
  semCompras: boolean;
}

/** valor_pago em centavos (numeric do PostgREST pode vir como texto). */
function centavos(valor: number | string | null | undefined): number {
  const n = typeof valor === "string" ? Number(valor) : valor ?? 0;
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/**
 * Aparelhos da compra: o principal primeiro, depois os adicionais (compra_id =
 * compra), sem repetir. Compra antiga cujo compra_id não gravou continua
 * mostrando o principal pelo join de dispositivo_id.
 */
export function aparelhosDaCompra(compra: CompraDoVendedor): AparelhoDaCompraLista[] {
  const principalId = compra.dispositivo_id ?? compra.dispositivos?.id ?? null;
  const lista: AparelhoDaCompraLista[] = [];
  const vistos = new Set<string>();
  const doLote = compra.aparelhos ?? [];
  const principalNoLote = principalId ? doLote.find((a) => a.id === principalId) : undefined;
  if (principalNoLote) {
    lista.push(principalNoLote);
    vistos.add(principalNoLote.id);
  } else if (compra.dispositivos) {
    const id = principalId ?? `principal-${compra.id}`;
    lista.push({ ...compra.dispositivos, id });
    vistos.add(id);
  }
  for (const a of doLote) {
    if (vistos.has(a.id)) continue;
    vistos.add(a.id);
    lista.push(a);
  }
  return lista;
}

/** Compras de um vendedor, da mais recente para a mais antiga. */
export function comprasDoVendedor<C extends CompraDoVendedor>(compras: readonly C[], pessoaId: string): C[] {
  return compras
    .filter((c) => c.pessoa_id === pessoaId)
    .sort((a, b) => (b.data_compra ?? "").localeCompare(a.data_compra ?? ""));
}

/**
 * Uma linha por vendedor (inclusive os sem compra), com quantidade de compras,
 * de aparelhos e o valor total pago. Compras de fornecedor (sem pessoa_id) não
 * entram. Ordem: a da lista de pessoas (o hook já ordena por nome).
 */
export function resumirVendedores<P extends VendedorBase>(
  pessoas: readonly P[],
  compras: readonly CompraDoVendedor[],
): ResumoVendedor<P>[] {
  const porPessoa = new Map<string, { compras: number; aparelhos: number; centavos: number }>();
  for (const c of compras) {
    if (!c.pessoa_id) continue;
    const atual = porPessoa.get(c.pessoa_id) ?? { compras: 0, aparelhos: 0, centavos: 0 };
    atual.compras += 1;
    atual.aparelhos += Math.max(1, aparelhosDaCompra(c).length);
    atual.centavos += centavos(c.valor_pago);
    porPessoa.set(c.pessoa_id, atual);
  }
  return pessoas.map((pessoa) => {
    const t = porPessoa.get(pessoa.id);
    return {
      pessoa,
      quantidadeCompras: t?.compras ?? 0,
      quantidadeAparelhos: t?.aparelhos ?? 0,
      valorTotal: (t?.centavos ?? 0) / 100,
      semCompras: !t,
    };
  });
}

/** Total pago nas compras (soma em centavos, sem erro de arredondamento). */
export function totalPago(compras: readonly CompraDoVendedor[]): number {
  return compras.reduce((s, c) => s + centavos(c.valor_pago), 0) / 100;
}

/** Ativo = ativo true ou nulo (linhas antigas sem valor contam como ativas, como no banco). */
export function vendedorAtivo(p: Pick<VendedorBase, "ativo">): boolean {
  return p.ativo !== false;
}

/** Abas da lista: ativos, ativos sem nenhuma compra (o que ficou pendente) e inativos. */
export type FiltroListaVendedores = "ativos" | "sem_compras" | "inativos";

export function filtrarResumos<P extends VendedorBase>(
  resumos: readonly ResumoVendedor<P>[],
  filtro: FiltroListaVendedores,
): ResumoVendedor<P>[] {
  return resumos.filter((r) => {
    const ativo = vendedorAtivo(r.pessoa);
    if (filtro === "inativos") return !ativo;
    if (filtro === "sem_compras") return ativo && r.semCompras;
    return ativo;
  });
}

export function contarPorFiltro<P extends VendedorBase>(resumos: readonly ResumoVendedor<P>[]): Record<FiltroListaVendedores, number> {
  return {
    ativos: filtrarResumos(resumos, "ativos").length,
    sem_compras: filtrarResumos(resumos, "sem_compras").length,
    inativos: filtrarResumos(resumos, "inativos").length,
  };
}

/**
 * O que o detalhe do vendedor oferece. Não existe exclusão de vendedor no app:
 * "remover" é sempre inativar (ativo = false), que tira o vendedor do campo
 * "Pessoa" da nova compra e mantém o cadastro e as compras dele. Exclusão
 * definitiva nunca é oferecida para quem tem compras (nem para quem não tem:
 * a tabela não tem lixeira e o recibo da compra aponta para o cadastro).
 */
export function acoesDoVendedor(p: Pick<VendedorBase, "ativo">, quantidadeCompras: number): {
  podeEditar: true;
  podeInativar: boolean;
  podeReativar: boolean;
  podeExcluir: false;
  avisoInativar: string;
} {
  const ativo = vendedorAtivo(p);
  return {
    podeEditar: true,
    podeInativar: ativo,
    podeReativar: !ativo,
    podeExcluir: false,
    avisoInativar:
      quantidadeCompras > 0
        ? `O vendedor deixa de aparecer no campo "Pessoa" da nova compra. ${quantidadeCompras === 1 ? "A compra registrada continua" : `As ${quantidadeCompras} compras registradas continuam`} no histórico.`
        : 'O vendedor deixa de aparecer no campo "Pessoa" da nova compra. Você pode reativá-lo depois.',
  };
}
