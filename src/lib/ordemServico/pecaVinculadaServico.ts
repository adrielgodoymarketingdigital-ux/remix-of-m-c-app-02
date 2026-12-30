/**
 * Serviço da OS com peça do estoque vinculada (lógica pura, sem banco nem React).
 *
 * A peça é UMA linha comum de produtos_utilizados: preço e custo do momento, baixa de
 * estoque, relatórios e nota já existentes valem sem saber do vínculo. A linha do serviço
 * leva só a mão de obra (custo 0, sem peca_id nem peca_repassada), então nada conta duas
 * vezes. O vínculo (`vinculos_servico`) guarda quais linhas de serviço usam a peça.
 */
import type { ProdutoUtilizado, VinculoServicoPeca } from "../../types/ordem-servico";

const centavos = (v: number): number => Math.round(v * 100) / 100;
const inteiro = (v: unknown, minimo: number): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= minimo ? n : minimo;
};

/** Vínculos válidos do item (dado estranho do banco é ignorado). */
export function vinculosDoItem(item: object | null | undefined): VinculoServicoPeca[] {
  const bruto = (item as { vinculos_servico?: unknown } | null | undefined)?.vinculos_servico;
  if (!Array.isArray(bruto)) return [];
  return bruto.flatMap((v: { linha_id?: unknown; quantidade?: unknown } | null) =>
    v && typeof v.linha_id === "string" && v.linha_id !== "" ? [{ linha_id: v.linha_id, quantidade: inteiro(v.quantidade, 0) }] : [],
  );
}

/** Campo pronto para gravar; sem vínculo, nenhuma chave (a OS sai idêntica à de antes). */
export function camposVinculoParaGravar(item: object): { vinculos_servico?: VinculoServicoPeca[] } {
  const vinculos = vinculosDoItem(item);
  return vinculos.length > 0 ? { vinculos_servico: vinculos } : {};
}

const comVinculos = <P extends ProdutoUtilizado>(item: P, vinculos: VinculoServicoPeca[]): P => {
  const { vinculos_servico: _antes, ...resto } = item;
  return (vinculos.length > 0 ? { ...resto, vinculos_servico: vinculos } : resto) as P;
};

const comQuantidade = <P extends ProdutoUtilizado>(item: P, quantidade: number): P => ({
  ...item,
  quantidade,
  preco_total: centavos((Number(item.preco_unitario) || 0) * quantidade),
});

const totalVinculado = (vinculos: VinculoServicoPeca[]): number => vinculos.reduce((s, v) => s + v.quantidade, 0);

/** Item do cadastro que vai para a OS. */
export interface ItemParaVincular {
  id: string;
  nome: string;
  tipo: "produto" | "peca";
  preco: number;
  custo: number;
  /** Estoque atual. */
  quantidade: number;
}

/**
 * O que fazer quando a peça já está na lista da OS:
 *   usar_existente  é a mesma unidade: não muda quantidade, preço nem estoque;
 *   mais_unidades   o serviço usa outra unidade: soma na mesma linha.
 */
export type ModoPecaRepetida = "usar_existente" | "mais_unidades";

export interface OpcoesVinculo {
  linhaId: string;
  /** Unidades que o serviço usa. */
  quantidade?: number;
  /** Preço cobrado só nesta OS; ausente = o do cadastro. Ignorado se a peça já está na OS. */
  preco?: number;
  modo?: ModoPecaRepetida;
}

export function vincularPeca(
  produtos: readonly ProdutoUtilizado[],
  item: ItemParaVincular,
  { linhaId, quantidade = 1, preco, modo = "usar_existente" }: OpcoesVinculo,
): ProdutoUtilizado[] {
  const unidades = inteiro(quantidade, 1);
  if (!produtos.some((p) => p.id === item.id)) {
    const cadastro = Number(item.preco) || 0;
    const cobrado = preco !== undefined && Number.isFinite(preco) && preco >= 0 ? centavos(preco) : cadastro;
    return [...produtos, {
      id: item.id,
      nome: item.nome,
      tipo: item.tipo,
      quantidade: unidades,
      preco_unitario: cobrado,
      custo_unitario: Number(item.custo) || 0,
      preco_total: centavos(cobrado * unidades),
      estoque_disponivel: Number(item.quantidade) || 0,
      preco_cadastro: cadastro,
      preco_editado: cobrado !== cadastro,
      vinculos_servico: [{ linha_id: linhaId, quantidade: unidades }],
    }];
  }
  return produtos.map((p) => {
    if (p.id !== item.id) return p;
    const atuais = vinculosDoItem(p);
    const desteServico = atuais.find((v) => v.linha_id === linhaId)?.quantidade ?? 0;
    const outros = atuais.filter((v) => v.linha_id !== linhaId);
    if (modo === "mais_unidades") {
      return comVinculos(comQuantidade(p, p.quantidade + unidades), [...outros, { linha_id: linhaId, quantidade: desteServico + unidades }]);
    }
    const livres = Math.max(0, p.quantidade - totalVinculado(outros));
    return comVinculos(p, [...outros, { linha_id: linhaId, quantidade: Math.min(unidades, livres) }]);
  });
}

/** Itens da OS usados por uma linha de serviço. */
export function itensDoServico(produtos: readonly ProdutoUtilizado[], linhaId: string): { item: ProdutoUtilizado; quantidade: number }[] {
  return produtos.flatMap((item) => {
    const vinculo = vinculosDoItem(item).find((v) => v.linha_id === linhaId);
    return vinculo ? [{ item, quantidade: vinculo.quantidade }] : [];
  });
}

/**
 * Serviço removido da OS. `removerPeca`: tira também as unidades que eram dele (e a linha,
 * se não sobrar nenhuma); senão a peça fica na OS, só sem a etiqueta.
 */
export function desvincularServico(produtos: readonly ProdutoUtilizado[], linhaId: string, removerPeca: boolean): ProdutoUtilizado[] {
  return produtos.flatMap((p) => {
    const vinculos = vinculosDoItem(p);
    const deste = vinculos.find((v) => v.linha_id === linhaId);
    if (!deste) return [p];
    const outros = vinculos.filter((v) => v.linha_id !== linhaId);
    if (!removerPeca || deste.quantidade === 0) return [comVinculos(p, outros)];
    const restam = p.quantidade - deste.quantidade;
    return restam >= 1 ? [comVinculos(comQuantidade(p, restam), outros)] : [];
  });
}

/** Quantidade do serviço mudou: a peça dele acompanha na mesma proporção (2x troca = 2 peças). */
export function acompanharQuantidadeServico(produtos: readonly ProdutoUtilizado[], linhaId: string, de: number, para: number): ProdutoUtilizado[] {
  const antes = inteiro(de, 1), depois = inteiro(para, 1);
  if (antes === depois) return [...produtos];
  return produtos.map((p) => {
    const vinculos = vinculosDoItem(p);
    const deste = vinculos.find((v) => v.linha_id === linhaId);
    // Quem mudou a quantidade da peça à mão manda: aí ela não acompanha mais.
    if (!deste || deste.quantidade !== antes) return p;
    return comVinculos(comQuantidade(p, p.quantidade + depois - antes), vinculos.map((v) => (v === deste ? { ...v, quantidade: depois } : v)));
  });
}

/** Quantidade da peça mudou na lista: os vínculos nunca passam do que existe. */
export function mudarQuantidadeItem(item: ProdutoUtilizado, quantidade: number): ProdutoUtilizado {
  const novo = comQuantidade(item, inteiro(quantidade, 1));
  const vinculos = vinculosDoItem(item);
  if (vinculos.length === 0) return novo;
  let sobra = novo.quantidade;
  return comVinculos(novo, vinculos.map((v) => {
    const cabe = Math.min(v.quantidade, sobra);
    sobra -= cabe;
    return { ...v, quantidade: cabe };
  }));
}

interface LinhaServicoLida {
  nome?: string | null;
  linha_id?: string | null;
  peca_id?: string | null;
  peca_repassada?: boolean | null;
  linha_os?: { linha_id?: string | null } | null;
}

/** linha_id da linha salva (topo) ou do formulário (linha_os). */
const linhaIdDe = (s: LinhaServicoLida): string => s.linha_id || s.linha_os?.linha_id || "";

/** Nomes dos serviços que usam o item, para a etiqueta. Serviço que saiu da OS não aparece. */
export function servicosDoItem(item: object, servicos: readonly object[]): string[] {
  return vinculosDoItem(item).flatMap((v) => {
    const nome = String((servicos as LinhaServicoLida[]).find((s) => linhaIdDe(s) === v.linha_id)?.nome ?? "").trim();
    return nome ? [nome] : [];
  });
}

/**
 * Serviço antigo que já cobra esta peça pelo custo (peca_repassada). Lançá-la também na
 * lista cobraria duas vezes: a tela avisa.
 */
export function servicoQueRepassaPeca(servicos: readonly object[], itemId: string): string | null {
  const achado = (servicos as LinhaServicoLida[]).find((s) => s.peca_repassada === true && s.peca_id === itemId);
  return achado ? String(achado.nome ?? "").trim() || "serviço" : null;
}

/** Peça do estoque escolhida no cadastro do serviço (servicos.peca_estoque_id / produto_estoque_id). */
export function pecaDoCadastro(servico: object): { id: string; tipo: "peca" | "produto" } | null {
  const s = servico as { peca_estoque_id?: string | null; produto_estoque_id?: string | null };
  if (s.peca_estoque_id) return { id: s.peca_estoque_id, tipo: "peca" };
  if (s.produto_estoque_id) return { id: s.produto_estoque_id, tipo: "produto" };
  return null;
}

/** Colunas do vínculo para gravar no cadastro do serviço (sempre no máximo uma preenchida). */
export function colunasPecaDoCadastro(item: { id: string; tipo: "peca" | "produto" } | null) {
  return {
    peca_estoque_id: item?.tipo === "peca" ? item.id : null,
    produto_estoque_id: item?.tipo === "produto" ? item.id : null,
  };
}
