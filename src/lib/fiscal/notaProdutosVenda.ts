/**
 * Nota de PRODUTOS da VENDA DO PDV (Fiscal 9): lê as linhas de `vendas` de um
 * grupo_venda (uma linha por item) e entrega itens, pagamentos e as pendências que só
 * a venda tem. O resto da regra (NCM, perfil, CSC, série...) é o MESMO da OS:
 * situacaoNotaItens, em notaProdutosOS.ts.
 *
 * Total da nota = soma dos itens − desconto, em centavos. O desconto é dividido
 * proporcionalmente ao valor de cada item e a sobra do arredondamento vai para o último.
 *
 * ESTE ARQUIVO EXISTE EM DOIS LUGARES, IGUAIS: src/lib/fiscal/notaProdutosVenda.ts
 * (tela) e supabase/functions/_shared/fiscal/notaProdutosVenda.ts (servidor, que é
 * quem decide). Mudou um, copie para o outro (notaProdutosCopia.test.ts).
 */
import {
  type EntradaSituacaoItens,
  type ItemNotaProdutosOS,
  metodoDaForma,
  type PagamentoNota,
  type PendenciaProdutos,
  situacaoNotaItens,
  type SituacaoNotaProdutos,
} from "./notaProdutosOS.ts";
import { cnpjValido, cpfValido } from "./reformaTributaria.ts";

/** Colunas de `vendas` que a nota usa. */
export interface LinhaVendaNota {
  tipo: string | null;
  produto_id?: string | null;
  peca_id?: string | null;
  dispositivo_id?: string | null;
  quantidade: number | string | null;
  /** Total BRUTO do item (o desconto fica à parte). */
  total: number | string | null;
  valor_desconto_manual?: number | string | null;
  valor_desconto_cupom?: number | string | null;
  valor_troca?: number | string | null;
  forma_pagamento: string | null;
  segunda_forma_pagamento?: string | null;
  /** Sem troca, o PDV repete aqui o valor CHEIO da 2ª forma em todos os itens. */
  valor_segunda_forma?: number | string | null;
  total_parcelas?: number | null;
  /** Nome do item, com "[forma:X]" no fim quando a forma é personalizada. */
  observacoes?: string | null;
  cancelada?: boolean | null;
  deleted_at?: string | null;
}

export const COLUNAS_VENDA_NOTA =
  "tipo,produto_id,peca_id,dispositivo_id,quantidade,total,valor_desconto_manual,valor_desconto_cupom,valor_troca,forma_pagamento,segunda_forma_pagamento,valor_segunda_forma,total_parcelas,observacoes,cancelada,deleted_at";

/** Linha auxiliar da 2ª forma de pagamento: não é item. */
const SECUNDARIA = "pagamento_duplo_secundario";
const A_RECEBER = ["a_receber", "a_prazo"];

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const cent = (v: unknown): number => Math.round(num(v) * 100);
const texto = (v: unknown): string => String(v ?? "").trim();

/**
 * Divide o desconto (centavos) na proporção do valor de cada item. Soma exata: a sobra
 * vai para o último item. Se passar do valor dele, o excesso volta para os anteriores,
 * para nenhum item ficar negativo.
 */
export function ratearDesconto(brutos: readonly number[], desconto: number): number[] {
  const soma = brutos.reduce((t, b) => t + b, 0);
  const total = Math.min(Math.max(desconto, 0), soma);
  if (total === 0) return brutos.map(() => 0);
  const partes = brutos.map((b, i) => (i === brutos.length - 1 ? 0 : Math.floor((total * b) / soma)));
  let sobra = total - partes.reduce((t, p) => t + p, 0);
  for (let i = brutos.length - 1; i >= 0 && sobra > 0; i--) {
    const cabe = Math.min(sobra, brutos[i] - partes[i]);
    partes[i] += cabe;
    sobra -= cabe;
  }
  return partes;
}

export interface VendaParaNota {
  itens: ItemNotaProdutosOS[];
  /** Soma exatamente o valor da nota. null = forma que a nota não aceita ou valores que não fecham. */
  pagamentos: PagamentoNota[] | null;
  /** Pendências que só a venda tem. */
  proprias: PendenciaProdutos[];
}

/** Uma ou duas formas (dinheiro, pix, débito, crédito) somando o total, em centavos. */
function pagamentosDaVenda(linhas: readonly LinhaVendaNota[], total: number): PagamentoNota[] | null {
  const primeiras = [...new Set(linhas.map((l) => texto(l.forma_pagamento)))];
  const segundas = [...new Set(linhas.map((l) => texto(l.segunda_forma_pagamento)))];
  if (primeiras.length !== 1 || segundas.length !== 1 || total <= 0) return null;
  const primeira = metodoDaForma(primeiras[0]);
  if (!primeira) return null;
  if (!segundas[0]) return [{ metodo: primeira, valor: total / 100 }];
  const segunda = metodoDaForma(segundas[0]);
  const valores = [...new Set(linhas.map((l) => cent(l.valor_segunda_forma)))];
  if (!segunda || valores.length !== 1 || valores[0] <= 0 || valores[0] >= total) return null;
  if (segunda === primeira) return [{ metodo: primeira, valor: total / 100 }];
  return [{ metodo: primeira, valor: (total - valores[0]) / 100 }, { metodo: segunda, valor: valores[0] / 100 }];
}

export function vendaParaNota(todas: readonly LinhaVendaNota[]): VendaParaNota {
  const linhas = todas.filter((l) => texto(l.observacoes) !== SECUNDARIA);
  const brutos = linhas.map((l) => cent(l.total));
  const bruto = brutos.reduce((t, b) => t + b, 0);
  // O PDV divide o desconto em partes iguais sem arredondar: arredonda só o TOTAL (o que o cliente pagou).
  const desconto = linhas.reduce((t, l) => t + num(l.valor_desconto_manual) + num(l.valor_desconto_cupom), 0);
  const total = Math.min(bruto, Math.max(0, Math.round(bruto - desconto * 100)));
  const partes = ratearDesconto(brutos, bruto - total);

  const itens: ItemNotaProdutosOS[] = [];
  const aparelhos: string[] = [];
  linhas.forEach((l, i) => {
    const nome = texto(l.observacoes).replace(/\s*\[forma:[^\]]*\]\s*$/, "") || "Item";
    if (l.tipo === "dispositivo" || l.dispositivo_id) {
      aparelhos.push(nome);
      return;
    }
    itens.push({
      id: texto(l.peca_id) || texto(l.produto_id),
      nome,
      tipo: l.peca_id ? "peca" : "produto",
      origem: "estoque",
      quantidade: num(l.quantidade) > 0 ? num(l.quantidade) : 1,
      valor: (brutos[i] - partes[i]) / 100,
      ...(partes[i] > 0 ? { desconto: partes[i] / 100 } : {}),
      pecaOrigemId: null,
      fiscalLinha: null,
      icmsSt: null,
    });
  });

  const proprias: PendenciaProdutos[] = [];
  if (todas.some((l) => l.cancelada === true || !!l.deleted_at)) proprias.push({ codigo: "venda_cancelada" });
  if (
    todas.some((l) => A_RECEBER.includes(texto(l.forma_pagamento)) || A_RECEBER.includes(texto(l.segunda_forma_pagamento)) || num(l.total_parcelas) > 1)
  ) proprias.push({ codigo: "venda_a_receber" });
  if (todas.some((l) => num(l.valor_troca) > 0)) proprias.push({ codigo: "venda_com_troca" });
  if (aparelhos.length > 0) proprias.push({ codigo: "aparelho", itens: aparelhos });
  return { itens, pagamentos: pagamentosDaVenda(linhas, total), proprias };
}

/** Documento preenchido e errado: na venda do PDV bloqueia (não vira nota sem destinatário em silêncio). */
export function documentoClienteInvalido(c: { cpf?: string | null; cnpj?: string | null } | null | undefined): boolean {
  const cpf = texto(c?.cpf);
  const cnpj = texto(c?.cnpj);
  return (cpf !== "" && !cpfValido(cpf) && !cnpjValido(cpf)) || (cnpj !== "" && !cnpjValido(cnpj));
}

export interface EntradaSituacaoVenda extends Omit<EntradaSituacaoItens, "itens" | "comDesconto" | "proprias" | "emissao"> {
  venda: VendaParaNota;
  emissao: { perfis: NonNullable<EntradaSituacaoItens["emissao"]>["perfis"]; ufLoja: string | null };
}

/** Valor, itens e "O que falta" da nota de produtos da venda do PDV. */
export function situacaoNotaVenda({ venda, ...e }: EntradaSituacaoVenda): SituacaoNotaProdutos {
  // A receber e troca já dizem por que o pagamento não serve: não repete.
  const pagamentoExplicado = venda.proprias.some((p) => p.codigo === "venda_a_receber" || p.codigo === "venda_com_troca");
  return situacaoNotaItens({
    ...e,
    itens: venda.itens,
    proprias: [...venda.proprias, ...(documentoClienteInvalido(e.cliente) ? [{ codigo: "cliente_documento_invalido" as const }] : [])],
    emissao: { ...e.emissao, pagamentoDefinido: pagamentoExplicado || venda.pagamentos !== null },
  });
}
