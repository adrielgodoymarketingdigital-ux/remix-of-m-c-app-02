/**
 * Reforma tributária na NFS-e (navegador): datas de corte, lista de atividades do
 * Simples Nacional e os avisos da tela da OS. A regra que vale é a do servidor
 * (supabase/functions/_shared/fiscal/reformaTributaria.ts); esta cópia só desenha
 * avisos e o seletor da tela Fiscal. Se mudar uma, mude a outra.
 *
 * Toda decisão recebe "hoje" (YYYY-MM-DD de Brasília, ex.: dataBrasiliaISO()) de
 * quem chama. Os avisos NÃO travam o botão: quem bloqueia é o servidor, com a
 * data dele (o relógio do aparelho pode estar errado).
 */

/** A partir deste dia (inclusive) a NFS-e de ME/EPP sem atividade do Simples é bloqueada. */
export const DATA_CORTE_ATIVIDADE_SIMPLES = "2026-12-25";
/** A partir deste dia (inclusive) a NFS-e sem tomador válido (nome + CPF/CNPJ) é bloqueada. */
export const DATA_CORTE_TOMADOR_OBRIGATORIO = "2027-01-01";

/** Valores aceitos de simplesNacionalActivity na NFS-e (Spedy). Nenhum é sugerido: decisão do contador. */
export const ATIVIDADES_SIMPLES_NFSE = [
  "servicesAnnexIII",
  "accountingServicesWithFixedIss",
  "servicesSubjectToFactorR",
  "municipalPassengerTransport",
  "movableGoodsRentalAndServicesWithoutIss",
  "civilConstructionAnnexIII",
  "civilConstructionAnnexIV",
  "servicesAnnexIV",
  "nonTaxedOperations",
] as const;

export type AtividadeSimplesNfse = typeof ATIVIDADES_SIMPLES_NFSE[number];

export const atividadeSimplesValida = (v: unknown): v is AtividadeSimplesNfse =>
  typeof v === "string" && (ATIVIDADES_SIMPLES_NFSE as readonly string[]).includes(v);

/** ME/EPP do Simples Nacional (MEI e lucro presumido/real não informam atividade). */
export const regimeMeEpp = (regime: unknown): boolean => regime === "simples_nacional";

/** hoje >= corte. Data ilegível conta como depois do corte (mesma falha fechada do servidor). */
export const apartirDe = (hoje: string, corte: string): boolean => !/^\d{4}-\d{2}-\d{2}$/.test(hoje) || hoje >= corte;

const soDigitos = (v: unknown): string => (typeof v === "string" ? v.replace(/\D/g, "") : "");

export function cpfValido(v: unknown): boolean {
  const d = soDigitos(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export function cnpjValido(v: unknown): boolean {
  const d = soDigitos(v);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((t, p, i) => t + Number(d[i]) * p, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

export interface ClienteTomador {
  nome?: string | null;
  cpf?: string | null;
  cnpj?: string | null;
}

/** CPF (11 dígitos) ou CNPJ (14) com dígitos verificadores certos. Aceita máscara (mesma regra do servidor). */
export function documentoTomadorValido(v: unknown): boolean {
  const d = soDigitos(v);
  if (d.length === 11) return cpfValido(d);
  if (d.length === 14) return cnpjValido(d);
  return false;
}

/** A partir de 01/01/2027 (inclusive; dia de Brasília) a NFS-e exige o tomador. */
export const tomadorObrigatorio = (dataEmissao: string): boolean => apartirDe(dataEmissao, DATA_CORTE_TOMADOR_OBRIGATORIO);

/**
 * Mesma escolha de documento do servidor (nfseRegras.ts › tomadorDoCliente):
 * o primeiro VÁLIDO entre CNPJ e CPF (que pode ter um CNPJ digitado). Válido =
 * nome preenchido + dígitos verificadores corretos.
 */
export function tomadorValidoDoCliente(c: ClienteTomador | null | undefined): boolean {
  if (!c || !String(c.nome ?? "").trim()) return false;
  return documentoTomadorValido(c.cnpj) || documentoTomadorValido(c.cpf);
}

export type AvisoReformaNfse = "atividadeSimples";

/**
 * Avisos da caixa de NFS-e na OS (chaves de nfse.os.avisos.*), na ordem em que o
 * servidor bloqueia. Só aparecem a partir das datas de corte; antes, lista vazia.
 * O tomador tem caixa própria (situacaoTomadorNfse), com o campo do documento.
 */
export function avisosReformaNfseOS(p: {
  regime: string | null | undefined;
  atividade: string | null | undefined;
  hoje: string;
}): AvisoReformaNfse[] {
  const avisos: AvisoReformaNfse[] = [];
  if (regimeMeEpp(p.regime) && !atividadeSimplesValida(p.atividade) && apartirDe(p.hoje, DATA_CORTE_ATIVIDADE_SIMPLES)) {
    avisos.push("atividadeSimples");
  }
  return avisos;
}

/**
 * Tomador da NFS-e na caixa da OS:
 *   - null: cliente ainda carregando (ou erro): nada aparece, nada trava (o servidor confere);
 *   - "ok": cliente com nome e CPF/CNPJ válido;
 *   - "pedir": falta documento válido (ou a OS não tem cliente: semCliente). `bloqueia`
 *     só a partir de 01/01/2027; antes é só o aviso, Emitir continua liberado.
 * `cliente` undefined = carregando; null = OS sem cliente cadastrado.
 */
export type SituacaoTomadorNfse = { tipo: "ok" } | { tipo: "pedir"; bloqueia: boolean; semCliente: boolean };

export function situacaoTomadorNfse(cliente: ClienteTomador | null | undefined, hoje: string): SituacaoTomadorNfse | null {
  if (cliente === undefined) return null;
  if (cliente && tomadorValidoDoCliente(cliente)) return { tipo: "ok" };
  return { tipo: "pedir", bloqueia: tomadorObrigatorio(hoje), semCliente: cliente === null };
}

/** "2027-01-01" -> "01/01/2027" (texto dos avisos sai da constante, não de data solta). */
export const dataCorteTomadorBR = (): string => DATA_CORTE_TOMADOR_OBRIGATORIO.split("-").reverse().join("/");
