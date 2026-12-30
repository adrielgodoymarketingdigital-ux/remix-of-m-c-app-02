/**
 * Dados fiscais gravados na linha da peça/produto da OS
 * (avarias.produtos_utilizados) fora do formulário da OS:
 *   peca_origem_id  peça do cadastro de onde a peça separada veio (RPC os_separar_peca_servico / os_item_avulso_dados_fiscais)
 *   fiscal          NCM, unidade, perfil e nota de entrada informados na linha (os_item_avulso_dados_fiscais)
 *   icms_st         ICMS-ST informado pelo lojista (os_item_icms_st)
 *
 * O assistente remonta a lista ao salvar. Sem isto, editar a OS apagava essas
 * chaves e a nota voltava a pedir os dados. Vale o que está NO BANCO (a tela pode
 * estar aberta desde antes de o lojista informar os dados); se a leitura do banco
 * falhou, vale o que a tela carregou.
 *
 * O ICMS-ST foi calculado para aquele valor: se a quantidade ou o total da linha
 * mudou, ele NÃO é mantido, e a nota volta a pedir os valores (nunca sai com ST velho).
 */

interface ItemComFiscal {
  id: string;
  quantidade?: unknown;
  preco_total?: unknown;
}

const CHAVES_CADASTRO = ["peca_origem_id", "fiscal"] as const;

const itensDe = (avarias: unknown): Record<string, unknown>[] => {
  const lista = avarias && typeof avarias === "object" ? (avarias as { produtos_utilizados?: unknown }).produtos_utilizados : null;
  return Array.isArray(lista) ? lista.filter((p): p is Record<string, unknown> => !!p && typeof p === "object") : [];
};

const preenchido = (v: unknown) => v !== undefined && v !== null;
const centavos = (v: unknown) => Math.round((Number(v) || 0) * 100);

/**
 * Os itens a gravar, cada um com os dados fiscais da mesma linha (pelo id) em
 * `avariasOrigem`. Sem dado fiscal, o item sai o MESMO objeto, sem chave nova.
 */
export function preservarDadosFiscaisItens<T extends ItemComFiscal>(itens: T[], avariasOrigem: unknown): T[] {
  const origem = new Map(itensDe(avariasOrigem).map((p) => [String(p.id ?? ""), p]));
  return itens.map((item) => {
    const antes = origem.get(item.id);
    if (!antes) return item;
    const fiscais: Record<string, unknown> = {};
    for (const chave of CHAVES_CADASTRO) if (preenchido(antes[chave])) fiscais[chave] = antes[chave];
    const mesmoValor = Number(antes.quantidade) === Number(item.quantidade) && centavos(antes.preco_total) === centavos(item.preco_total);
    if (preenchido(antes.icms_st) && mesmoValor) fiscais.icms_st = antes.icms_st;
    return Object.keys(fiscais).length > 0 ? { ...item, ...fiscais } : item;
  });
}
