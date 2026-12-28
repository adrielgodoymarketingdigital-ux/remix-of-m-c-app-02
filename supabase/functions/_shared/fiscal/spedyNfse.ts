// Adaptador da Spedy para NFS-e. Ambiente pela opção `ambiente`, sempre explícita:
// sem ela é o sandbox (SPEDY_SANDBOX_URL); "producao" usa SPEDY_PRODUCAO_URL
// (urlSpedy em spedy.ts). A chave vem de quem chama, do mesmo ambiente.
// Endpoints (openapi v1, lido em 2026-12-16):
//   GET  /companies/{id}/settings                 -> CompanySettingsDto (bloco serviceInvoice)
//   POST /service-invoices                        -> ServiceInvoiceDto
//   GET  /service-invoices/{id}                   -> ServiceInvoiceDto
//   GET  /service-invoices?integrationId=...      -> ServiceInvoiceDtoPagedList (items)
//   GET  /service-invoices/{id}/xml | /pdf        -> application/xml | application/pdf, "format: byte"
//   DELETE /service-invoices/{id} { reason }      -> 200 ServiceInvoiceDto (cancelamento assíncrono até "canceled";
//                                                    400/403/429 sem schema de erro; lido em 2026-12-22)
//   GET  /service-invoices/cities/{ibge}/settings -> CityServiceInvoiceSettingsDto (público; 404 = não integrado)
// Chave: GET /companies/{id}/settings exige a chave TITULAR (Owner; a da empresa
// recebe 403, confirmado pela Spedy em 2026-12-17); as rotas /service-invoices
// usam a chave da PRÓPRIA empresa.
// Corpo de erro sem schema: os textos só servem para reconhecer casos e para o
// evento bruto (notas_fiscais_eventos); nunca vão para a tela nem para o log.

import type { ArquivoBaixado, ConfigNfseEmpresa, MunicipioNfse, NotaServicoEmissor, ProvedorNfse } from "./nfse.ts";
import { ErroProvedor, type MotivoErroProvedor, type ProvedorFiscal } from "./provedor.ts";
import { type AmbienteSpedy, escolherCertificado, listaDeCertificados, TEMPO_LIMITE_PADRAO_MS, urlSpedy } from "./spedy.ts";

/** ErroProvedor com o texto bruto do emissor (só para o evento; nunca exibir). */
export class ErroNfse extends ErroProvedor {
  constructor(motivo: MotivoErroProvedor, mensagem: string, incerto: boolean, status?: number, public readonly detalhe?: string) {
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

const erro = (motivo: MotivoErroProvedor, incerto: boolean, status?: number, detalhe?: string) =>
  new ErroNfse(motivo, MSG_NFSE[motivo], incerto, status, detalhe);

/** ErroNfse com a mensagem em português do motivo (sem detalhe do emissor). */
export const erroNfse = (motivo: MotivoErroProvedor, incerto: boolean) => erro(motivo, incerto);

/** Recusa (400) do pedido de cancelamento: a Spedy não documenta códigos para cada caso. */
export const MSG_CANCELAMENTO_RECUSADO =
  "O emissor recusou o cancelamento. Confira se ainda está dentro do prazo do município; se a dúvida continuar, fale com seu contador.";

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
  return {
    id,
    status,
    ambiente: texto(n.environmentType),
    numero: typeof num === "number" || typeof num === "string" ? String(num) : null,
    protocolo: texto(aut.protocol),
    codigoProcessamento: texto(pd.code),
    mensagemProcessamento: texto(pd.message),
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

/** Chamada HTTP à Spedy no ambiente de `op` (URL resolvida uma vez, por urlSpedy). */
export function criarChamada(op: OpcoesSpedyNfse) {
  const tempo = op.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS;
  const base = urlSpedy(op.ambiente ?? "homologacao");

  return async function chamar(metodo: string, caminho: string, chave: string | null, corpo?: string, binario = false): Promise<{ status: number; json: unknown; bytes: Uint8Array | null }> {
    if (chave !== null && !chave) throw erro("nao_configurado", false);
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), tempo);
    let resp: Response;
    try {
      const headers: Record<string, string> = { Accept: binario ? "*/*" : "application/json" };
      if (chave) headers["X-Api-Key"] = chave;
      if (corpo) headers["Content-Type"] = "application/json";
      resp = await op.fetch(`${base}${caminho}`, { method: metodo, headers, body: corpo, signal: controle.signal });
    } catch (err) {
      const abortou = controle.signal.aborted || (err instanceof DOMException && err.name === "AbortError");
      throw erro(abortou ? "tempo_esgotado" : "rede", true);
    } finally {
      clearTimeout(timer);
    }

    if (resp.ok && binario) return { status: resp.status, json: null, bytes: new Uint8Array(await resp.arrayBuffer()) };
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
    throw erro("validacao", false, s, detalhe);
  };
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
    async cancelar(chave, notaId, motivo) {
      let r: { json: unknown };
      try {
        r = await chamar("DELETE", `/service-invoices/${id(notaId)}`, chave, JSON.stringify({ reason: motivo }));
      } catch (err) {
        // 400: mensagem própria do cancelamento; o texto bruto segue em `detalhe` (só para o evento).
        if (err instanceof ErroNfse && err.motivo === "validacao") {
          throw new ErroNfse("validacao", MSG_CANCELAMENTO_RECUSADO, false, err.status, err.detalhe);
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
