import type { NotaNfseOS } from "./nfse.ts";

/**
 * Cópia privada do XML/PDF da nota (tabela notas_fiscais_arquivos, bucket privado
 * notas-fiscais-arquivos). Regras puras da tela; quem guarda é o servidor, na consulta.
 */
export type TipoArquivoNota = "xml" | "pdf" | "xml_cancelamento";

export interface CopiaNota {
  tipo: TipoArquivoNota;
  caminho: string;
}

export const BUCKET_COPIAS_NOTAS = "notas-fiscais-arquivos";
/** Bucket da fase 4 (xml_url/pdf_url): notas ainda sem a cópia nova. */
export const BUCKET_NOTAS_ANTIGO = "notas-fiscais";

type NotaComArquivos = Pick<NotaNfseOS, "status" | "xml_url" | "pdf_url">;

const temArquivos = (nota: NotaComArquivos | null): nota is NotaComArquivos =>
  nota?.status === "autorizada" || nota?.status === "cancelada";

/** De onde baixar: a cópia nova; sem ela, o arquivo antigo. null = não há arquivo. */
export function origemArquivoNota(
  nota: NotaComArquivos | null,
  copias: CopiaNota[] | null | undefined,
  tipo: TipoArquivoNota,
): { bucket: string; caminho: string } | null {
  if (!temArquivos(nota)) return null;
  const copia = copias?.find((c) => c.tipo === tipo);
  if (copia) return { bucket: BUCKET_COPIAS_NOTAS, caminho: copia.caminho };
  const antigo = tipo === "xml" ? nota.xml_url : tipo === "pdf" ? nota.pdf_url : null;
  return antigo ? { bucket: BUCKET_NOTAS_ANTIGO, caminho: antigo } : null;
}

/** Arquivos com botão de baixar, na ordem da tela. */
export function arquivosParaBaixar(nota: NotaComArquivos | null, copias: CopiaNota[] | null | undefined): TipoArquivoNota[] {
  return (["pdf", "xml", "xml_cancelamento"] as const).filter((tipo) => origemArquivoNota(nota, copias, tipo) !== null);
}

/**
 * true = nota autorizada ou cancelada sem a cópia do XML ou do PDF. Sem a lista
 * (carregando ou erro de leitura) devolve false: não afirma o que não sabe.
 */
export function copiaPendente(nota: NotaComArquivos | null, copias: CopiaNota[] | null | undefined): boolean {
  if (!temArquivos(nota) || !copias) return false;
  return (["xml", "pdf"] as const).some((tipo) => !copias.some((c) => c.tipo === tipo));
}

/** Nome do arquivo baixado: "NFS-e-123.xml", "NFC-e-45-cancelamento.xml". */
export function nomeArquivoNota(documento: string, numero: string | null | undefined, tipo: TipoArquivoNota): string {
  const n = (numero ?? "").replace(/[^0-9A-Za-z]/g, "");
  return `${documento}${n && `-${n}`}${tipo === "xml_cancelamento" ? "-cancelamento" : ""}.${tipo === "pdf" ? "pdf" : "xml"}`;
}
