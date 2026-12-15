/**
 * Cliente no PDV (components/pdv/SelecionadorCliente.tsx): busca das sugestões
 * e documento mostrado na linha do cliente. Módulo puro, testado com Deno em
 * scripts/testes-pdv-cliente-cnpj/.
 *
 * O cadastro rápido usa o mesmo campo único "CPF / CNPJ" de Clientes e da OS
 * (mascararDocumento / documentoParaColunas em lib/clientes/dadosCliente.ts).
 */
import { documentoDoCliente } from "../clientes/dadosCliente.ts";
import { formatarDocumento } from "../formatarDocumento.ts";

export interface ClienteBuscaPDV {
  nome: string;
  telefone?: string | null;
  cpf?: string | null;
  cnpj?: string | null;
}

/** Quantas sugestões o PDV mostra. */
export const LIMITE_SUGESTOES_CLIENTE = 5;

/** Termo só com números e pontuação de documento/telefone ("12.345.678/0001-95", "123 456"). */
const SO_NUMEROS = /^[\d\s.\-/()+]+$/;

const apenasDigitos = (valor: string | null | undefined) => (valor ?? "").replace(/\D/g, "");

/**
 * Sugestões da busca de cliente do PDV. Nome e telefone casam como antes
 * (trecho do texto, nome sem diferenciar maiúsculas). CPF e CNPJ casam pelo
 * trecho digitado e, se o termo só tiver números e pontuação, pelos dígitos:
 * "12345678000195" acha "12.345.678/0001-95" e vice-versa.
 */
export function filtrarClientesPDV<T extends ClienteBuscaPDV>(
  clientes: T[],
  termoBusca: string,
  limite = LIMITE_SUGESTOES_CLIENTE,
): T[] {
  if (!termoBusca.trim()) return [];
  const termo = termoBusca.toLowerCase();
  const digitos = SO_NUMEROS.test(termoBusca.trim()) ? apenasDigitos(termoBusca) : "";
  return clientes
    .filter(
      (c) =>
        c.nome.toLowerCase().includes(termo) ||
        !!c.telefone?.includes(termo) ||
        !!c.cpf?.toLowerCase().includes(termo) ||
        !!c.cnpj?.toLowerCase().includes(termo) ||
        (digitos !== "" &&
          (apenasDigitos(c.cpf).includes(digitos) || apenasDigitos(c.cnpj).includes(digitos))),
    )
    .slice(0, limite);
}

/**
 * Documento a mostrar: o CPF ou, sem CPF, o CNPJ, formatado como nas impressões
 * (formatarDocumento: 11 ou 14 dígitos ganham a máscara; outro formato fica como está).
 */
export function documentoExibicaoPDV(cliente: { cpf?: string | null; cnpj?: string | null } | null | undefined): string {
  return formatarDocumento(documentoDoCliente(cliente).trim());
}
