// Fakes comuns aos testes das Edge Functions fiscais da etapa 3: tokens, admin,
// provedor (emissor) roteirizado e chave mestra de teste. Valores FALSOS.
import type { DependenciasFiscais, StatusDonoFiscal } from "../fiscal/acesso.ts";
import { cifrar, importarChaveMestra } from "../fiscal/cifra.ts";
import type { ArquivoCertificado, DadosEmpresa, EmpresaCriada, EmpresaTitular, EstadoEmpresa, ProvedorFiscal } from "../fiscal/provedor.ts";
import { bancoFake } from "./bancoFake.ts";

export const ADMIN = "11111111-1111-1111-1111-111111111111";
/** Dono de loja SEM liberação fiscal (o "lojista" de sempre: recusado como antes). */
export const LOJISTA = "22222222-2222-2222-2222-222222222222";
/** Parte D: dono de OUTRA loja, com o fiscal liberado (fiscal_acesso_dono = 'liberado'). */
export const DONO_LIBERADO = "44444444-4444-4444-4444-444444444444";
/** Parte D: funcionário (login vinculado) e gerente de filial da loja liberada. */
export const FUNCIONARIO = "55555555-5555-5555-5555-555555555555";
export const GERENTE = "66666666-6666-6666-6666-666666666666";
export const TOKENS: Record<string, string> = {
  "token-admin": ADMIN,
  "token-lojista": LOJISTA,
  "token-dono": DONO_LIBERADO,
  "token-funcionario": FUNCIONARIO,
  "token-gerente": GERENTE,
};
/** O que fiscal_acesso_dono devolveria para cada usuário (o admin nunca chega a perguntar). */
export const STATUS_DONO: Record<string, StatusDonoFiscal> = {
  [LOJISTA]: "nao_liberado",
  [DONO_LIBERADO]: "liberado",
  [FUNCIONARIO]: "funcionario",
  [GERENTE]: "gerente",
};
export const CONFIG_ID = "cfg-matriz";
export const CHAVE_EMPRESA_FALSA = "chave-empresa-falsa-0000";
/** Chave da titular (secret SPEDY_SANDBOX_API_KEY) e id da titular (SPEDY_SANDBOX_TITULAR_ID): FALSOS. */
export const CHAVE_TITULAR_FALSA = "chave-titular-falsa-9999";
export const TITULAR_ID_FALSO = "titular-falsa-1";
/** CNPJ de exemplo (dígitos verificadores válidos), diferente do da loja de teste. */
export const CNPJ_TITULAR_FALSO = "11222333000181";
/** 32 bytes fixos em base64: só para testes. */
export const CHAVE_MESTRA_TESTE = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => 255 - i)));

export type Linha = Record<string, unknown>;

export const configMatriz = (extra: Linha = {}): Linha => ({
  id: CONFIG_ID,
  user_id: ADMIN,
  empresa_id: null,
  ambiente: "homologacao",
  ativo: false,
  regime_tributario: "simples_nacional",
  cnae: "9511800",
  codigo_ibge_municipio: "3550308",
  spedy_company_id: null,
  certificado_validade: null,
  certificado_status: null,
  ...extra,
});

export const lojaMatriz = (extra: Linha = {}): Linha => ({
  id: "loja-1",
  user_id: ADMIN,
  empresa_id: null,
  nome_loja: "Loja Teste",
  razao_social: "Loja Teste Ltda",
  cnpj: "12.345.678/0001-90",
  estado: "SP",
  logradouro: "Rua Exemplo",
  numero: "1",
  bairro: "Centro",
  cep: "01000-000",
  created_at: "2026-01-01T00:00:00Z",
  ...extra,
});

export async function segredoCifrado(chave = CHAVE_EMPRESA_FALSA, configId = CONFIG_ID): Promise<string> {
  return await cifrar(chave, await importarChaveMestra(CHAVE_MESTRA_TESTE), configId);
}

type Resposta<T> = T | Error | (() => T | Promise<T>);

export function provedorFake(roteiro: {
  criar?: Resposta<EmpresaCriada>;
  certificado?: Resposta<void>;
  ler?: Resposta<EstadoEmpresa>;
  titular?: Resposta<EmpresaTitular>;
} = {}) {
  const chamadas: { metodo: string; args: unknown[] }[] = [];
  const responder = async <T>(r: Resposta<T> | undefined, padrao: T): Promise<T> => {
    if (r instanceof Error) throw r;
    if (typeof r === "function") return await (r as () => T | Promise<T>)();
    return r ?? padrao;
  };
  const provedor: ProvedorFiscal = {
    lerEmpresaTitular: (id: string) => {
      chamadas.push({ metodo: "lerEmpresaTitular", args: [id] });
      // Padrão: titular com CNPJ DIFERENTE do da loja de teste (fluxo normal de criar).
      return responder(roteiro.titular, { id, cnpj: CNPJ_TITULAR_FALSO });
    },
    criarEmpresa: (d: DadosEmpresa) => {
      chamadas.push({ metodo: "criarEmpresa", args: [d] });
      return responder(roteiro.criar, { id: "emp-falsa-1", apiKey: CHAVE_EMPRESA_FALSA });
    },
    enviarCertificado: (id: string, chave: string, arq: ArquivoCertificado, senha: string) => {
      chamadas.push({ metodo: "enviarCertificado", args: [id, chave, arq, senha] });
      return responder(roteiro.certificado, undefined);
    },
    lerEmpresa: (id: string, chave: string) => {
      chamadas.push({ metodo: "lerEmpresa", args: [id, chave] });
      return responder(roteiro.ler, { certificado: { validade: "2027-03-09", ativo: true, documentoTitular: "12345678000190" } });
    },
  };
  return { provedor, chamadas };
}

/** Monta dependências com banco/provedor/log falsos; devolve também o que foi registrado. */
export function montarDeps(
  tabelas: Record<string, Linha[]>,
  provedor: ProvedorFiscal,
  extra: Partial<DependenciasFiscais> = {},
) {
  const logs: string[] = [];
  const deps: DependenciasFiscais = {
    usuarioDoToken: (t) => Promise.resolve(TOKENS[t] ?? null),
    ehAdmin: (id) => Promise.resolve(id === ADMIN),
    acessoDono: (id) => Promise.resolve(STATUS_DONO[id] ?? "nao_liberado"),
    ativacaoDesligada: () => false,
    db: bancoFake(tabelas),
    provedor,
    chaveMestra: () => importarChaveMestra(CHAVE_MESTRA_TESTE),
    chaveTitular: () => CHAVE_TITULAR_FALSA,
    titularId: () => TITULAR_ID_FALSO,
    hoje: () => "2026-12-16",
    // D3: longe do limite de senhas; os testes de força bruta trocam.
    tentativasSenha: { registrar: () => Promise.resolve({ permitido: true, id: 1, tentarEm: null }), concluir: () => Promise.resolve() },
    log: (passo, detalhes) => logs.push(`${passo} ${JSON.stringify(detalhes ?? {})}`),
    ...extra,
  };
  return { deps, logs };
}

export const postJson = (token?: string, corpo: unknown = {}) =>
  new Request("http://local/fiscal", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(corpo),
  });
