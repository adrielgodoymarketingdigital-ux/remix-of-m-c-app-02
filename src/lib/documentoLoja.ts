/**
 * Documento da loja (Configurações › Perfil da loja): CNPJ ou CPF.
 *
 * O CPF mora em configuracoes_loja.cpf e o CNPJ em configuracoes_loja.cnpj; quem
 * decide qual vale é configuracoes_loja.tipo_documento ('cnpj' | 'cpf', padrão
 * 'cnpj'). Linha sem tipo_documento (antes da migration) = CNPJ, igual a hoje.
 *
 * Com o perfil em CPF, o cnpj antigo da linha (se houver) NÃO aparece nas
 * impressões nem vale para o fiscal. Pura: sem React nem Supabase.
 */
import { formatarDocumento } from "./formatarDocumento.ts";

export type TipoDocumentoLoja = "cnpj" | "cpf";

export interface DocumentoDaLoja {
  cnpj?: string | null;
  cpf?: string | null;
  tipo_documento?: string | null;
}

export function tipoDocumentoLoja(loja: DocumentoDaLoja | null | undefined): TipoDocumentoLoja {
  return loja?.tipo_documento === "cpf" ? "cpf" : "cnpj";
}

export function rotuloDocumentoLoja(loja: DocumentoDaLoja | null | undefined): "CNPJ" | "CPF" {
  return tipoDocumentoLoja(loja) === "cpf" ? "CPF" : "CNPJ";
}

/** Valor do documento que vale (sem formatar), "" se vazio. */
export function valorDocumentoLoja(loja: DocumentoDaLoja | null | undefined): string {
  const valor = tipoDocumentoLoja(loja) === "cpf" ? loja?.cpf : loja?.cnpj;
  return String(valor ?? "").trim();
}

/**
 * Valor para exibição. CPF sai sempre formatado (gravado só com dígitos);
 * CNPJ segue o `formatarCnpj` de quem chama, para cada impressão continuar
 * exatamente como era (algumas formatavam, outras imprimiam como gravado).
 */
export function documentoLojaExibicao(
  loja: DocumentoDaLoja | null | undefined,
  formatarCnpj = true,
): string {
  const valor = valorDocumentoLoja(loja);
  if (!valor) return "";
  if (tipoDocumentoLoja(loja) === "cpf" || formatarCnpj) return formatarDocumento(valor);
  return valor;
}

/** "CNPJ: 00.000.000/0000-00" ou "CPF: 000.000.000-00"; "" sem documento. */
export function linhaDocumentoLoja(
  loja: DocumentoDaLoja | null | undefined,
  formatarCnpj = true,
): string {
  const valor = documentoLojaExibicao(loja, formatarCnpj);
  return valor ? `${rotuloDocumentoLoja(loja)}: ${valor}` : "";
}

/** Só os 3 campos, para repassar a montadores de recibo sem levar a config toda. */
export function camposDocumentoLoja(loja: DocumentoDaLoja | null | undefined): Required<DocumentoDaLoja> {
  return {
    cnpj: loja?.cnpj ?? null,
    cpf: loja?.cpf ?? null,
    tipo_documento: tipoDocumentoLoja(loja),
  };
}

/**
 * Variáveis do termo de garantia ({{loja_cnpj}}): o valor do documento que vale
 * e o tipo, para formatarTermoDispositivo trocar o rótulo "CNPJ:" por "CPF:".
 */
export function varsTermoDocumentoLoja(loja: DocumentoDaLoja | null | undefined): {
  loja_cnpj: string | undefined;
  loja_documento_tipo: TipoDocumentoLoja;
} {
  return { loja_cnpj: valorDocumentoLoja(loja) || undefined, loja_documento_tipo: tipoDocumentoLoja(loja) };
}
