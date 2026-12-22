/**
 * "Mostrar só o total no recibo (juntar peça e serviço)" — opção da loja em
 * layout_os_config.juntar_peca_separada_recibo (ausente = desligada).
 *
 * Depois de "Separar a peça" (função SQL os_separar_peca_servico), a OS tem a
 * linha do serviço com a mão de obra e uma peça AVULSA com `separado_da_linha`.
 * Com a opção ligada, os documentos do CLIENTE (impressões A4/80mm, PDFs,
 * recibos) mostram uma linha só: serviço = mão de obra + venda da peça, sem a
 * linha da peça. É só apresentação: o total do documento não muda, e nada
 * disso vale para a NFS-e, valores gravados, lucro, relatórios ou estoque.
 *
 * Só entram peças com `separado_da_linha`; peça do cadastro fica como hoje.
 * A linha de origem é achada pelo linha_id; sem linha_id, pela posição — e aí
 * só se a linha ainda tem a marca da separação (peca_valor = 0). Se a linha não
 * for achada (OS editada depois), a peça continua aparecendo separada: nunca
 * some valor do documento.
 */
import { valorLinhaProduto } from "./totaisPecasOS.ts";

export interface ConfigJuntarPeca {
  layout_os_config?: { juntar_peca_separada_recibo?: boolean | null } | null;
}

/** A opção da loja (só `true` liga). */
export function juntarPecaSeparadaAtiva(loja: ConfigJuntarPeca | null | undefined): boolean {
  return loja?.layout_os_config?.juntar_peca_separada_recibo === true;
}

/**
 * De onde vem o "juntar" de um documento: a escolha feita NA HORA de imprimir
 * (só aquela impressão/PDF/envio) vence; sem escolha (undefined/null), vale o
 * padrão da loja — exatamente o comportamento de antes da escolha existir.
 */
export function decidirJuntarPecaSeparada(
  escolha: boolean | null | undefined,
  loja: ConfigJuntarPeca | null | undefined,
): boolean {
  return typeof escolha === "boolean" ? escolha : juntarPecaSeparadaAtiva(loja);
}

/**
 * A OS tem peça separada do serviço ("Separar a peça")? Só nela aparecem a
 * escolha na impressão e o aviso; nas outras OS nada muda.
 */
export function osTemPecaSeparada(avarias: unknown): boolean {
  const produtos = (avarias as { produtos_utilizados?: unknown } | null | undefined)?.produtos_utilizados;
  return Array.isArray(produtos) && produtos.some((p) => {
    const chave = (p as { separado_da_linha?: unknown } | null)?.separado_da_linha;
    return typeof chave === "string" && chave !== "";
  });
}

export interface LinhaServicoDoc {
  preco?: number | string | null;
  preco_unitario?: number | string | null;
  quantidade?: number | string | null;
  peca_valor?: number | string | null;
  linha_id?: string | null;
}

interface ItemProdutoDoc {
  quantidade?: number | string | null;
  preco_unitario?: number | string | null;
  preco_total?: number | string | null;
  separado_da_linha?: string | null;
}

const centavos = (v: number): number => Math.round(v * 100) / 100;

/**
 * Posição da linha de serviço de onde a peça foi separada (`separado_da_linha`):
 * pelo linha_id; sem linha_id, pela posição — só se a linha ainda tem a marca
 * da separação (peca_valor = 0). -1 = não achou. Regra única: documentos do
 * cliente e a etiqueta "Peça separada do serviço" da lista da OS.
 */
export function indiceDaLinha(servicos: LinhaServicoDoc[], chave: string): number {
  const porId = servicos.findIndex((s) => typeof s?.linha_id === "string" && s.linha_id !== "" && s.linha_id === chave);
  if (porId >= 0) return porId;
  if (!/^\d+$/.test(chave)) return -1;
  const i = Number(chave);
  const s = servicos[i];
  if (!s || (typeof s.linha_id === "string" && s.linha_id !== "")) return -1;
  // Marca da separação: peca_valor gravado e igual a 0.
  if (s.peca_valor === undefined || s.peca_valor === null || Number(s.peca_valor) !== 0) return -1;
  return i;
}

/**
 * Serviços e peças/produtos como o documento do cliente deve mostrar.
 * Desligada (padrão): devolve os MESMOS arrays, sem cópia.
 */
export function itensDocumentoCliente<S extends LinhaServicoDoc, P extends ItemProdutoDoc>(
  servicos: S[],
  produtos: P[],
  juntar: boolean,
): { servicos: S[]; produtos: P[] } {
  if (!juntar || !produtos.some((p) => p && typeof p.separado_da_linha === "string" && p.separado_da_linha !== "")) {
    return { servicos, produtos };
  }
  const somar = new Map<number, number>();
  const restantes: P[] = [];
  for (const p of produtos) {
    const chave = p && typeof p.separado_da_linha === "string" ? p.separado_da_linha : "";
    const i = chave ? indiceDaLinha(servicos, chave) : -1;
    if (i < 0) {
      restantes.push(p);
      continue;
    }
    somar.set(i, (somar.get(i) ?? 0) + valorLinhaProduto(p));
  }
  if (somar.size === 0) return { servicos, produtos };
  const novos = servicos.map((s, i) => {
    const extra = somar.get(i);
    if (extra === undefined) return s;
    const preco = centavos((Number(s.preco) || 0) + extra);
    const q = Number(s.quantidade);
    const comUnitario = s.preco_unitario !== undefined && s.preco_unitario !== null && !(Number.isInteger(q) && q > 1);
    return { ...s, preco, ...(comUnitario ? { preco_unitario: preco } : {}) };
  });
  return { servicos: novos, produtos: restantes };
}

/**
 * Nome do serviço de onde a peça foi separada, para a etiqueta da lista de
 * Produtos e Peças. null = não achou (OS editada depois) ou serviço sem nome.
 */
export function nomeServicoDaPecaSeparada(
  servicos: (LinhaServicoDoc & { nome?: string | null })[],
  chave: string | null | undefined,
): string | null {
  if (typeof chave !== "string" || chave === "") return null;
  const i = indiceDaLinha(servicos, chave);
  if (i < 0) return null;
  const nome = String(servicos[i]?.nome ?? "").trim();
  return nome || null;
}
