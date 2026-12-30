// Adaptador da Spedy para NFS-e. Ambiente pela opção `ambiente`, sempre explícita:
// sem ela é o sandbox (SPEDY_SANDBOX_URL); "producao" usa SPEDY_PRODUCAO_URL
// (urlSpedy em spedy.ts). A chave vem de quem chama, do mesmo ambiente.
// Endpoints (openapi v1, lido em 2026-12-16):
//   GET  /companies/{id}/settings                 -> CompanySettingsDto (bloco serviceInvoice)
//   POST /service-invoices                        -> ServiceInvoiceDto
//   GET  /service-invoices/{id}                   -> ServiceInvoiceDto
//   GET  /service-invoices?integrationId=...      -> ServiceInvoiceDtoPagedList (items)
//   GET  /service-invoices/{id}/xml | /pdf        -> application/xml | application/pdf, "format: byte"
//   GET  /service-invoices/{id}/events            -> InvoiceEventResultDto[] (type, hasXml); o XML de cada
//                                                    evento em /events/{eventId}/xml (lido em 2026-12-29)
//   DELETE /service-invoices/{id} { reason }      -> 200 ServiceInvoiceDto (cancelamento assíncrono até "canceled";
//                                                    400/403/429 sem schema de erro; lido em 2026-12-22)
//   GET  /service-invoices/cities/{ibge}/settings -> CityServiceInvoiceSettingsDto (público; 404 = não integrado)
// Chave: GET /companies/{id}/settings exige a chave TITULAR (Owner; a da empresa
// recebe 403, confirmado pela Spedy em 2026-12-17); as rotas /service-invoices
// usam a chave da PRÓPRIA empresa.
// Corpo de erro sem schema: os textos só servem para reconhecer casos e para o
// evento bruto (notas_fiscais_eventos); nunca vão para a tela nem para o log.

import { dataComFuso } from "./autorizacao.ts";
import type { ArquivoBaixado, ConfigNfseEmpresa, MunicipioNfse, NotaServicoEmissor, ProvedorNfse } from "./nfse.ts";
import { ErroProvedor, type MotivoErroProvedor, type ProvedorFiscal } from "./provedor.ts";
import { type AmbienteSpedy, escolherCertificado, listaDeCertificados, TEMPO_LIMITE_PADRAO_MS, urlSpedy } from "./spedy.ts";

/** ErroProvedor com o texto bruto do emissor (só para o evento; nunca exibir). */
export class ErroNfse extends ErroProvedor {
  constructor(
    motivo: MotivoErroProvedor,
    mensagem: string,
    incerto: boolean,
    status?: number,
    public readonly detalhe?: string,
    /** Códigos achados no corpo do erro (ver codigosDoErro). */
    public readonly codigos: string[] = [],
  ) {
    super(motivo, mensagem, incerto, status);
    this.name = "ErroNfse";
  }
}

export const MSG_NFSE: Record<MotivoErroProvedor, string> = {
  nao_configurado: "A conexão com o emissor está incompleta. Fale com o suporte.",
  chave_invalida: "O emissor recusou o acesso. Fale com o suporte.",
  validacao: "O emissor recusou os dados da nota.",
  limite: "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.",
  indisponivel: "O emissor está fora do ar no momento.",
  tempo_esgotado: "O emissor demorou demais para responder.",
  rede: "Não foi possível falar com o emissor.",
  resposta_invalida: "O emissor respondeu de um jeito inesperado.",
  senha_certificado: "O emissor recusou os dados da nota.",
  certificado_vencido: "O emissor recusou os dados da nota.",
  certificado_outro_cnpj: "O emissor recusou os dados da nota.",
  certificado_invalido: "O emissor recusou os dados da nota.",
  certificado_ja_cadastrado: "O emissor recusou os dados da nota.",
};

const erro = (motivo: MotivoErroProvedor, incerto: boolean, status?: number, detalhe?: string, codigos?: string[]) =>
  new ErroNfse(motivo, MSG_NFSE[motivo], incerto, status, detalhe, codigos);

/** ErroNfse com a mensagem em português do motivo (sem detalhe do emissor). */
export const erroNfse = (motivo: MotivoErroProvedor, incerto: boolean) => erro(motivo, incerto);

/** Recusa (400) do pedido de cancelamento: a Spedy não documenta códigos para cada caso. */
export const MSG_CANCELAMENTO_RECUSADO =
  "O emissor recusou o cancelamento. Confira se ainda está dentro do prazo do município; se a dúvida continuar, fale com seu contador.";

/** Texto igual em src/lib/fiscal/prazoCancelamento.ts (a tela o traduz): se mudar um, mude o outro. */
export const MSG_PRAZO_ENCERRADO_MUNICIPIO =
  "Prazo de cancelamento encerrado. O prazo definido pelo município para cancelar esta nota já passou. Fale com seu contador.";

const semAcento = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Recusa do cancelamento da NFS-e, pelo texto: cada município tem os próprios códigos
 * (o 501 da Sefaz não vale aqui).
 */
export function traduzirRecusaCancelamentoNfse(mensagem: string | null | undefined): string {
  const t = semAcento(mensagem);
  if (/prazo|intempestiv|extemporane/.test(t)) return MSG_PRAZO_ENCERRADO_MUNICIPIO;
  if (/certificad/.test(t)) return "Houve um problema com o certificado digital. Confira o certificado na tela Fiscal.";
  if (/justificativa|motivo/.test(t)) return "O motivo do cancelamento foi recusado. Escreva o motivo com mais detalhes e tente de novo.";
  return MSG_CANCELAMENTO_RECUSADO;
}

/**
 * Recusa do município que chega DEPOIS do pedido: o emissor mantém a nota autorizada e
 * explica no processamento. null = nenhuma recusa reconhecível (continua aguardando).
 */
export function recusaDeCancelamentoNfse(r: { codigoProcessamento: string | null; mensagemProcessamento: string | null }): string | null {
  const t = semAcento(r.mensagemProcessamento);
  if (semAcento(r.codigoProcessamento).trim() === "spd002" || !/cancel/.test(t)) return null;
  if (!/rejei|recusad|negad|indeferid|prazo|intempestiv|extemporane|nao (e |foi )?(permitid|autorizad|possivel)|nao pode/.test(t)) return null;
  return traduzirRecusaCancelamentoNfse(r.mensagemProcessamento);
}

/**
 * SPD002 "Cancelamento em processamento" (docs.spedy.com.br, erros e rejeições):
 * o pedido anterior já está andando; não é para repetir. Reconhecido só pelo
 * texto bruto do erro (o corpo de erro não tem schema).
 */
export function cancelamentoEmProcessamento(err: unknown): boolean {
  return err instanceof ErroNfse && /\bSPD002\b/i.test(err.detalhe ?? "");
}

function textos(corpo: unknown, prof = 0): string[] {
  if (prof > 4 || corpo == null) return [];
  if (typeof corpo === "string") return [corpo];
  if (Array.isArray(corpo)) return corpo.flatMap((c) => textos(c, prof + 1));
  if (typeof corpo === "object") return Object.values(corpo as Record<string, unknown>).flatMap((c) => textos(c, prof + 1));
  return [];
}

/** Valores dos campos de código do corpo de erro (a doc não traz o schema), texto ou número. */
function codigosDoErro(corpo: unknown, prof = 0): string[] {
  if (prof > 4 || !corpo || typeof corpo !== "object") return [];
  if (Array.isArray(corpo)) return corpo.flatMap((c) => codigosDoErro(c, prof + 1));
  return Object.entries(corpo).flatMap(([campo, v]) =>
    /^(code|codigo|cstat|errorcode)$/i.test(campo) && (typeof v === "string" || typeof v === "number") ? [String(v).trim()] : codigosDoErro(v, prof + 1)
  );
}

/** A doc mostra respostas ora com envelope "result", ora sem: aceita os dois. */
const semEnvelope = (c: unknown): unknown =>
  c && typeof c === "object" && !Array.isArray(c) && "result" in c ? (c as { result: unknown }).result : c;

const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

export function notaDoEmissor(corpo: unknown): NotaServicoEmissor {
  const n = semEnvelope(corpo) as Record<string, unknown> | null;
  const id = texto(n?.id);
  const status = texto(n?.status);
  if (!n || !id || !status) throw erro("resposta_invalida", true);
  const pd = (n.processingDetail ?? {}) as Record<string, unknown>;
  const aut = (n.authorization ?? {}) as Record<string, unknown>;
  const num = n.number;
  const autorizadaEm = dataComFuso(aut.date);
  return {
    id,
    status,
    ambiente: texto(n.environmentType),
    numero: typeof num === "number" || typeof num === "string" ? String(num) : null,
    protocolo: texto(aut.protocol),
    codigoProcessamento: texto(pd.code),
    mensagemProcessamento: texto(pd.message),
    ...(autorizadaEm && { autorizadaEm }),
  };
}

export function configDaEmpresa(corpo: unknown): ConfigNfseEmpresa {
  const c = semEnvelope(corpo) as Record<string, unknown> | null;
  if (!c || typeof c !== "object") throw erro("resposta_invalida", false);
  const s = (c.serviceInvoice ?? null) as Record<string, unknown> | null;
  const prox = s?.nextNumber;
  return {
    ambiente: texto(s?.environmentType),
    metodoEmissao: texto(s?.issueType),
    serie: texto(s?.series),
    proximoNumero: typeof prox === "number" && Number.isFinite(prox) ? prox : null,
  };
}

export function municipioDoEmissor(corpo: unknown, codigoIbge: string): MunicipioNfse {
  const c = semEnvelope(corpo) as Record<string, unknown> | null;
  const lista = Array.isArray(c?.providers) ? (c!.providers as Record<string, unknown>[]) : [];
  return {
    codigoIbge,
    nome: texto(c?.name),
    uf: texto(c?.state),
    provedores: lista.filter((p) => p && typeof p === "object").map((p) => ({
      codigo: String(p.code ?? ""),
      nome: String(p.name ?? p.code ?? ""),
      regimes: Array.isArray(p.taxRegimes) ? (p.taxRegimes as unknown[]).map(String) : [],
      metodoEmissao: texto(p.issueType),
      autenticacao: texto((p.options as Record<string, unknown> | undefined)?.authentication),
    })),
  };
}

export interface OpcoesSpedyNfse {
  fetch: typeof fetch;
  tempoLimiteMs?: number;
  /** Padrão "homologacao" (sandbox). "producao" só quando pedido explicitamente. */
  ambiente?: AmbienteSpedy;
}

/** Teto do que se baixa do emissor: 10 MB de arquivo, com folga para vir em base64. */
export const LIMITE_DOWNLOAD_BYTES = 14 * 1024 * 1024;

/** Lê o corpo com teto de tamanho (não confia só no Content-Length). Passou do teto: null. */
async function lerComTeto(resp: Response, limite: number): Promise<Uint8Array | null> {
  if (Number(resp.headers.get("Content-Length") ?? "0") > limite) {
    await resp.body?.cancel();
    return null;
  }
  if (!resp.body) return new Uint8Array(0);
  const leitor = resp.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.length;
    if (total > limite) {
      await leitor.cancel();
      return null;
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const parte of partes) {
    tudo.set(parte, pos);
    pos += parte.length;
  }
  return tudo;
}

/** Chamada HTTP à Spedy no ambiente de `op` (URL resolvida uma vez, por urlSpedy). */
export function criarChamada(op: OpcoesSpedyNfse) {
  const tempo = op.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS;
  const base = urlSpedy(op.ambiente ?? "homologacao");

  return async function chamar(metodo: string, caminho: string, chave: string | null, corpo?: string, binario = false): Promise<{ status: number; json: unknown; bytes: Uint8Array | null }> {
    if (chave !== null && !chave) throw erro("nao_configurado", false);
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), tempo);
    let resp: Response;
    let arquivo: Uint8Array | null = null;
    try {
      const headers: Record<string, string> = { Accept: binario ? "*/*" : "application/json" };
      if (chave) headers["X-Api-Key"] = chave;
      if (corpo) headers["Content-Type"] = "application/json";
      resp = await op.fetch(`${base}${caminho}`, { method: metodo, headers, body: corpo, signal: controle.signal });
      // Dentro do tempo limite: o corpo do arquivo também conta.
      if (resp.ok && binario) arquivo = await lerComTeto(resp, LIMITE_DOWNLOAD_BYTES);
    } catch (err) {
      const abortou = controle.signal.aborted || (err instanceof DOMException && err.name === "AbortError");
      throw erro(abortou ? "tempo_esgotado" : "rede", true);
    } finally {
      clearTimeout(timer);
    }

    if (resp.ok && binario) {
      if (!arquivo) throw erro("resposta_invalida", false, resp.status);
      return { status: resp.status, json: null, bytes: arquivo };
    }
    let json: unknown = null;
    try {
      const t = await resp.text();
      json = t ? JSON.parse(t) : null;
    } catch {
      json = null;
    }
    if (resp.ok) return { status: resp.status, json, bytes: null };
    const s = resp.status;
    const detalhe = textos(json).join(" | ").slice(0, 500) || undefined;
    if (s === 401 || s === 403) throw erro("chave_invalida", false, s);
    if (s === 429) throw erro("limite", false, s);
    if (s >= 500) throw erro("indisponivel", true, s, detalhe);
    throw erro("validacao", false, s, detalhe, codigosDoErro(json));
  };
}

/**
 * XML do evento de cancelamento de uma nota (`rota` = /service-invoices/{id} etc.).
 * null = não há evento de cancelamento com XML (nem todo município devolve).
 */
export async function xmlDoCancelamento(chamar: ReturnType<typeof criarChamada>, rota: string, chave: string): Promise<ArquivoBaixado | null> {
  const r = semEnvelope((await chamar("GET", `${rota}/events`, chave)).json);
  const lista = Array.isArray(r) ? r : (r as { items?: unknown } | null)?.items;
  if (!Array.isArray(lista)) throw erro("resposta_invalida", false);
  const evento = (lista as (Record<string, unknown> | null)[]).find((e) => e?.type === "cancellation" && e.hasXml === true && texto(e.id));
  if (!evento) return null;
  return { bytes: (await chamar("GET", `${rota}/events/${encodeURIComponent(String(evento.id))}/xml`, chave, undefined, true)).bytes! };
}

/**
 * Só leitura do certificado da empresa (GET /companies/{id}/certificates) no
 * ambiente pedido. Hoje só fiscal-status-sincronizar usa, e só em PRODUÇÃO (o
 * sandbox continua com criarSpedy.lerEmpresa). Rota /companies: chave TITULAR
 * do mesmo ambiente. Não há nada aqui que grave no emissor.
 */
export function criarSpedyLeituraEmpresa(op: OpcoesSpedyNfse): Pick<ProvedorFiscal, "lerEmpresa"> {
  const chamar = criarChamada(op);
  return {
    async lerEmpresa(empresaId, chave) {
      const r = await chamar("GET", `/companies/${encodeURIComponent(empresaId)}/certificates`, chave);
      return { certificado: escolherCertificado(listaDeCertificados(r.json)) };
    },
  };
}

export function criarSpedyNfse(op: OpcoesSpedyNfse): ProvedorNfse {
  const chamar = criarChamada(op);
  const id = encodeURIComponent;

  return {
    async lerConfigNfse(empresaId, chaveTitular) {
      return configDaEmpresa((await chamar("GET", `/companies/${id(empresaId)}/settings`, chaveTitular)).json);
    },
    async emitir(chave, corpo) {
      return notaDoEmissor((await chamar("POST", "/service-invoices", chave, JSON.stringify(corpo))).json);
    },
    async consultar(chave, notaId) {
      const r = await chamar("GET", `/service-invoices/${id(notaId)}`, chave);
      try {
        return notaDoEmissor(r.json);
      } catch {
        throw erro("resposta_invalida", false); // leitura: nada mudou no emissor
      }
    },
    async buscarPorIntegracao(chave, integrationId) {
      const r = semEnvelope((await chamar("GET", `/service-invoices?integrationId=${id(integrationId)}&page=1&pageSize=10`, chave)).json);
      const itens = Array.isArray(r) ? r : (r && typeof r === "object" && Array.isArray((r as { items?: unknown }).items) ? (r as { items: unknown[] }).items : null);
      if (!itens) throw erro("resposta_invalida", false);
      const doMesmo = itens.filter((x) => (x as Record<string, unknown>)?.integrationId === integrationId);
      if (doMesmo.length === 0) return null;
      // Mais de uma nota com o mesmo integrationId não deveria existir (idempotência da Spedy).
      if (doMesmo.length > 1) throw erro("resposta_invalida", false);
      return notaDoEmissor(doMesmo[0]);
    },
    async baixarXml(chave, notaId): Promise<ArquivoBaixado> {
      return { bytes: (await chamar("GET", `/service-invoices/${id(notaId)}/xml`, chave, undefined, true)).bytes! };
    },
    async baixarPdf(chave, notaId): Promise<ArquivoBaixado> {
      return { bytes: (await chamar("GET", `/service-invoices/${id(notaId)}/pdf`, chave, undefined, true)).bytes! };
    },
    baixarXmlCancelamento: (chave, notaId) => xmlDoCancelamento(chamar, `/service-invoices/${id(notaId)}`, chave),
    async cancelar(chave, notaId, motivo) {
      let r: { json: unknown };
      try {
        r = await chamar("DELETE", `/service-invoices/${id(notaId)}`, chave, JSON.stringify({ reason: motivo }));
      } catch (err) {
        // 400: mensagem própria do cancelamento; o texto bruto segue em `detalhe` (só para o evento).
        if (err instanceof ErroNfse && err.motivo === "validacao") {
          throw new ErroNfse("validacao", traduzirRecusaCancelamentoNfse(err.detalhe), false, err.status, err.detalhe, err.codigos);
        }
        throw err;
      }
      // 200 sem nota reconhecível: o pedido pode ter sido aceito; quem chama confere depois.
      return notaDoEmissor(r.json);
    },
    async lerMunicipio(codigoIbge, chave) {
      try {
        // Sem chave: rota pública, como sempre. Com chave (fiscal-cidade-verificar): vai no X-Api-Key.
        const r = await chamar("GET", `/service-invoices/cities/${id(codigoIbge)}/settings`, chave ?? null);
        return municipioDoEmissor(r.json, codigoIbge);
      } catch (err) {
        if (err instanceof ErroNfse && err.status === 404) return null;
        throw err;
      }
    },
  };
}
