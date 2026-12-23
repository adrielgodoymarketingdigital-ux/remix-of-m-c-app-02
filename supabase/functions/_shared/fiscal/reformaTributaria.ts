// Reforma tributária na NFS-e do Emissor Nacional (Spedy): datas de corte e
// regras puras de atividade do Simples Nacional e tomador obrigatório. Sem rede
// nem banco (testadas em reformaTributaria.test.ts). Toda decisão recebe "hoje"
// (YYYY-MM-DD no calendário de America/Sao_Paulo) de quem chama: nunca lê o relógio.
//
// Fonte: docs.spedy.com.br/guides/reforma-tributaria/simples-nacional e
// .../mudancas-2027 (lidas em 2026-12-21):
//   - 25/12/2026: simplesNacionalActivity obrigatório na NFS-e de ME/EPP pelo
//     Emissor Nacional (sem ela a nota é rejeitada). Fica na RAIZ do corpo da nota.
//     A Spedy NÃO tem valor padrão. MEI não informa atividade.
//   - 25/12/2026: simplesNacionalIbsCbsRegime (forma de apuração do IBS/CBS) é
//     campo da EMPRESA; a Spedy assume simplesNacional quando não informado.
//   - 01/01/2027: tomador (nome + CPF/CNPJ) obrigatório na NFS-e do Simples no
//     Emissor Nacional (informado pela Spedy; não está nas páginas lidas).
//
// Se mudar alguma coisa aqui, mude também src/lib/fiscal/reformaTributaria.ts
// (cópia do navegador, só para avisos e para o seletor da tela Fiscal).

/** A partir deste dia (inclusive) a NFS-e de ME/EPP sem atividade do Simples é bloqueada. */
export const DATA_CORTE_ATIVIDADE_SIMPLES = "2026-12-25";
/** A partir deste dia (inclusive) a NFS-e sem tomador válido (nome + CPF/CNPJ) é bloqueada. */
export const DATA_CORTE_TOMADOR_OBRIGATORIO = "2027-01-01";

/**
 * Valores aceitos de simplesNacionalActivity na NFS-e (lista da Spedy). Nenhum
 * é sugerido pelo MecApp: qual vale para a loja é decisão do contador.
 */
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

/** Forma de apuração do IBS/CBS enviada ao CRIAR empresa ME/EPP (empresas existentes não são alteradas). */
export const APURACAO_IBS_CBS_NOVA_EMPRESA = "simplesNacional";

export const MSG_REFORMA = {
  atividadeSimples: "Configure a atividade do Simples Nacional da sua loja",
  tomadorObrigatorio:
    "A partir de 01/01/2027 a NFS-e exige CPF ou CNPJ do cliente. Cadastre o documento do cliente e tente de novo.",
} as const;

export const atividadeSimplesValida = (v: unknown): v is AtividadeSimplesNfse =>
  typeof v === "string" && (ATIVIDADES_SIMPLES_NFSE as readonly string[]).includes(v);

/** ME/EPP do Simples Nacional. MEI e lucro presumido/real não informam atividade nem apuração. */
export const regimeMeEpp = (regime: unknown) => regime === "simples_nacional";

const dataValida = (hoje: string) => /^\d{4}-\d{2}-\d{2}$/.test(hoje);

/** hoje >= corte. Data ilegível conta como depois do corte (falha fechada: bloqueia). */
export const apartirDe = (hoje: string, corte: string) => !dataValida(hoje) || hoje >= corte;

export type DecisaoAtividade = { ok: true; atividade: AtividadeSimplesNfse | null } | { ok: false };

/**
 * O que vai em simplesNacionalActivity:
 *   - não ME/EPP (MEI, lucro presumido/real): nada (null), em qualquer data;
 *   - ME/EPP com atividade válida: a atividade, em qualquer data;
 *   - ME/EPP sem atividade (ou valor fora da lista): antes de 25/12/2026 nada
 *     (comportamento antigo); a partir de 25/12/2026 bloqueia.
 */
export function decidirAtividadeSimples(regime: unknown, atividade: unknown, hoje: string): DecisaoAtividade {
  if (!regimeMeEpp(regime)) return { ok: true, atividade: null };
  if (atividadeSimplesValida(atividade)) return { ok: true, atividade };
  if (apartirDe(hoje, DATA_CORTE_ATIVIDADE_SIMPLES)) return { ok: false };
  return { ok: true, atividade: null };
}

// ---------------------------------------------------------------------------
// CPF / CNPJ (dígitos verificadores)
// ---------------------------------------------------------------------------

const soDigitos = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");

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

/** CPF (11 dígitos) ou CNPJ (14) com dígitos verificadores certos. Aceita máscara. */
export function documentoTomadorValido(v: unknown): boolean {
  const d = soDigitos(v);
  if (d.length === 11) return cpfValido(d);
  if (d.length === 14) return cnpjValido(d);
  return false;
}

/** A partir de 01/01/2027 (inclusive; dia de Brasília) a NFS-e exige o tomador. */
export const tomadorObrigatorio = (dataEmissao: string): boolean => apartirDe(dataEmissao, DATA_CORTE_TOMADOR_OBRIGATORIO);

/**
 * Tomador válido para 2027: nome preenchido e documento com dígitos verificadores
 * corretos (CPF com 11 dígitos ou CNPJ com 14). Recebe o resultado de
 * tomadorDoCliente (nfseRegras.ts), que já exige nome e tamanho.
 */
export function tomadorValido(t: { nome: string; documento: string; tipo: "cpf" | "cnpj" } | null): boolean {
  if (!t || !t.nome.trim()) return false;
  return t.tipo === "cnpj" ? cnpjValido(t.documento) : cpfValido(t.documento);
}

/** A partir de 01/01/2027, sem tomador válido a emissão é bloqueada. Antes disso, nunca. */
export function tomadorFaltando(t: { nome: string; documento: string; tipo: "cpf" | "cnpj" } | null, hoje: string): boolean {
  return tomadorObrigatorio(hoje) && !tomadorValido(t);
}
