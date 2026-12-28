// Fakes da ativação da produção (D3, Entrega B): a Spedy de PRODUÇÃO na camada de
// rede, com memória e falhas programáveis (os adaptadores REAIS montam URL, chave e
// corpo), e a loja em memória com as mesmas regras das funções SQL. As funções SQL de
// verdade rodam os MESMOS cenários em scripts/testes-fiscal/ativacao-d3b-fluxo.test.ts.
// Tudo FALSO.
import { type Linha, MARCADOR_TITULAR } from "../fiscal/acesso.ts";
import { configurarNfseProducao } from "../fiscal/configurarNfseProducao.ts";
import { criarSpedyEmpresaProducao } from "../fiscal/spedyEmpresaProducao.ts";
import { hashTermos, VERSAO_TERMOS_FISCAIS } from "../fiscal/termosFiscais.ts";
import type { BancoAtivacao, ResultadoInicio } from "../../fiscal-producao-ativar/banco.ts";
import type { Dependencias } from "../../fiscal-producao-ativar/ativar.ts";
import { bancoFake } from "./bancoFake.ts";
import { ADMIN, CONFIG_ID, DONO_LIBERADO, lojaMatriz, segredoCifrado } from "./fiscalFake.ts";
import { configNfse, montarDepsNfse, provedorNfseFake } from "./nfseFake.ts";
import { pfxFake } from "./pfxFake.ts";
import { CFG_LOJA, CHAVE_REAL, CHAVE_TESTE, CHAVE_TITULAR_PROD, TITULAR_PROD } from "./producaoFake.ts";


export const CNPJ_LOJA = "11222333000181";
export const CNPJ_TITULAR = "99888777000181";
export const OUTRO_CNPJ = "44555666000181";
export const SENHA = "senha-ficticia";
export const HOJE = "2026-12-28";
export const EMPRESA_NOVA = "emp-real-nova";
export const PFX = pfxFake({ cnpj: CNPJ_LOJA, vence: "2049-01-01T12:00:00Z" });

/** O que a tela Fiscal já deixou pronto antes da ativação. */
export const CONFIG_PRONTA: Linha = {
  regime_tributario: "simples_nacional", cnae: "9511800", codigo_ibge_municipio: "3503307",
  nfse_codigo_tributacao_nacional: "140201", nfse_aliquota_simples: 6, nfse_revisado_contador: true,
};
export const CADASTRO_PRONTO: Linha = { razao_social: "Loja Ficticia Ltda", nome_loja: "Loja Ficticia", cnpj: "11.222.333/0001-81", tipo_documento: "cnpj" };

/** 400/403/500 = resposta; queda = rede cai; feito_e_caiu = a Spedy fez, mas a resposta se perdeu. */
export type Falha = 400 | 403 | 500 | "queda" | "feito_e_caiu" | "ignorou" | "estranha";

export function spedyProducaoFake() {
  const chamadas: { metodo: string; url: string; chave: string; tipo: string | null; campos: string[] }[] = [];
  const falhas: Record<string, Falha> = {};
  const empresas: Linha[] = [{ id: TITULAR_PROD, federalTaxNumber: CNPJ_TITULAR }];
  const s = {
    chamadas, falhas, empresas,
    porPagina: 1,
    settings: { serviceInvoice: { environmentType: "simulation", issueType: "normal", series: null, nextNumber: null, sendCityTaxNumber: "no" }, productInvoice: { series: "9" } } as Linha,
    certificados: [] as Linha[],
    /** O que a Spedy guarda ao receber o .pfx (os testes trocam para simular leitura estranha). */
    aoReceber: { kind: "own", isDefault: true, isActive: true, expirationAt: "2049-01-01T12:00:00Z", holderFederalTaxNumber: CNPJ_LOJA } as Linha,
    aoChamar: (_rota: string) => {},
    criadas: () => chamadas.filter((c) => c.metodo === "POST" && c.url.endsWith("/companies")).length,
    fetch: undefined as unknown as typeof fetch,
  };
  s.fetch = (async (url: string, init: RequestInit = {}) => {
    await Promise.resolve();
    const metodo = init.method ?? "GET";
    const u = new URL(url);
    const partes = u.pathname.split("/").slice(2); // sem "" e "v1"
    const rota = `${metodo} ${partes[0]}${partes.length > 1 ? "/id" : ""}${partes[2] ? `/${partes[2]}` : ""}`;
    const form = init.body instanceof FormData ? init.body : null;
    chamadas.push({
      metodo, url, chave: new Headers(init.headers).get("X-Api-Key") ?? "",
      tipo: form ? String(form.get("kind")) : null,
      campos: form ? [...form.keys()] : typeof init.body === "string" ? Object.keys(JSON.parse(init.body)) : [],
    });
    s.aoChamar(rota);
    const r = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    const falha = falhas[rota];
    if (falha === "queda") throw new TypeError("rede caiu");
    if (typeof falha === "number") return r({ errors: [{ message: "recusado" }] }, falha);
    if (falha === "estranha") return r({ oi: 1 });
    let resposta: Response;
    if (rota === "GET companies") {
      const page = Number(u.searchParams.get("page"));
      const items = empresas.slice((page - 1) * s.porPagina, page * s.porPagina);
      resposta = r({ items, totalCount: empresas.length, hasNext: page * s.porPagina < empresas.length });
    } else if (rota === "GET companies/id") resposta = r(empresas.find((e) => e.id === partes[1]) ?? {}, 200);
    else if (rota === "POST companies") {
      const corpo = JSON.parse(String(init.body)) as Linha;
      empresas.push({ id: EMPRESA_NOVA, federalTaxNumber: corpo.federalTaxNumber });
      resposta = r({ id: EMPRESA_NOVA, apiCredentials: { apiKey: CHAVE_REAL } });
    } else if (rota === "GET companies/id/settings") resposta = r(s.settings);
    else if (rota === "PUT companies/id/settings") {
      if (falha !== "ignorou") s.settings = { ...s.settings, ...(JSON.parse(String(init.body)) as Linha) };
      resposta = r({});
    } else if (rota === "POST companies/id/certificates") {
      s.certificados = [s.aoReceber];
      resposta = r({});
    } else if (rota === "GET companies/id/certificates") resposta = r(s.certificados);
    else throw new Error(`rota inesperada: ${rota}`);
    if (falha === "feito_e_caiu") throw new TypeError("resposta perdida");
    return resposta;
  }) as unknown as typeof fetch;
  return s;
}

/** Uma loja pronta para ativar, igual em memória e no Postgres de teste. */
export interface LojaAtivacao {
  deps: Dependencias;
  spedy: ReturnType<typeof spedyProducaoFake>;
  logs: string[];
  /** A linha de fiscal_empresas_producao que ocupa vaga. */
  linha: () => Promise<Linha | null>;
  vagas: () => Promise<number>;
  ambiente: () => Promise<string>;
  liberar: (d: "liberada" | "bloqueada") => Promise<void>;
  cnpjDoCadastro: (cnpj: string) => Promise<void>;
  teto: (n: number) => Promise<void>;
  /** Passa dos 5 minutos da tentativa. */
  vencerPrazo: () => Promise<void>;
  aceitarTermos: (sim: boolean) => Promise<void>;
  /** Config, segredo e notas nº 1 e 2 da titular, para comparar. */
  titular: () => Promise<string>;
  freio: { ligado: boolean };
  /** Nomes de funções SQL que falham neste teste. */
  rpcFora: Set<string>;
}

export function pedido(o: { token?: string; pfx?: Uint8Array; senha?: string; serie?: string; numero?: string; confirmar?: string } = {}) {
  const form = new FormData();
  form.append("certificado", new Blob([(o.pfx ?? PFX) as Uint8Array<ArrayBuffer>]), "loja.pfx");
  form.append("senha", o.senha ?? SENHA);
  form.append("serie", o.serie ?? "1");
  form.append("proximo_numero", o.numero ?? "43");
  form.append("confirmar_nota_real", o.confirmar ?? "true");
  return new Request("http://local/x", { method: "POST", headers: { Authorization: `Bearer ${o.token ?? "token-dono"}` }, body: form });
}

/** Partes comuns às duas montagens: adaptadores reais sobre a Spedy falsa. */
export function ligarSpedy(spedy: ReturnType<typeof spedyProducaoFake>) {
  return {
    provedor: criarSpedyEmpresaProducao({ fetch: spedy.fetch, chaveTitular: CHAVE_TITULAR_PROD }),
    chaveTitular: () => CHAVE_TITULAR_PROD,
    titularId: () => TITULAR_PROD,
    configurarNfse: (id: string, n: { serie: string; proximoNumero: number }) =>
      configurarNfseProducao({ fetch: spedy.fetch, chaveTitular: CHAVE_TITULAR_PROD, titularId: TITULAR_PROD }, id, n),
  };
}

export async function lojaEmMemoria(): Promise<LojaAtivacao> {
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [
      configNfse({ ambiente: "producao", spedy_company_id: TITULAR_PROD }),
      configNfse({ id: CFG_LOJA, user_id: DONO_LIBERADO, ambiente: "homologacao", spedy_company_id: "emp-teste", ...CONFIG_PRONTA }),
    ],
    fiscal_segredos: [
      { id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR },
      { id: "seg-2", config_id: CFG_LOJA, api_key_cifrada: await segredoCifrado(CHAVE_TESTE, CFG_LOJA) },
    ],
    fiscal_empresas_producao: [],
    fiscal_aceites: [{ id: "ac-1", user_id: DONO_LIBERADO, versao: VERSAO_TERMOS_FISCAIS, hash_sha256: await hashTermos() }],
    configuracoes_loja: [lojaMatriz(), lojaMatriz({ id: "loja-2", user_id: DONO_LIBERADO, ...CADASTRO_PRONTO })],
    notas_fiscais: [1, 2].map((n) => ({ id: `nota-${n}`, user_id: ADMIN, numero: String(n), status: "autorizada", ambiente: "producao" })),
  };
  let decisao = "liberada";
  let congelado = CNPJ_LOJA;
  let teto = 30;
  const spedy = spedyProducaoFake();
  const freio = { ligado: false };
  const rpcFora = new Set<string>();
  const linhas = () => tabelas.fiscal_empresas_producao;
  const atual = () => linhas().find((l) => l.estado !== "liberada");
  const cadastro = () => String(tabelas.configuracoes_loja[1].cnpj).replace(/\D/g, "");
  const situacao = () => (decisao === "liberada" ? "liberada_admin" : "bloqueada");
  const minha = (id: string, codigo: string) => linhas().find((l) => l.id === id && l.reserva_token === codigo);
  const nada = (resultado: ResultadoInicio) => ({ resultado, vagaId: null, codigo: null, empresaId: null });
  const comecar = (l: Linha, resultado: ResultadoInicio) => {
    l.reserva_token = crypto.randomUUID();
    l.andamento = true;
    return { resultado, vagaId: String(l.id), codigo: String(l.reserva_token), empresaId: (l.spedy_company_id as string | null) ?? null };
  };
  const rpc = <A extends unknown[], T>(nome: string, fn: (...a: A) => T) => (...a: A): Promise<T> =>
    Promise.resolve().then(() => {
      if (rpcFora.has(nome)) throw new Error(`${nome} indisponível`);
      return fn(...a);
    });
  const banco: BancoAtivacao = {
    iniciar: rpc("fiscal_producao_iniciar", (userId: string, configId: string, cnpj: string) => {
      const l = atual();
      if (!l) {
        if (situacao() !== "liberada_admin") return nada("nao_liberada");
        if (cnpj !== congelado || cadastro() !== congelado) return nada("cnpj_diferente");
        if (1 >= teto) return nada("sem_vaga"); // a titular ocupa 1
        const nova: Linha = { id: crypto.randomUUID(), config_id: configId, user_id: userId, cnpj, estado: "reservada", spedy_company_id: null, api_key_cifrada: null, criacao_iniciada_em: null };
        linhas().push(nova);
        return comecar(nova, "criar");
      }
      if (l.andamento) return nada("em_andamento");
      if (l.estado === "reservada" && !l.spedy_company_id && l.criacao_iniciada_em) l.estado = "incerta";
      if (l.estado === "incerta") return nada("incerta");
      if (cnpj !== l.cnpj) return nada("cnpj_diferente");
      if (l.estado === "ativa") return comecar(l, "renovar");
      if (situacao() !== "liberada_admin") return nada("nao_liberada");
      if (cadastro() !== l.cnpj) return nada("cnpj_diferente");
      return comecar(l, l.spedy_company_id ? "continuar" : "criar");
    }),
    criacaoIniciada: rpc("fiscal_producao_criacao_iniciada", (id: string, codigo: string) => {
      const l = minha(id, codigo);
      if (!l || l.estado !== "reservada" || l.spedy_company_id || l.criacao_iniciada_em) return false;
      l.criacao_iniciada_em = "agora";
      return true;
    }),
    gravarEmpresa: rpc("fiscal_gravar_empresa_producao", (id: string, codigo: string, empresa: string, chave: string) => {
      const l = minha(id, codigo);
      if (!l || l.estado !== "reservada" || l.spedy_company_id) return false;
      Object.assign(l, { spedy_company_id: empresa, api_key_cifrada: chave });
      return true;
    }),
    marcarIncerta: rpc("fiscal_marcar_vaga_incerta", (id: string, codigo: string) => {
      const l = minha(id, codigo);
      if (!l || l.estado !== "reservada" || l.spedy_company_id) return false;
      l.estado = "incerta";
      return true;
    }),
    devolver: rpc("fiscal_devolver_vaga", (id: string, codigo: string) => {
      const l = minha(id, codigo);
      if (!l || l.estado !== "reservada" || l.spedy_company_id) return false;
      l.estado = "liberada";
      return true;
    }),
    ativar: rpc("fiscal_ativar_empresa_producao", (id: string, codigo: string) => {
      const l = minha(id, codigo);
      if (!l || l.estado !== "reservada" || !l.spedy_company_id || l.certificado_status !== "valido" || cadastro() !== l.cnpj || situacao() !== "liberada_admin") return false;
      l.estado = "ativa";
      tabelas.fiscal_config[1].ambiente = "producao";
      return true;
    }),
    encerrar: rpc("fiscal_producao_encerrar", (id: string, codigo: string) => {
      const l = minha(id, codigo);
      if (!l) return false;
      l.andamento = false;
      return true;
    }),
  };
  const nfse = provedorNfseFake().provedor;
  const tentativas: { r: string }[] = [];
  const { deps, logs } = montarDepsNfse(tabelas, nfse, {
    db: bancoFake(tabelas),
    hoje: () => HOJE,
    tentativasSenha: {
      registrar: () => {
        const permitido = tentativas.filter((t) => t.r !== "ok" && t.r !== "outro").length < 5;
        if (permitido) tentativas.push({ r: "pendente" });
        return Promise.resolve({ permitido, id: permitido ? tentativas.length : null, tentarEm: null });
      },
      concluir: (id, r) => (tentativas[id - 1].r = r, Promise.resolve()),
    },
    producao: {
      nfse, chaveTitular: () => CHAVE_TITULAR_PROD, titularId: () => TITULAR_PROD, usuariosLiberados: () => ADMIN,
      loja: { freioLigado: () => freio.ligado, situacao: () => Promise.resolve(situacao()) },
    },
  });
  const aceites = tabelas.fiscal_aceites;
  return {
    deps: { ...deps, ...ligarSpedy(spedy), banco },
    spedy, logs, freio, rpcFora,
    linha: () => Promise.resolve(atual() ?? null),
    vagas: () => Promise.resolve(1 + (atual() ? 1 : 0)),
    ambiente: () => Promise.resolve(String(tabelas.fiscal_config[1].ambiente)),
    liberar: (d) => {
      decisao = d;
      if (d === "liberada") congelado = cadastro();
      return Promise.resolve();
    },
    cnpjDoCadastro: (c) => (tabelas.configuracoes_loja[1].cnpj = c, Promise.resolve()),
    teto: (n) => (teto = n, Promise.resolve()),
    vencerPrazo: () => (linhas().forEach((l) => (l.andamento = false)), Promise.resolve()),
    aceitarTermos: (sim) => (tabelas.fiscal_aceites = sim ? aceites : [], Promise.resolve()),
    titular: () => Promise.resolve(JSON.stringify([tabelas.fiscal_config[0], tabelas.fiscal_segredos[0], tabelas.notas_fiscais])),
  };
}
