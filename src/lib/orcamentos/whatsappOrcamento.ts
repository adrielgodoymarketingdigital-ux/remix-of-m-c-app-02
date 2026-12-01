/**
 * Envio do orçamento pelo WhatsApp: número, texto da mensagem e link wa.me.
 * Sem React e sem alias: testado com Deno em scripts/testes-orcamento-whatsapp/.
 *
 * Número: a MESMA regra do painel admin e do n8n (numeroWhatsAppAdmin): só
 * dígitos, "55" na frente a menos que já comece com 55, e 10/11 dígitos
 * (DDD + número) sempre ganham o 55, inclusive DDD 55.
 *
 * Texto (Fase 1): fixo, montado a partir das chaves de i18n
 * comum.orcamentos.whatsapp.mensagem.* (pt-BR e es). Quem chama passa a função
 * de tradução e os formatadores de moeda/data da conta. Fase 2 (modelo
 * editável em Configurações) troca só a origem dos textos: as mesmas variáveis
 * (nome, numero, itens, desconto, total, validade, loja) já saem prontas em
 * variaveisMensagemOrcamento.
 */
import { numeroWhatsAppAdmin } from "../whatsappNumeroAdmin.ts";
import { diaBrasilia } from "./listaOrcamentosDesktop.ts";

/** Quantas linhas de item entram no texto; o resto vira "+ N itens". */
export const MAX_ITENS_MENSAGEM = 5;
/** Descrição de item mais longa que isso é cortada com "…" (o link wa.me tem limite prático). */
export const MAX_DESCRICAO_ITEM = 60;

export interface ItemParaMensagem {
  descricao: string;
  quantidade: number;
  valor_total: number;
}

export interface OrcamentoParaMensagem {
  numero_orcamento: string;
  cliente_nome?: string | null;
  itens?: ItemParaMensagem[] | null;
  desconto?: number | null;
  valor_total: number;
  data_validade?: string | null;
  validade_dias?: number | null;
}

/** Chaves (relativas a comum.orcamentos.whatsapp.mensagem) que o texto usa. */
export type ChaveMensagem =
  | "saudacaoNome"
  | "saudacao"
  | "abertura"
  | "item"
  | "itemQuantidade"
  | "maisItens"
  | "desconto"
  | "total"
  | "validadeData"
  | "validadeDias"
  | "convite"
  | "assinatura";

export type Traduzir = (chave: ChaveMensagem, vars?: Record<string, string | number>) => string;

export interface FormatosMensagem {
  moeda: (valor: number) => string;
  /** Recebe o dia "YYYY-MM-DD" (já no calendário de Brasília). */
  data: (diaISO: string) => string;
}

const umaLinha = (v: string | null | undefined): string => (v ?? "").replace(/\s+/g, " ").trim();

/** Primeiro nome para a saudação ("Maria da Silva" → "Maria"); vazio sem nome. */
export function primeiroNome(nome: string | null | undefined): string {
  return umaLinha(nome).split(" ")[0] ?? "";
}

function cortar(texto: string, max: number): string {
  const chars = Array.from(texto);
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : texto;
}

/** Dia de validade no calendário de Brasília; aceita timestamp ou "YYYY-MM-DD". */
export function diaValidade(dataValidade: string | null | undefined): string | null {
  if (!dataValidade) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(dataValidade) ? dataValidade : diaBrasilia(dataValidade);
}

/** Valores que entram no texto; a Fase 2 usa os mesmos para preencher o modelo da loja. */
export function variaveisMensagemOrcamento(
  o: OrcamentoParaMensagem,
  loja: string | null | undefined,
  t: Traduzir,
  f: FormatosMensagem,
) {
  const itens = (o.itens ?? []).filter((i) => umaLinha(i.descricao) !== "");
  const linhas = itens.slice(0, MAX_ITENS_MENSAGEM).map((i) => {
    const descricao = cortar(umaLinha(i.descricao), MAX_DESCRICAO_ITEM);
    const valor = f.moeda(Number(i.valor_total) || 0);
    return i.quantidade > 1
      ? t("itemQuantidade", { quantidade: i.quantidade, descricao, valor })
      : t("item", { descricao, valor });
  });
  const restantes = itens.length - linhas.length;
  if (restantes > 0) linhas.push(t("maisItens", { count: restantes }));

  const dia = diaValidade(o.data_validade);
  const dias = Number(o.validade_dias) || 0;
  const validade = dia
    ? t("validadeData", { data: f.data(dia) })
    : dias > 0
      ? t("validadeDias", { count: dias })
      : "";

  const desconto = Number(o.desconto) || 0;
  return {
    nome: primeiroNome(o.cliente_nome),
    numero: umaLinha(o.numero_orcamento),
    itens: linhas.join("\n"),
    desconto: desconto > 0 ? f.moeda(desconto) : "",
    total: f.moeda(Number(o.valor_total) || 0),
    validade,
    loja: umaLinha(loja),
  };
}

/** Texto pronto da mensagem (Fase 1: fixo, com as variáveis do orçamento). */
export function montarMensagemOrcamento(
  o: OrcamentoParaMensagem,
  loja: string | null | undefined,
  t: Traduzir,
  f: FormatosMensagem,
): string {
  const v = variaveisMensagemOrcamento(o, loja, t, f);
  const blocos: string[] = [
    [v.nome ? t("saudacaoNome", { nome: v.nome }) : t("saudacao"), t("abertura", { numero: v.numero })].join("\n"),
  ];
  if (v.itens) blocos.push(v.itens);
  blocos.push(
    [v.desconto ? t("desconto", { valor: v.desconto }) : "", t("total", { valor: v.total }), v.validade]
      .filter(Boolean)
      .join("\n"),
  );
  blocos.push(t("convite"));
  if (v.loja) blocos.push(t("assinatura", { loja: v.loja }));
  return blocos.join("\n\n");
}

export type SituacaoTelefone = "vazio" | "valido" | "invalido";

/** Telefone digitado/cadastrado: vazio, válido (vira 55 + DDD + número) ou incompleto. */
export function situacaoTelefone(telefone: string | null | undefined): SituacaoTelefone {
  const numero = numeroWhatsAppAdmin(telefone);
  if (!numero) return "vazio";
  return numero.length >= 12 && numero.length <= 13 ? "valido" : "invalido";
}

/**
 * Link wa.me com o texto. Sem número válido o link sai sem destino
 * (https://wa.me/?text=...): o WhatsApp pede para escolher o contato.
 */
export function linkWhatsAppOrcamento(telefone: string | null | undefined, mensagem: string): string {
  const numero = situacaoTelefone(telefone) === "valido" ? numeroWhatsAppAdmin(telefone) : null;
  return `https://wa.me/${numero ?? ""}?text=${encodeURIComponent(mensagem)}`;
}

/** Nome do PDF anexado/baixado: o padrão do "Imprimir PDF", sem caracteres proibidos em nome de arquivo. */
export function nomeArquivoPDFOrcamento(numero: string): string {
  const limpo = umaLinha(numero).replace(/[\\/:*?"<>|]+/g, "-");
  return `orcamento-${limpo || "sem-numero"}.pdf`;
}

export type ModoEnvio = "compartilhar" | "link";

/**
 * Celular com compartilhamento de arquivo (navigator.canShare({files})) →
 * menu nativo com PDF + texto. Senão → wa.me com o texto + PDF baixado.
 */
export function modoEnvio(p: { celular: boolean; podeCompartilharArquivo: boolean }): ModoEnvio {
  return p.celular && p.podeCompartilharArquivo ? "compartilhar" : "link";
}
