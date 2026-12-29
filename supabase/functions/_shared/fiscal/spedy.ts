// Adaptador da Spedy (https://docs.spedy.com.br) para EMPRESA e CERTIFICADO — SÓ
// homologação (sandbox). criarSpedy usa sempre SPEDY_SANDBOX_URL: criar empresa,
// enviar certificado, ler status e vincular titular nunca falam com produção.
// A URL de produção (SPEDY_PRODUCAO_URL) só é usada quando o ambiente "producao"
// é pedido EXPLICITAMENTE (urlSpedy("producao")): spedyNfse.ts (NFS-e) e
// spedyEmpresaProducao.ts (empresa da loja em produção, D3). O padrão é o sandbox.
//
// Regras da Spedy (documentação lida em 2026-12-16):
//   - Header X-Api-Key. A chave da empresa TITULAR é a única que gerencia /v1/companies;
//     cada empresa criada opera com a PRÓPRIA chave.
//   - POST /v1/companies (chave da titular): obrigatórios name, legalName,
//     federalTaxNumber, address. Município: address.city.code (IBGE). A resposta traz
//     id e apiCredentials.apiKey (a chave só vem inteira aqui; depois vem ofuscada).
//   - POST /v1/companies/{id}/certificates: multipart/form-data com certificateFile
//     (.pfx), password e kind ("own"). Um "own" novo substitui o anterior.
//   - GET /v1/companies/{id}/certificates: lista os certificados ATIVOS
//     (expirationAt, isActive, kind, isDefault, holderFederalTaxNumber). GET
//     /v1/companies/{id} não traz dados do certificado, por isso lerEmpresa lê a lista.
//   - GET /v1/companies/{id} (chave da titular, inclusive no id da própria titular,
//     conferido no sandbox em 2026-12-16): traz id e federalTaxNumber (14 dígitos).
//     Não há campo que marque a titular e a apiKey do detalhe vem ofuscada: a
//     titular é identificada pelo id do secret SPEDY_SANDBOX_TITULAR_ID.
//   - O corpo de erro NÃO tem schema padronizado: extraímos textos só para reconhecer
//     os casos de certificado; nada do corpo vai para a mensagem nem para o log.
//
// fetch é injetado (testes sem rede). Toda chamada tem tempo limite.

import {
  type ArquivoCertificado,
  type CertificadoInfo,
  type DadosEmpresa,
  type EmpresaCriada,
  type EmpresaTitular,
  ErroProvedor,
  type EstadoEmpresa,
  type MotivoErroProvedor,
  type ProvedorFiscal,
  type RegimeTributario,
} from "./provedor.ts";
import { comPlanoBDoCertificado } from "./chaveCertificado.ts";
import { APURACAO_IBS_CBS_NOVA_EMPRESA, regimeMeEpp } from "./reformaTributaria.ts";

export const SPEDY_SANDBOX_URL = "https://sandbox-api.spedy.com.br/v1";
/** Produção real (notas com valor fiscal). Só via urlSpedy("producao"), nunca por inferência. */
export const SPEDY_PRODUCAO_URL = "https://api.spedy.com.br/v1";

/** Ambiente da Spedy, com os mesmos nomes de fiscal_config.ambiente / notas_fiscais.ambiente. */
export type AmbienteSpedy = "homologacao" | "producao";

/**
 * URL base pelo ambiente informado. Sem ambiente = sandbox. Produção só com o
 * texto exato "producao"; qualquer outro valor lança (falha fechada, sem chamar ninguém).
 */
export function urlSpedy(ambiente: AmbienteSpedy = "homologacao"): string {
  if (ambiente === "homologacao") return SPEDY_SANDBOX_URL;
  if (ambiente === "producao") return SPEDY_PRODUCAO_URL;
  throw new Error("ambiente do emissor desconhecido");
}
export const TEMPO_LIMITE_PADRAO_MS = 20_000;

/**
 * Qual chave usar no PUT /v1/companies/{id}/settings.
 * A regra geral da Spedy diz que cada empresa opera com a própria chave, mas o
 * exemplo da documentação desse endpoint usa a chave da titular. Até a Spedy
 * confirmar, o padrão é a chave da PRÓPRIA empresa. Se a Spedy responder que é a
 * da titular, troque para "titular" (e ajuste o teste correspondente).
 */
export const CHAVE_PARA_CONFIGURACOES: "empresa" | "titular" = "empresa";

/** Nosso regime -> taxRegime da Spedy. Lucro presumido/real = regime normal. */
const TAX_REGIME: Record<RegimeTributario, string> = {
  mei: "simplesNacionalMEI",
  simples_nacional: "simplesNacional",
  lucro_presumido: "regimeNormal",
  lucro_real: "regimeNormal",
};

const corta = (v: string | null | undefined, max: number) => {
  const t = (v ?? "").trim();
  return t ? t.slice(0, max) : undefined;
};

/**
 * Corpo do POST /v1/companies (só campos documentados; vazios ficam de fora).
 *
 * Inscrição municipal (cityTaxNumber) NUNCA vai: o MecApp só emite NFS-e pelo
 * Emissor Nacional (METODO_EMISSOR_NACIONAL = annfs), e lá a IM do prestador é
 * recusada (E0120) quando o município não tem dados no CNC NFS-e (caso real em
 * Araras, 2026-12). DadosEmpresa.inscricaoMunicipal continua sendo lido, mas
 * fica fora do corpo de propósito.
 *
 * Reforma tributária: ME/EPP (simples_nacional) vai com simplesNacionalIbsCbsRegime
 * = "simplesNacional" (raiz do objeto da empresa). MEI e lucro presumido/real não
 * levam o campo. Só na CRIAÇÃO: empresas já existentes não são alteradas aqui.
 */
export function payloadEmpresa(d: DadosEmpresa): Record<string, unknown> {
  const e = d.endereco;
  const city: Record<string, unknown> = { code: e.codigoIbge };
  const uf = corta(e.uf, 2)?.toLowerCase();
  if (uf) city.state = uf;
  const address: Record<string, unknown> = { city };
  const campos: [string, string | undefined][] = [
    ["street", corta(e.logradouro, 100)],
    ["number", corta(e.numero, 10)],
    ["additionalInformation", corta(e.complemento, 150)],
    ["district", corta(e.bairro, 100)],
    ["postalCode", corta(e.cep, 15)],
  ];
  for (const [k, v] of campos) if (v) address[k] = v;

  const corpo: Record<string, unknown> = {
    name: corta(d.nomeFantasia, 80),
    legalName: corta(d.razaoSocial, 80),
    federalTaxNumber: d.cnpj,
    taxRegime: TAX_REGIME[d.regime],
    address,
  };
  const ie = corta(d.inscricaoEstadual, 20);
  const email = corta(d.email, 80);
  if (ie) corpo.stateTaxNumber = ie;
  if (regimeMeEpp(d.regime)) corpo.simplesNacionalIbsCbsRegime = APURACAO_IBS_CBS_NOVA_EMPRESA;
  if (email) corpo.email = email;
  if (d.cnae) corpo.economicActivities = [{ code: d.cnae, type: "main" }];
  return corpo;
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Junta os textos de um corpo de erro sem schema fixo (só para reconhecer casos; nunca exibido). */
function textosDoErro(corpo: unknown, prof = 0): string[] {
  if (prof > 4 || corpo == null) return [];
  if (typeof corpo === "string") return [corpo];
  if (Array.isArray(corpo)) return corpo.flatMap((c) => textosDoErro(c, prof + 1));
  if (typeof corpo === "object") return Object.values(corpo as Record<string, unknown>).flatMap((c) => textosDoErro(c, prof + 1));
  return [];
}

const MENSAGENS: Record<MotivoErroProvedor, string> = {
  nao_configurado: "A conexão com o emissor não está configurada no servidor. Fale com o suporte.",
  chave_invalida: "O emissor recusou o acesso. Fale com o suporte.",
  validacao: "O emissor recusou os dados enviados. Confira CNPJ, razão social e endereço no cadastro da loja.",
  limite: "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.",
  indisponivel: "O emissor está fora do ar no momento. Tente de novo em alguns minutos.",
  tempo_esgotado: "O emissor demorou demais para responder.",
  rede: "Não foi possível falar com o emissor.",
  resposta_invalida: "O emissor respondeu de um jeito inesperado.",
  senha_certificado: "A senha do certificado está errada. Confira e tente de novo.",
  certificado_vencido: "Este certificado está vencido. Renove com a certificadora e envie o novo.",
  certificado_outro_cnpj: "Este certificado é de outro CNPJ. Envie o certificado da própria loja (mesmo CNPJ do cadastro).",
  certificado_invalido: "Este arquivo não é um certificado digital A1 válido (e-CNPJ).",
  certificado_ja_cadastrado: "Este certificado já está cadastrado no emissor.",
};

export const erroProvedor = (motivo: MotivoErroProvedor, incerto: boolean, status?: number) =>
  new ErroProvedor(motivo, MENSAGENS[motivo], incerto, status);

/** Mensagens de certificado documentadas pela Spedy (guia certificado-digital, "Erros comuns"). */
function motivoCertificado(textos: string[]): MotivoErroProvedor | null {
  const t = semAcento(textos.join(" | "));
  if (t.includes("senha") && (t.includes("invalida") || t.includes("incorreta") || t.includes("errada"))) return "senha_certificado";
  if (t.includes("vencido")) return "certificado_vencido";
  if (t.includes("nao pertence ao cnpj")) return "certificado_outro_cnpj";
  if (t.includes("ja esta cadastrado")) return "certificado_ja_cadastrado";
  if (t.includes("nao e um e-cnpj") || t.includes("icp-brasil")) return "certificado_invalido";
  return null;
}

/** "2027-03-10T14:20:00Z" -> "2027-03-10" no calendário de Brasília. */
export function dataBrasilia(instante: string | null | undefined): string | null {
  if (!instante) return null;
  const d = new Date(instante);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const digitos = (v: unknown) => (typeof v === "string" && v.replace(/\D/g, "")) || null;

/** A doc mostra respostas ora com envelope "result", ora sem: aceita os dois. */
const semEnvelope = (corpo: unknown): unknown =>
  corpo && typeof corpo === "object" && !Array.isArray(corpo) && "result" in corpo ? (corpo as { result: unknown }).result : corpo;

export function listaDeCertificados(corpo: unknown): Record<string, unknown>[] {
  const c = semEnvelope(corpo);
  const lista = Array.isArray(c) ? c : (c && typeof c === "object" && Array.isArray((c as { items?: unknown }).items) ? (c as { items: unknown[] }).items : null);
  if (!lista) throw erroProvedor("resposta_invalida", false);
  return lista.filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
}

/** Certificado próprio em uso: own + isDefault; senão o primeiro own; senão o primeiro. */
export function escolherCertificado(lista: Record<string, unknown>[]): CertificadoInfo | null {
  const proprios = lista.filter((c) => (c.kind ?? "own") === "own");
  const c = proprios.find((x) => x.isDefault === true) ?? proprios[0] ?? lista[0];
  if (!c) return null;
  return {
    validade: dataBrasilia(typeof c.expirationAt === "string" ? c.expirationAt : null),
    ativo: c.isActive !== false,
    documentoTitular: digitos(c.holderFederalTaxNumber),
  };
}

export interface OpcoesSpedy {
  fetch: typeof fetch;
  /** Chave da empresa titular (secret SPEDY_SANDBOX_API_KEY). Usada por criarEmpresa e lerEmpresaTitular. */
  chaveTitular: string;
  tempoLimiteMs?: number;
  /** Só avisa que o certificado foi repetido com a chave da titular (chaveCertificado.ts). */
  log?: (passo: string) => void;
}

export type ClienteEmpresa = ProvedorFiscal & {
  atualizarConfiguracoes(empresaId: string, chaveEmpresa: string, corpo: Record<string, unknown>): Promise<void>;
};

/**
 * Rotas /companies em uma URL base. NÃO usar direto nas funções: o sandbox é
 * criarSpedy (abaixo) e a produção é criarSpedyEmpresaProducao, em outro arquivo.
 */
export function criarClienteEmpresa(base: string, op: OpcoesSpedy): ClienteEmpresa {
  const tempo = op.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS;

  /** Faz a chamada e devolve o JSON (ou null). Erros viram ErroProvedor. */
  async function chamar(
    metodo: string,
    caminho: string,
    chave: string,
    corpo?: BodyInit,
    tipo?: string,
    paraCertificado = false,
  ): Promise<unknown> {
    if (!chave) throw erroProvedor("nao_configurado", false);
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), tempo);
    let resp: Response;
    try {
      const headers: Record<string, string> = { "X-Api-Key": chave, Accept: "application/json" };
      if (tipo) headers["Content-Type"] = tipo;
      resp = await op.fetch(`${base}${caminho}`, { method: metodo, headers, body: corpo, signal: controle.signal });
    } catch (err) {
      const abortou = controle.signal.aborted || (err instanceof DOMException && err.name === "AbortError");
      throw erroProvedor(abortou ? "tempo_esgotado" : "rede", true);
    } finally {
      clearTimeout(timer);
    }

    let json: unknown = null;
    try {
      const texto = await resp.text();
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }

    if (resp.ok) return json;
    const s = resp.status;
    if (s === 401 || s === 403) throw erroProvedor("chave_invalida", false, s);
    if (s === 429) throw erroProvedor("limite", false, s);
    if (s >= 500) throw erroProvedor("indisponivel", true, s);
    if (paraCertificado) {
      const m = motivoCertificado(textosDoErro(json));
      if (m) throw erroProvedor(m, false, s);
    }
    throw erroProvedor("validacao", false, s);
  }

  return {
    async lerEmpresaTitular(titularId: string): Promise<EmpresaTitular> {
      const id = titularId.trim();
      if (!id) throw erroProvedor("nao_configurado", false);
      const json = await chamar("GET", `/companies/${encodeURIComponent(id)}`, op.chaveTitular);
      const r = semEnvelope(json) as { id?: unknown; federalTaxNumber?: unknown } | null;
      const cnpj = digitos(r?.federalTaxNumber) ?? "";
      // Só leitura: resposta ilegível é recusa certa (nada foi criado), não incerteza.
      if (cnpj.length !== 14 || (typeof r?.id === "string" && r.id !== id)) throw erroProvedor("resposta_invalida", false);
      return { id, cnpj };
    },

    async criarEmpresa(dados: DadosEmpresa): Promise<EmpresaCriada> {
      const json = await chamar("POST", "/companies", op.chaveTitular, JSON.stringify(payloadEmpresa(dados)), "application/json");
      const r = semEnvelope(json) as { id?: unknown; apiCredentials?: { apiKey?: unknown } } | null;
      const id = typeof r?.id === "string" ? r.id : "";
      const apiKey = typeof r?.apiCredentials?.apiKey === "string" ? r.apiCredentials.apiKey : "";
      // 2xx sem id/chave: a empresa PODE ter sido criada e a chave não veio. Incerto.
      if (!id || !apiKey) throw erroProvedor("resposta_invalida", true);
      return { id, apiKey };
    },

    async enviarCertificado(empresaId, chaveEmpresa, arquivo: ArquivoCertificado, senha) {
      const form = new FormData();
      form.append("certificateFile", new Blob([new Uint8Array(arquivo.bytes)], { type: "application/x-pkcs12" }), arquivo.nome);
      form.append("password", senha);
      form.append("kind", "own");
      // Sem Content-Type manual: o fetch monta o boundary do multipart.
      await comPlanoBDoCertificado(
        { empresa: chaveEmpresa, titular: op.chaveTitular },
        (chave) => chamar("POST", `/companies/${encodeURIComponent(empresaId)}/certificates`, chave, form, undefined, true),
        op.log,
      );
    },

    async lerEmpresa(empresaId, chaveEmpresa): Promise<EstadoEmpresa> {
      const json = await comPlanoBDoCertificado(
        { empresa: chaveEmpresa, titular: op.chaveTitular },
        (chave) => chamar("GET", `/companies/${encodeURIComponent(empresaId)}/certificates`, chave),
        op.log,
      );
      return { certificado: escolherCertificado(listaDeCertificados(json)) };
    },

    /** PUT /settings (não usado nas Edge Functions desta fase). Ver CHAVE_PARA_CONFIGURACOES. */
    async atualizarConfiguracoes(empresaId, chaveEmpresa, corpo) {
      const chave = CHAVE_PARA_CONFIGURACOES === "titular" ? op.chaveTitular : chaveEmpresa;
      await chamar("PUT", `/companies/${encodeURIComponent(empresaId)}/settings`, chave, JSON.stringify(corpo), "application/json");
    },
  };
}

/** Rotas de empresa e certificado no SANDBOX (sempre). */
export function criarSpedy(op: OpcoesSpedy): ClienteEmpresa {
  return criarClienteEmpresa(SPEDY_SANDBOX_URL, op);
}
