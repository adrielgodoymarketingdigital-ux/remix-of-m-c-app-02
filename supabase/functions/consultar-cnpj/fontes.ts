// Fontes públicas de consulta de CNPJ e a normalização das respostas.
//
// Principal: BrasilAPI, GET https://brasilapi.com.br/api/cnpj/v1/{cnpj}. A BrasilAPI
// repassa sem mapear a resposta do Minha Receita (docs.minhareceita.org/dicionario):
//   razao_social, nome_fantasia, cep, descricao_tipo_de_logradouro, logradouro,
//   numero, complemento, bairro, municipio, uf, codigo_municipio_ibge (IBGE, 7
//   dígitos; NÃO confundir com codigo_municipio, que é o código da Receita),
//   cnae_fiscal, opcao_pelo_simples / opcao_pelo_mei (boolean ou null).
//   O dicionário e o exemplo divergem no tipo de cnae_fiscal e dos códigos de
//   município (texto x número): aceitamos os dois. "email" não está no
//   dicionário: só é lido se vier como texto com "@".
//
// Reserva: CNPJ.ws pública, GET https://publica.cnpj.ws/cnpj/{cnpj} (docs.cnpj.ws,
// até 3 consultas por minuto): razao_social, simples.simples / simples.mei
// (texto; valores não documentados, só "Sim"/"S"/true contam como sim),
// estabelecimento.{nome_fantasia, email, cep, tipo_logradouro, logradouro, numero,
// complemento, bairro, cidade.nome, cidade.ibge_id, estado.sigla,
// atividade_principal.id}.
//
// PRIVACIDADE: só os campos de DadosCnpj saem daqui. Sócios (QSA), CPF, telefones
// e a resposta bruta nunca são devolvidos, gravados nem registrados em log.

export type RegimeSugerido = "mei" | "simples_nacional";
export type NomeFonte = "brasilapi" | "cnpjws";

export interface DadosCnpj {
  razaoSocial: string | null;
  nomeFantasia: string | null;
  email: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  /** Código IBGE do município, 7 dígitos. */
  codigoIbge: string | null;
  /** CNAE principal, 7 dígitos sem pontuação. */
  cnaePrincipal: string | null;
  /** null: a Receita não diz MEI nem Simples; o usuário escolhe com o contador. */
  regimeSugerido: RegimeSugerido | null;
}

export type ResultadoFonte =
  | { tipo: "ok"; dados: DadosCnpj }
  | { tipo: "nao_encontrado" }
  | { tipo: "invalido" }
  | { tipo: "indisponivel"; motivo: "timeout" | "rede" | "status" | "resposta" };

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});

const texto = (v: unknown): string | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = String(v).replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

const digitos = (v: unknown, tamanho: number, completarZeros = false): string | null => {
  const t = texto(v);
  if (!t) return null;
  let d = t.replace(/\D/g, "");
  if (completarZeros && d.length > 0 && d.length < tamanho) d = d.padStart(tamanho, "0");
  return d.length === tamanho ? d : null;
};

const PALAVRAS_MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);

/** "RUA DAS FLORES" -> "Rua das Flores". Endereço da Receita vem todo em maiúsculas. */
export function capitalizar(v: string | null): string | null {
  if (!v) return v;
  return v
    .toLowerCase()
    .split(" ")
    .map((p, i) => (i > 0 && PALAVRAS_MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

const juntarLogradouro = (tipo: unknown, nome: unknown): string | null => {
  const t = texto(tipo);
  const n = texto(nome);
  if (!n) return null;
  // Algumas bases já trazem o tipo no nome ("RUA X"): não repete.
  if (t && !n.toUpperCase().startsWith(`${t.toUpperCase()} `)) return capitalizar(`${t} ${n}`);
  return capitalizar(n);
};

const email = (v: unknown): string | null => {
  const t = texto(v);
  return t && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t.toLowerCase() : null;
};

const uf = (v: unknown): string | null => {
  const t = texto(v);
  return t && /^[A-Za-z]{2}$/.test(t) ? t.toUpperCase() : null;
};

const simNaoCnpjWs = (v: unknown): boolean =>
  v === true || (typeof v === "string" && ["sim", "s"].includes(v.trim().toLowerCase()));

const regime = (mei: boolean, simples: boolean): RegimeSugerido | null =>
  mei ? "mei" : simples ? "simples_nacional" : null;

export function normalizarBrasilApi(corpo: unknown): DadosCnpj | null {
  const c = obj(corpo);
  const razaoSocial = texto(c.razao_social);
  if (!razaoSocial) return null;
  return {
    razaoSocial,
    nomeFantasia: texto(c.nome_fantasia),
    email: email(c.email),
    cep: digitos(c.cep, 8, true),
    logradouro: juntarLogradouro(c.descricao_tipo_de_logradouro, c.logradouro),
    numero: texto(c.numero),
    complemento: capitalizar(texto(c.complemento)),
    bairro: capitalizar(texto(c.bairro)),
    cidade: capitalizar(texto(c.municipio)),
    uf: uf(c.uf),
    codigoIbge: digitos(c.codigo_municipio_ibge, 7),
    cnaePrincipal: digitos(c.cnae_fiscal, 7, true),
    regimeSugerido: regime(c.opcao_pelo_mei === true, c.opcao_pelo_simples === true),
  };
}

export function normalizarCnpjWs(corpo: unknown): DadosCnpj | null {
  const c = obj(corpo);
  const e = obj(c.estabelecimento);
  const s = obj(c.simples);
  const razaoSocial = texto(c.razao_social);
  if (!razaoSocial) return null;
  return {
    razaoSocial,
    nomeFantasia: texto(e.nome_fantasia),
    email: email(e.email),
    cep: digitos(e.cep, 8, true),
    logradouro: juntarLogradouro(e.tipo_logradouro, e.logradouro),
    numero: texto(e.numero),
    complemento: capitalizar(texto(e.complemento)),
    bairro: capitalizar(texto(e.bairro)),
    cidade: capitalizar(texto(obj(e.cidade).nome)),
    uf: uf(obj(e.estado).sigla),
    codigoIbge: digitos(obj(e.cidade).ibge_id, 7),
    cnaePrincipal: digitos(obj(e.atividade_principal).id, 7, true),
    regimeSugerido: regime(simNaoCnpjWs(s.mei), simNaoCnpjWs(s.simples)),
  };
}

export interface Fonte {
  nome: NomeFonte;
  url: (cnpj: string) => string;
  normalizar: (corpo: unknown) => DadosCnpj | null;
}

export const BRASILAPI: Fonte = {
  nome: "brasilapi",
  url: (cnpj) => `https://brasilapi.com.br/api/cnpj/v1/${cnpj}`,
  normalizar: normalizarBrasilApi,
};

export const CNPJWS: Fonte = {
  nome: "cnpjws",
  url: (cnpj) => `https://publica.cnpj.ws/cnpj/${cnpj}`,
  normalizar: normalizarCnpjWs,
};

/**
 * Uma consulta com tempo limite. Nunca lança: qualquer falha vira "indisponivel".
 * O corpo é lido e normalizado aqui mesmo; a resposta bruta não sai desta função.
 */
export async function consultarFonte(
  fonte: Fonte,
  cnpj: string,
  op: { fetch: typeof fetch; tempoMs: number },
): Promise<ResultadoFonte> {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), op.tempoMs);
  try {
    const resp = await op.fetch(fonte.url(cnpj), {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "mecapp-consulta-cnpj" },
      signal: controle.signal,
    });
    if (resp.status === 404) {
      await resp.body?.cancel();
      return { tipo: "nao_encontrado" };
    }
    if (resp.status === 400) {
      await resp.body?.cancel();
      return { tipo: "invalido" };
    }
    if (!resp.ok) {
      await resp.body?.cancel();
      return { tipo: "indisponivel", motivo: "status" };
    }
    let corpo: unknown;
    try {
      corpo = await resp.json();
    } catch {
      return { tipo: "indisponivel", motivo: controle.signal.aborted ? "timeout" : "resposta" };
    }
    const dados = fonte.normalizar(corpo);
    return dados ? { tipo: "ok", dados } : { tipo: "indisponivel", motivo: "resposta" };
  } catch {
    return { tipo: "indisponivel", motivo: controle.signal.aborted ? "timeout" : "rede" };
  } finally {
    clearTimeout(timer);
  }
}
