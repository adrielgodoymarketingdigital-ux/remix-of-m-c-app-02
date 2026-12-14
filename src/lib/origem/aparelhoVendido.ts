/**
 * Regras puras de "Registrar Nova Compra" com aparelho JÁ VENDIDO (recompra:
 * volta de troca, desistência, o cliente revende à loja o que comprou).
 * Sem dependências (testado com Deno em scripts/testes-compra-aparelho-vendido/).
 *
 * Caminho escolhido (B): a compra NÃO reaproveita o registro vendido. Os
 * relatórios de vendas leem o custo do aparelho AO VIVO pelo join
 * vendas → dispositivos (useRelatorios, useRelatoriosVendas), e o estorno de
 * uma venda cancelada soma a quantidade de volta no MESMO registro. Reabrir o
 * registro antigo mudaria o lucro da venda passada assim que o custo fosse
 * atualizado e duplicaria o estoque se a venda antiga fosse cancelada depois.
 * Então a compra cria um registro NOVO, cópia dos dados do aparelho, e o
 * antigo fica intocado (vendido, com a venda, o IMEI vendido e o custo dela).
 *
 * Sem estado pela metade: a cópia nasce FORA do estoque e NA LIXEIRA
 * (vendido = true, quantidade 0, deleted_at preenchido) e só sai da lixeira e
 * entra no estoque no mesmo update que grava o compra_id, depois de a compra
 * existir. Se a compra falhar, a cópia fica guardada na sessão do diálogo e é
 * reaproveitada na nova tentativa.
 *
 * Por que na lixeira: uma cópia abandonada (compra falhou e a pessoa saiu) não
 * pode aparecer na busca "Incluir aparelhos já vendidos" (recompra de cópia de
 * cópia). Pelo conteúdo ela é igual a um vendido legítimo cujas vendas foram
 * apagadas em "Começar do zero" (vendido = true, quantidade 0, sem linha em
 * vendas), então não dá para separar depois; a marca tem de nascer com ela.
 * A busca já corta deleted_at no banco, antes do limite.
 */

/** Campos do aparelho lidos para a cópia (subconjunto de dispositivos). */
export interface AparelhoOriginal {
  id: string;
  tipo?: string | null;
  marca?: string | null;
  modelo?: string | null;
  cor?: string | null;
  capacidade_gb?: number | null;
  subtipo_computador?: string | null;
  condicao?: "novo" | "semi_novo" | "usado" | null;
  garantia?: boolean | null;
  tempo_garantia?: number | null;
  custo?: number | null;
  preco?: number | null;
  imei?: string | null;
  imei2?: string | null;
  numero_serie?: string | null;
  codigo_barras?: string | null;
  saude_bateria?: number | null;
  fotos?: string[] | null;
  foto_url?: string | null;
  empresa_id?: string | null;
  exibir_no_catalogo?: boolean | null;
  ncm?: string | null;
  cest?: string | null;
  unidade?: string | null;
  perfil_tributario_id?: string | null;
  vendido?: boolean | null;
  deleted_at?: string | null;
  /** IMEIs individuais (dispositivo_imeis), quando o cadastro tem vários. */
  dispositivo_imeis?: { imei: string; vendido?: boolean | null }[] | null;
}

/** Linha de vendas usada para achar a última venda de cada aparelho. */
export interface LinhaVendaAparelho {
  dispositivo_id: string | null;
  data: string | null;
  imei_dispositivo?: string | null;
  cancelada?: boolean | null;
  deleted_at?: string | null;
}

export interface UltimaVenda {
  data: string | null;
  imei: string | null;
}

/** Aparelho escolhido é um vendido (veio da busca "Incluir aparelhos já vendidos"). */
export function ehAparelhoVendido(d: Pick<AparelhoOriginal, "vendido"> | null | undefined): boolean {
  return d?.vendido === true;
}

/**
 * Última venda ATIVA (não cancelada, não excluída) de cada aparelho. Parcelas
 * do mesmo item repetem a data: fica a mais recente.
 */
export function ultimaVendaPorAparelho(linhas: LinhaVendaAparelho[]): Map<string, UltimaVenda> {
  const mapa = new Map<string, UltimaVenda>();
  for (const l of linhas) {
    if (!l.dispositivo_id || l.cancelada === true || l.deleted_at) continue;
    const atual = mapa.get(l.dispositivo_id);
    if (!atual || (l.data ?? "") > (atual.data ?? "")) {
      mapa.set(l.dispositivo_id, { data: l.data ?? null, imei: l.imei_dispositivo || atual?.imei || null });
    } else if (!atual.imei && l.imei_dispositivo) {
      atual.imei = l.imei_dispositivo;
    }
  }
  return mapa;
}

/** "DD/MM" da data da venda no horário de Brasília (vendas.data é timestamptz). */
export function dataVendaCurta(dataISO: string | null | undefined): string | null {
  if (!dataISO) return null;
  const d = new Date(dataISO);
  if (Number.isNaN(d.getTime())) return null;
  const partes = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }).formatToParts(d);
  const dia = partes.find((p) => p.type === "day")?.value;
  const mes = partes.find((p) => p.type === "month")?.value;
  return dia && mes ? `${dia}/${mes}` : null;
}

/** Etiqueta da lista: "vendido" ou "vendido 05/12". */
export function etiquetaVendido(dataISO: string | null | undefined): string {
  const curta = dataVendaCurta(dataISO);
  return curta ? `vendido ${curta}` : "vendido";
}

/** Aviso abaixo do campo ao escolher um aparelho vendido. */
export function avisoAparelhoVendido(dataISO: string | null | undefined): string {
  const curta = dataVendaCurta(dataISO);
  const quando = curta ? `já foi vendido em ${curta}` : "já foi vendido";
  return `Este aparelho ${quando}. Ao registrar a compra ele voltará ao estoque como um novo cadastro com os mesmos dados; a venda antiga não muda.`;
}

/**
 * Opções do campo "Dispositivo". Com a opção DESLIGADA devolve a lista padrão
 * sem tocar (mesma referência). Ligada, acrescenta os vendidos que ainda não
 * estão nela e não foram excluídos.
 */
export function opcoesComVendidos<T extends { id: string; deleted_at?: string | null }>(
  padrao: T[],
  vendidos: T[],
  incluirVendidos: boolean,
  idsFora: string[] = [],
): T[] {
  if (!incluirVendidos) return padrao;
  const ja = new Set(padrao.map((d) => d.id));
  const extras = vendidos.filter((d) => !ja.has(d.id) && !d.deleted_at && !idsFora.includes(d.id));
  return [...padrao, ...extras];
}

/**
 * Dados do registro NOVO. Leva o que descreve o aparelho (modelo, cor,
 * IMEI/série, fotos, fiscal, loja); NÃO leva lucro (coluna gerada), checklist,
 * fornecedor, origem, compra nem a lista de IMEIs do cadastro antigo.
 * IMEI: o da última venda quando ela gravou um; senão o do cadastro. IMEI 2 e
 * série só quando o cadastro antigo é de uma unidade (com vários IMEIs não dá
 * para saber de qual unidade eram).
 * Custo: o valor pago quando ele é o único aparelho da compra; senão o custo
 * antigo (o usuário confere depois em Dispositivos). Ver custoDaCopia.
 * Nasce fora do estoque e na lixeira (vendido = true, quantidade 0,
 * deleted_at = agora): ver o topo do arquivo.
 */
export function montarCopiaAparelhoVendido(
  original: AparelhoOriginal,
  ctx: { valorPago: number | null; unicoNaCompra: boolean; imeiDaVenda?: string | null; agoraISO: string },
) {
  const imeisDoCadastro = original.dispositivo_imeis ?? [];
  const variasUnidades = imeisDoCadastro.length > 1;
  const custo = custoDaCopia(original.custo, ctx);
  return {
    tipo: original.tipo ?? "",
    marca: original.marca ?? "",
    modelo: original.modelo ?? "",
    cor: original.cor ?? null,
    capacidade_gb: original.capacidade_gb ?? null,
    subtipo_computador: original.subtipo_computador ?? null,
    condicao: original.condicao ?? "usado",
    garantia: original.garantia ?? false,
    tempo_garantia: original.tempo_garantia ?? null,
    custo,
    preco: original.preco ?? null,
    imei: ctx.imeiDaVenda || original.imei || null,
    imei2: variasUnidades ? null : original.imei2 ?? null,
    numero_serie: variasUnidades ? null : original.numero_serie ?? null,
    codigo_barras: original.codigo_barras ?? null,
    saude_bateria: original.saude_bateria ?? null,
    fotos: original.fotos ?? [],
    foto_url: original.foto_url ?? null,
    empresa_id: original.empresa_id ?? null,
    exibir_no_catalogo: original.exibir_no_catalogo ?? undefined,
    ncm: original.ncm ?? null,
    cest: original.cest ?? null,
    unidade: original.unidade ?? null,
    perfil_tributario_id: original.perfil_tributario_id ?? null,
    // Fora do estoque até a compra gravar (ver ativacaoDaCopia).
    vendido: true,
    quantidade: 0,
    deleted_at: ctx.agoraISO,
  };
}

/** Custo da cópia: o valor pago se for o único aparelho da compra; senão o custo do cadastro antigo. */
export function custoDaCopia(custoAntigo: number | null | undefined, ctx: { valorPago: number | null; unicoNaCompra: boolean }): number | null {
  return ctx.unicoNaCompra && ctx.valorPago != null && Number.isFinite(ctx.valorPago) ? ctx.valorPago : custoAntigo ?? null;
}

/** Update que põe a cópia no estoque, no mesmo comando que liga à compra. */
export function ativacaoDaCopia(compraId: string): { compra_id: string; vendido: false; quantidade: 1; deleted_at: null } {
  return { compra_id: compraId, vendido: false, quantidade: 1, deleted_at: null };
}

/**
 * Troca, na lista de aparelhos da compra, cada vendido pela sua cópia,
 * criando a cópia só se esta sessão do diálogo ainda não criou uma
 * (copias: id original → id da cópia, guardado entre tentativas).
 * Se a criação falhar, lança: nada da compra foi gravado e as cópias já
 * criadas continuam no mapa para a próxima tentativa.
 */
export async function trocarVendidosPorCopias(
  ids: string[],
  ctx: {
    ehVendido: (id: string) => boolean;
    copias: Record<string, string>;
    criarCopia: (idOriginal: string) => Promise<string | null>;
    /**
     * Cópia de tentativa anterior reaproveitada (ex.: acertar o custo se o valor
     * pago mudou). Erro LANÇA. Devolver false = a cópia não existe mais (ex.:
     * apagada da lixeira no meio): cria outra.
     */
    aoReaproveitar?: (idOriginal: string, idCopia: string) => Promise<boolean | void>;
  },
): Promise<{ ids: string[]; copias: string[] }> {
  const resultado: string[] = [];
  const copias: string[] = [];
  for (const id of ids) {
    if (!ctx.ehVendido(id)) {
      resultado.push(id);
      continue;
    }
    let copia: string | undefined = ctx.copias[id];
    if (copia && ctx.aoReaproveitar && (await ctx.aoReaproveitar(id, copia)) === false) {
      delete ctx.copias[id];
      copia = undefined;
    }
    if (!copia) {
      const nova = await ctx.criarCopia(id);
      if (!nova) throw new Error("Não foi possível criar o novo cadastro do aparelho vendido.");
      ctx.copias[id] = nova;
      copia = nova;
    }
    resultado.push(copia);
    copias.push(copia);
  }
  return { ids: resultado, copias };
}

/**
 * O que precisa de confirmação antes de gravar (uma só pergunta): aparelhos
 * vendidos (voltam ao estoque como cadastro novo) e aparelhos que já têm
 * compra (troca no PDV ou compra anterior). Vendido não entra em "já tem
 * compra": a compra dele vai para a cópia. null = grava direto.
 */
export function confirmacaoAntesDeGravar<T extends { vendido?: boolean | null; compra_id?: string | null }>(
  ids: string[],
  buscar: (id: string) => T | null | undefined,
  rotulo: (id: string) => string,
): { comCompra: string[]; vendidos: string[] } | null {
  const vendidos = ids.filter((id) => ehAparelhoVendido(buscar(id)));
  const comCompra = ids.filter((id) => !vendidos.includes(id) && !!buscar(id)?.compra_id);
  if (vendidos.length === 0 && comCompra.length === 0) return null;
  return { comCompra: comCompra.map(rotulo), vendidos: vendidos.map(rotulo) };
}
