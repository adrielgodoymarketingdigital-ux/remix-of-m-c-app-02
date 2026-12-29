/**
 * Dados fiscais de um item avulso da OS (fase 5B): regras puras do diálogo
 * "Informar dados fiscais". O servidor (os_item_avulso_dados_fiscais) valida de
 * novo; isto só evita ida ao banco com dado errado e traduz os erros.
 *
 * Sem imports "@/": testado com node --test (itemAvulsoFiscal.test.ts).
 */

/** "não informado" / "tem" / "não tem". */
export type NotaEntradaTriestado = "nao_informado" | "sim" | "nao";

export const notaEntradaDeBanco = (v: boolean | null | undefined): NotaEntradaTriestado =>
  v === true ? "sim" : v === false ? "nao" : "nao_informado";

export const notaEntradaParaBanco = (v: NotaEntradaTriestado): boolean | null =>
  v === "sim" ? true : v === "nao" ? false : null;

/**
 * Cadastro de produto/peça: "tem nota fiscal de entrada" só vai no payload
 * quando mudou (como o estoque mínimo). Sem mudança = {} (a coluna nem é citada).
 * original undefined = item novo (vai só se o usuário escolheu sim/não).
 */
export function notaEntradaParaEnviar(
  original: boolean | null | undefined,
  escolhido: NotaEntradaTriestado,
): { tem_nota_entrada?: boolean | null } {
  const novo = notaEntradaParaBanco(escolhido);
  const antes = original === true || original === false ? original : null;
  return novo === antes ? {} : { tem_nota_entrada: novo };
}

/** NCM só com dígitos (aceita "8517.13.00", "8517 13 00", "8517-13-00"). */
export const normalizarNcm = (v: string): string => v.replace(/[.\s-]/g, "");

export interface FormLinhaAvulso {
  ncm: string;
  unidade: string;
  /** "" = nenhum. */
  perfil_tributario_id: string;
  nota_entrada: NotaEntradaTriestado;
}

export type DadosItemAvulso =
  | { modo: "vincular"; peca_id: string }
  | { modo: "linha"; ncm: string; unidade: string; perfil_tributario_id: string | null; tem_nota_entrada: boolean | null };

/** Campos do modo "linha" com erro (o texto vem do i18n: nfse.os.produtos.dadosFiscais.erroCampo.*). */
export type ErroCampoLinha = "ncm" | "unidade";

/** Valida o modo "linha". NCM 8 dígitos e unidade 1-6 letras/números são obrigatórios; perfil e nota, não. */
export function validarLinhaAvulso(f: FormLinhaAvulso):
  | { ok: true; dados: DadosItemAvulso }
  | { ok: false; erros: ErroCampoLinha[] } {
  const erros: ErroCampoLinha[] = [];
  const ncm = normalizarNcm(f.ncm);
  if (!/^\d{8}$/.test(ncm)) erros.push("ncm");
  const unidade = f.unidade.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,6}$/.test(unidade)) erros.push("unidade");
  if (erros.length > 0) return { ok: false, erros };
  return {
    ok: true,
    dados: {
      modo: "linha",
      ncm,
      unidade,
      perfil_tributario_id: f.perfil_tributario_id.trim() || null,
      tem_nota_entrada: notaEntradaParaBanco(f.nota_entrada),
    },
  };
}

export type ErroItemFiscal =
  | "nao_autenticado"
  | "os_nao_encontrada"
  | "nota_existente"
  | "item_nao_encontrado"
  | "item_nao_avulso"
  | "dados_invalidos"
  | "peca_invalida"
  | "ncm_invalido"
  | "unidade_invalida"
  | "perfil_invalido"
  | "st_invalido"
  | "desconhecido";

const CODIGOS: ErroItemFiscal[] = [
  "nao_autenticado", "os_nao_encontrada", "nota_existente", "item_nao_encontrado", "item_nao_avulso",
  "dados_invalidos", "peca_invalida", "ncm_invalido", "unidade_invalida", "perfil_invalido", "st_invalido",
];

/** Código "os_item_fiscal:<código>" da mensagem do banco; função ausente/outros = "desconhecido". Texto: i18n dadosFiscais.erros.* */
export function codigoErroItemFiscal(mensagem: string | null | undefined): ErroItemFiscal {
  const m = /os_item_fiscal:([a-z_]+)/.exec(mensagem ?? "");
  return m && (CODIGOS as string[]).includes(m[1]) ? (m[1] as ErroItemFiscal) : "desconhecido";
}

/** Texto da busca de peça para o ilike: sem curingas do usuário, aparado. Vazio/curto = não busca. */
export function termoBuscaPeca(v: string): string | null {
  const t = v.replace(/[%_\\]/g, " ").replace(/\s+/g, " ").trim();
  return t.length >= 2 ? t : null;
}
