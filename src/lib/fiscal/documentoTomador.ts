/**
 * Campo "CPF ou CNPJ do cliente" da caixa da NFS-e na OS (tomador obrigatório
 * em 2027). Puro, sem banco: a gravação fica em useSalvarDocumentoTomador.
 * Reaproveita a máscara e a regra de colunas do cadastro de cliente
 * (src/lib/clientes/dadosCliente.ts), então o documento fica gravado igual ao
 * que o formulário de Clientes grava.
 */
import { documentoParaColunas, mascararDocumento } from "../clientes/dadosCliente.ts";
import { documentoTomadorValido } from "./reformaTributaria.ts";

const soDigitos = (v: string): string => v.replace(/\D/g, "");

/** Máscara enquanto digita: até 11 dígitos CPF, acima disso CNPJ (máx. 14). */
export const mascaraDocumentoTomador = (valor: string): string => mascararDocumento(soDigitos(valor).slice(0, 14));

/** Mostrar "inválido": só depois de sair do campo (ou tentar salvar) e com algo digitado. */
export const documentoTomadorComErro = (valor: string, tocado: boolean): boolean =>
  tocado && soDigitos(valor).length > 0 && !documentoTomadorValido(valor);

/**
 * Só a coluna do documento digitado (cpf OU cnpj), com máscara, como o cadastro
 * de Clientes grava. A outra coluna e o resto do cliente não são tocados.
 * null = documento inválido (nada é gravado).
 */
export function colunaDocumentoTomador(
  valor: string,
  atual?: { cpf?: string | null; cnpj?: string | null } | null,
): { cpf: string } | { cnpj: string } | null {
  if (!documentoTomadorValido(valor)) return null;
  const doc = mascaraDocumentoTomador(valor);
  const { cpf, cnpj } = documentoParaColunas(doc, atual);
  return soDigitos(doc).length === 14 ? { cnpj } : { cpf };
}
