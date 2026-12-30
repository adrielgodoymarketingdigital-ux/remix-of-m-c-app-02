// NFS-e (fase 4, SÓ homologação): contrato do emissor para nota de serviço e a
// montagem do corpo da nota. Arquivo separado de provedor.ts de propósito: as
// funções das etapas anteriores e seus fakes não mudam.
//
// Campos e valores conforme docs.spedy.com.br / openapi v1 (lidos em 2026-12-16):
//   POST /v1/service-invoices (CreateServiceInvoiceDto): obrigatórios description e
//   total.invoiceAmount. integrationId (máx. 36) é idempotente por empresa: repetir o
//   POST atualiza a nota enquanto ela não estiver autorizada, denegada ou cancelada.
//   O AMBIENTE não vai na nota: é settings.serviceInvoice.environmentType da empresa
//   (production | development = Homologação | simulation).

/** Configuração de NFS-e da empresa no emissor (GET /v1/companies/{id}/settings). Só leitura. */
export interface ConfigNfseEmpresa {
  /** environmentType: "development" é homologação. */
  ambiente: string | null;
  /** issueType: "annfs" é o Emissor Nacional. */
  metodoEmissao: string | null;
  serie: string | null;
  proximoNumero: number | null;
}

/** Nota de serviço como o emissor devolve (ServiceInvoiceDto), só os campos que usamos. */
export interface NotaServicoEmissor {
  id: string;
  /** InvoiceStatus: created, enqueued, received, authorized, inContingent, rejected, canceled, denied, removed, disabled. */
  status: string;
  /** environmentType da nota. */
  ambiente: string | null;
  numero: string | null;
  protocolo: string | null;
  /** processingDetail.code (da prefeitura, ou "SPDxxx" da Spedy). */
  codigoProcessamento: string | null;
  /** processingDetail.message: texto bruto da autoridade. NUNCA vai para a tela; só para notas_fiscais_eventos. */
  mensagemProcessamento: string | null;
  /** authorization.date em UTC. NFS-e: só com fuso explícito (dataComFuso). NFC-e/NF-e: sem fuso é Brasília (dataDaSefaz). */
  autorizadaEm?: string;
}

/** Provedor do município (GET /v1/service-invoices/cities/{cityCode}/settings). Só informativo. */
export interface ProvedorMunicipio {
  codigo: string;
  nome: string;
  regimes: string[];
  metodoEmissao: string | null;
  autenticacao: string | null;
}

export interface MunicipioNfse {
  codigoIbge: string;
  nome: string | null;
  uf: string | null;
  provedores: ProvedorMunicipio[];
}

export interface ArquivoBaixado {
  bytes: Uint8Array;
}

export interface ProvedorNfse {
  /** Exige a chave TITULAR (Owner): a chave da empresa recebe 403 nas rotas /companies. */
  lerConfigNfse(empresaId: string, chaveTitular: string): Promise<ConfigNfseEmpresa>;
  emitir(chaveEmpresa: string, corpo: Record<string, unknown>): Promise<NotaServicoEmissor>;
  consultar(chaveEmpresa: string, notaId: string): Promise<NotaServicoEmissor>;
  /** Busca pelo integrationId (recupera a nota depois de um envio com resultado incerto). */
  buscarPorIntegracao(chaveEmpresa: string, integrationId: string): Promise<NotaServicoEmissor | null>;
  baixarXml(chaveEmpresa: string, notaId: string): Promise<ArquivoBaixado>;
  baixarPdf(chaveEmpresa: string, notaId: string): Promise<ArquivoBaixado>;
  /** XML do evento de cancelamento; null se o emissor não tiver (Fiscal 7, D). */
  baixarXmlCancelamento?(chaveEmpresa: string, notaId: string): Promise<ArquivoBaixado | null>;
  /**
   * Pede o cancelamento (DELETE /v1/service-invoices/{id} com { reason }). A Spedy
   * processa de forma ASSÍNCRONA até "canceled": a nota devolvida pode ainda vir
   * "authorized". Chave da PRÓPRIA empresa, do mesmo ambiente da nota.
   */
  cancelar(chaveEmpresa: string, notaId: string, motivo: string): Promise<NotaServicoEmissor>;
  /**
   * Endpoint público. null quando o município não é integrado (404). Sem chave
   * (emitir/info) não manda X-Api-Key; com chave (fiscal-cidade-verificar, produção) manda.
   */
  lerMunicipio(codigoIbge: string, chave?: string): Promise<MunicipioNfse | null>;
}

// ---------------------------------------------------------------------------
// Regras de ambiente e método de emissão
// ---------------------------------------------------------------------------

/** environmentType da Spedy para homologação (settings e nota). "simulation" é sempre recusado. */
export const AMBIENTE_HOMOLOGACAO = "development";
/** environmentType da Spedy para produção real. Só aceito quando fiscal_config.ambiente = 'producao'. */
export const AMBIENTE_PRODUCAO = "production";

/** environmentType esperado do emissor para cada ambiente do MecApp. */
export const AMBIENTE_EMISSOR_ESPERADO = {
  homologacao: AMBIENTE_HOMOLOGACAO,
  producao: AMBIENTE_PRODUCAO,
} as const;
/** Único método de emissão aceito nesta fase. */
export const METODO_EMISSOR_NACIONAL = "annfs";

/**
 * Natureza da operação enviada em toda NFS-e.
 * Confirmado pelo contador em 2026-12-17: o ISS é "tributado, mas não retido,
 * devido ao município onde o serviço foi prestado", então "taxationInMunicipality"
 * está correto.
 */
export const TIPO_TRIBUTACAO = "taxationInMunicipality";

/**
 * ÚNICO ponto onde a alíquota do Simples entra na nota.
 * Decisão de 2026-12-16 (contador): no ambiente nacional a loja informa a alíquota
 * do Simples Nacional -> approximateTaxes.simplesNacionalRate (NÃO total.issRate).
 * A Spedy ainda vai confirmar qual campo vale; se mudar, mude só aqui (e o teste).
 */
export function aplicarAliquotaSimples(corpo: Record<string, unknown>, aliquota: number | null): void {
  if (aliquota === null) return;
  corpo.approximateTaxes = { simplesNacionalRate: aliquota };
}

// ---------------------------------------------------------------------------
// Corpo da nota
// ---------------------------------------------------------------------------

export interface TomadorNfse {
  nome: string;
  /** Só dígitos: 11 (CPF) ou 14 (CNPJ). */
  documento: string;
}

export interface DadosNotaOS {
  /** integrationIdNfse / integrationIdDaNota: id da OS na 1ª tentativa; novo depois de cancelada. */
  integrationId: string;
  descricao: string;
  valor: number;
  codigoTributacaoNacional: string;
  codigoServicoMunicipal: string | null;
  codigoNbs: string | null;
  itemListaServico: string | null;
  aliquotaSimples: number | null;
  /**
   * simplesNacionalActivity (raiz do corpo). null = não envia (MEI, lucro
   * presumido/real, ou ME/EPP antes de 25/12/2026 sem atividade configurada).
   * Quem decide é decidirAtividadeSimples (reformaTributaria.ts).
   */
  atividadeSimples?: string | null;
  /** null = sem CPF/CNPJ no cadastro: o receiver é omitido (decisão de 2026-12-16). */
  tomador: TomadorNfse | null;
}

const arredonda2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Tira pontos, espaços, hífen e barra de um código da NFS-e ("01.07.01" -> "010701").
 * A Spedy confirmou (2026-12-17): nationalTaxationCode = 6 dígitos e cityServiceCode
 * = 3 dígitos, só números. fiscal-config-salvar já grava assim; aqui cobre linhas
 * salvas antes da regra.
 */
export const codigoSoDigitos = (v: string | null | undefined) => String(v ?? "").replace(/[.\s\-/]/g, "");

/** nationalTaxationCode válido: exatamente 6 dígitos depois de tirar a pontuação. */
export const codigoTributacaoNacionalValido = (v: string | null | undefined) => /^\d{6}$/.test(codigoSoDigitos(v));
const textoOuNada = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t ? t : null;
};

/**
 * Corpo do POST /v1/service-invoices. Só a MÃO DE OBRA (peça é ICMS, fica fora).
 * Não envia série nem número (a Spedy usa serviceInvoice.series/nextNumber da empresa),
 * nem ambiente (é da empresa). Tributação nacional e serviço municipal vão só com
 * dígitos; NBS e item da lista, como a loja digitou.
 */
export function montarCorpoNfse(d: DadosNotaOS): Record<string, unknown> {
  const corpo: Record<string, unknown> = {
    integrationId: d.integrationId,
    issue: true,
    sendEmailToCustomer: false,
    description: d.descricao,
    nationalTaxationCode: codigoSoDigitos(d.codigoTributacaoNacional),
    taxationType: TIPO_TRIBUTACAO,
    total: { invoiceAmount: arredonda2(d.valor) },
  };
  const opcionais: [string, string | null][] = [
    ["cityServiceCode", textoOuNada(codigoSoDigitos(d.codigoServicoMunicipal))],
    ["nbsCode", textoOuNada(d.codigoNbs)],
    ["federalServiceCode", textoOuNada(d.itemListaServico)],
  ];
  for (const [campo, valor] of opcionais) if (valor) corpo[campo] = valor;
  aplicarAliquotaSimples(corpo, d.aliquotaSimples);
  if (d.atividadeSimples) corpo.simplesNacionalActivity = d.atividadeSimples;
  if (d.tomador) corpo.receiver = { name: d.tomador.nome, federalTaxNumber: d.tomador.documento };
  return corpo;
}

/** Cópia do corpo para gravar em notas_fiscais.payload_enviado, SEM nome e documento do tomador. */
export function corpoSemDadosPessoais(corpo: Record<string, unknown>): Record<string, unknown> {
  const { receiver, ...resto } = corpo;
  if (!receiver) return { ...resto, receiver: null };
  const doc = String((receiver as { federalTaxNumber?: unknown }).federalTaxNumber ?? "");
  return { ...resto, receiver: { tipoDocumento: doc.length === 14 ? "cnpj" : "cpf" } };
}

// ---------------------------------------------------------------------------
// integrationId por tentativa
// ---------------------------------------------------------------------------

/** Limite do integrationId na Spedy (CreateServiceInvoiceDto: maxLength 36). */
export const INTEGRATION_ID_MAX = 36;

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/**
 * integrationId da NFS-e da OS na tentativa N. A Spedy trata o integrationId como
 * idempotente por empresa e não deixa alterar nota autorizada, denegada ou
 * cancelada: depois de cancelar, reemitir exige um integrationId NOVO.
 *   - tentativa 1: o próprio id da OS (como sempre foi; notas já emitidas dependem disso).
 *   - tentativa N > 1: UUID determinístico de `${osId}:${N}` (SHA-256, 16 bytes,
 *     versão 5 e variante RFC 4122 ajustadas), 36 caracteres. Mesma entrada, mesma saída.
 * ÚNICO lugar que calcula o integrationId (emitir e consultar usam este ou
 * integrationIdDaNota, que lê o que foi de fato enviado).
 */
export async function integrationIdNfse(osId: string, tentativa: number): Promise<string> {
  if (!osId) throw new Error("integrationIdNfse: osId vazio");
  if (!Number.isInteger(tentativa) || tentativa < 1) throw new Error("integrationIdNfse: tentativa inválida");
  if (tentativa === 1) return osId;
  return await uuidDeterministico(`${osId.toLowerCase()}:${tentativa}`);
}

/** UUID determinístico de um texto (SHA-256, versão 5 e variante RFC 4122): 36 caracteres. */
export async function uuidDeterministico(texto: string): Promise<string> {
  const dig = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  const b = new Uint8Array(dig).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = hex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * integrationId que uma linha de notas_fiscais USOU no emissor: o gravado em
 * payload_enviado (vai para o banco ANTES do envio). Linha sem ele (antigas de
 * teste): integrationIdNfse(origem_id, tentativa). "Tentar de novo" de uma
 * rejeitada/erro reaproveita o da tentativa anterior, por isso o gravado vale
 * mais que a conta pela tentativa.
 */
export async function integrationIdDaNota(nota: Record<string, unknown>): Promise<string> {
  const enviado = (nota.payload_enviado as Record<string, unknown> | null | undefined)?.integrationId;
  if (typeof enviado === "string" && enviado.length > 0 && enviado.length <= INTEGRATION_ID_MAX) return enviado;
  const tentativa = Number(nota.tentativa ?? 1);
  return await integrationIdNfse(String(nota.origem_id ?? ""), Number.isInteger(tentativa) && tentativa >= 1 ? tentativa : 1);
}

// ---------------------------------------------------------------------------
// Cancelamento
// ---------------------------------------------------------------------------

/**
 * Limites do motivo do cancelamento. A Spedy (CancelInvoiceRequestDto, lido em
 * 2026-12-22) só exige reason com minLength 1, sem máximo, e diz que o limite
 * real é do município/autoridade, recomendando 15+ caracteres para NFS-e.
 * Adotamos 15 a 255 (faixa usual da justificativa fiscal). Mesmos números em
 * src/lib/fiscal/nfse.ts; se mudar um, mude o outro.
 */
export const MOTIVO_CANCELAMENTO_MIN = 15;
export const MOTIVO_CANCELAMENTO_MAX = 255;

export type ErroMotivoCancelamento = "vazio" | "curto" | "longo" | "quebra_linha";

/** Motivo já sem espaços nas pontas, ou o erro. Quebra de linha é recusada (não é trocada). */
export function validarMotivoCancelamento(v: unknown): { ok: true; motivo: string } | { ok: false; erro: ErroMotivoCancelamento } {
  if (typeof v !== "string") return { ok: false, erro: "vazio" };
  const motivo = v.trim();
  if (!motivo) return { ok: false, erro: "vazio" };
  if (/[\r\n]/.test(motivo)) return { ok: false, erro: "quebra_linha" };
  if (motivo.length < MOTIVO_CANCELAMENTO_MIN) return { ok: false, erro: "curto" };
  if (motivo.length > MOTIVO_CANCELAMENTO_MAX) return { ok: false, erro: "longo" };
  return { ok: true, motivo };
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export type StatusNota = "processando" | "autorizada" | "rejeitada" | "cancelada" | "erro";

/** InvoiceStatus da Spedy -> status de notas_fiscais. Desconhecido continua em processamento. */
export function statusDaNota(statusEmissor: string): StatusNota {
  switch (statusEmissor) {
    case "authorized":
      return "autorizada";
    case "rejected":
    case "denied":
      return "rejeitada";
    case "canceled":
      return "cancelada";
    case "removed":
    case "disabled":
      return "erro";
    default:
      return "processando"; // created, enqueued, received, inContingent, ou valor novo
  }
}

// ---------------------------------------------------------------------------
// Arquivos (XML/PDF): a doc diz só "format: byte" -> aceita binário ou base64
// ---------------------------------------------------------------------------

const comeca = (b: Uint8Array, prefixo: string) =>
  b.length >= prefixo.length && [...prefixo].every((c, i) => b[i] === c.charCodeAt(0));

/** Pula BOM UTF-8 e espaços do começo (só para reconhecer o tipo). */
function semInicioVazio(b: Uint8Array): Uint8Array {
  let i = 0;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) i = 3;
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09)) i++;
  return b.subarray(i);
}

/**
 * Devolve os bytes do arquivo de verdade. Binário (%PDF ou <) passa direto; texto
 * base64 (opcionalmente entre aspas, como string JSON) é decodificado. Qualquer
 * outra coisa: null (não grava arquivo errado).
 */
export function arquivoReal(bytes: Uint8Array, tipo: "pdf" | "xml"): Uint8Array | null {
  const marca = tipo === "pdf" ? "%PDF" : "<";
  const direto = semInicioVazio(bytes);
  if (comeca(direto, marca)) return tipo === "pdf" ? bytes : direto;
  let texto = new TextDecoder().decode(direto).trim();
  if (texto.startsWith('"') && texto.endsWith('"')) texto = texto.slice(1, -1);
  texto = texto.replace(/\\n|\\r|\s/g, "");
  if (!texto || !/^[A-Za-z0-9+/]+={0,2}$/.test(texto)) return null;
  try {
    const bin = atob(texto);
    const dec = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const limpo = semInicioVazio(dec);
    return comeca(limpo, marca) ? (tipo === "pdf" ? dec : limpo) : null;
  } catch {
    return null;
  }
}
