// Fake da D3: uma loja (dono liberado) JÁ ativada em produção, com empresa real,
// certificado, termos e empresa de teste, ao lado da loja titular do admin. Tudo FALSO.
import { cifrarProducao, importarChaveMestra } from "../fiscal/cifra.ts";
import { type Linha, MARCADOR_TITULAR } from "../fiscal/acesso.ts";
import { AMBIENTE_PRODUCAO } from "../fiscal/nfse.ts";
import type { UsoNotas } from "../fiscal/limiteNotas.ts";
import type { AcessoProducaoNfse } from "../fiscal/nfseAcesso.ts";
import { hashTermos, VERSAO_TERMOS_FISCAIS } from "../fiscal/termosFiscais.ts";
import { ADMIN, CHAVE_MESTRA_TESTE, CONFIG_ID, DONO_LIBERADO, lojaMatriz, provedorFake, segredoCifrado } from "./fiscalFake.ts";
import { bancoComIndice, clienteCpf, configNfse, montarDepsNfse, notaEmissor, osBase, provedorNfseFake } from "./nfseFake.ts";

export const CFG_LOJA = "cfg-loja-d3";
export const EMPRESA_REAL = "emp-real-d3";
export const EMPRESA_TESTE = "emp-teste-d3";
export const CNPJ_LOJA = "98765432000198";
export const CHAVE_REAL = "chave-real-da-loja-falsa-1";
export const CHAVE_TESTE = "chave-teste-da-loja-falsa-1";
export const CHAVE_TITULAR_PROD = "chave-titular-prod-falsa-1";
export const TITULAR_PROD = "titular-prod-falsa-1";
export const OS_LOJA = "aaaaaaaa-0000-4000-8000-0000000000d1";
export const CLIENTE_LOJA = "cccccccc-0000-4000-8000-0000000000d1";
export const NOTA_REAL = "bbbbbbbb-0000-4000-8000-0000000000d1";
export const NOTA_TESTE = "bbbbbbbb-0000-4000-8000-0000000000d2";
export const NOTAS_TITULAR = ["bbbbbbbb-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"];

const nota = (id: string, dono: string, os: string, extra: Linha): Linha => ({
  id, user_id: dono, empresa_id: null, tipo: "nfse", origem: "os", origem_id: os, referencia: `nfse-os-${os}-1`, status: "autorizada",
  tentativa: 1, spedy_status: "authorized", protocolo: "p", xml_url: "x.xml", pdf_url: "x.pdf", emitida_em: "2026-12-10T12:00:00.000Z",
  cancelada_em: null, motivo_cancelamento: null, motivo_erro: null, incerto: false, retorno: null, created_at: "2026-12-10T11:59:00.000Z", ...extra,
});

export const notaReal = (extra: Linha = {}) =>
  nota(NOTA_REAL, DONO_LIBERADO, OS_LOJA, { ambiente: "producao", ambiente_emissor: "production", numero: "7", spedy_id: "nf-real-7", ...extra });
export const notaTeste = (extra: Linha = {}) =>
  nota(NOTA_TESTE, DONO_LIBERADO, "aaaaaaaa-0000-4000-8000-0000000000d9", { ambiente: "homologacao", ambiente_emissor: "development", numero: "3", spedy_id: "nf-teste-3", ...extra });

export interface OpLoja {
  notas?: Linha[];
  freio?: boolean | Error;
  situacao?: string | Error;
  uso?: UsoNotas | Error;
  semLimite?: boolean | Error;
  desligada?: boolean;
  statusDono?: string | Error;
  ambienteConfig?: string;
}

export async function lojaEmProducao(op: OpLoja = {}) {
  const mestra = await importarChaveMestra(CHAVE_MESTRA_TESTE);
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [
      configNfse({ ambiente: "producao", spedy_company_id: TITULAR_PROD }),
      configNfse({ id: CFG_LOJA, user_id: DONO_LIBERADO, ambiente: op.ambienteConfig ?? "producao", spedy_company_id: EMPRESA_TESTE, certificado_validade: "2020-01-01", certificado_status: "vencido" }),
    ],
    fiscal_segredos: [
      { id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR },
      { id: "seg-2", config_id: CFG_LOJA, api_key_cifrada: await segredoCifrado(CHAVE_TESTE, CFG_LOJA) },
    ],
    fiscal_empresas_producao: [{
      id: "ep-1", config_id: CFG_LOJA, user_id: DONO_LIBERADO, cnpj: CNPJ_LOJA, estado: "ativa", spedy_company_id: EMPRESA_REAL,
      api_key_cifrada: await cifrarProducao(CHAVE_REAL, mestra, { configId: CFG_LOJA, lojaId: DONO_LIBERADO, empresaId: EMPRESA_REAL }),
      certificado_validade: "2027-06-01", certificado_status: "valido",
    }],
    fiscal_aceites: [{ id: "ac-1", user_id: DONO_LIBERADO, versao: VERSAO_TERMOS_FISCAIS, hash_sha256: await hashTermos() }],
    ordens_servico: [osBase(), osBase({ id: OS_LOJA, user_id: DONO_LIBERADO, numero_os: "77", cliente_id: CLIENTE_LOJA })],
    clientes: [clienteCpf(), clienteCpf({ id: CLIENTE_LOJA, user_id: DONO_LIBERADO })],
    configuracoes_loja: [lojaMatriz({ cidade: "Araras" }), lojaMatriz({ id: "loja-2", user_id: DONO_LIBERADO, cnpj: "98.765.432/0001-98", cidade: "Araras" })],
    notas_fiscais: [
      nota(NOTAS_TITULAR[0], ADMIN, "aaaaaaaa-0000-4000-8000-000000000101", { ambiente: "producao", numero: "1", spedy_id: "nf-1" }),
      nota(NOTAS_TITULAR[1], ADMIN, "aaaaaaaa-0000-4000-8000-000000000102", { ambiente: "producao", numero: "2", spedy_id: "nf-2" }),
      ...(op.notas ?? []),
    ],
    notas_fiscais_eventos: [],
    empresas: [],
  };
  const sandbox = provedorNfseFake();
  const prod = provedorNfseFake({
    config: { ambiente: AMBIENTE_PRODUCAO, metodoEmissao: "annfs", serie: "1", proximoNumero: 8 },
    emitir: notaEmissor({ ambiente: AMBIENTE_PRODUCAO }),
    consultar: notaEmissor({ ambiente: AMBIENTE_PRODUCAO, status: "authorized", numero: "7", protocolo: "p" }),
    cancelar: notaEmissor({ ambiente: AMBIENTE_PRODUCAO, status: "authorized" }),
  });
  const leitura = provedorFake({ ler: { certificado: { validade: "2028-01-01", ativo: true, documentoTitular: CNPJ_LOJA } } });
  /** Ordem em que cada trava foi consultada (secret, RPC, tabela, limite). */
  const ordem: string[] = [];
  const passo = <T>(nome: string, v: T | Error): T => {
    ordem.push(nome);
    if (v instanceof Error) throw v;
    return v;
  };
  const producao: AcessoProducaoNfse = {
    nfse: prod.provedor,
    chaveTitular: () => CHAVE_TITULAR_PROD,
    titularId: () => TITULAR_PROD,
    usuariosLiberados: () => ADMIN,
    empresa: leitura.provedor,
    loja: {
      freioLigado: () => passo("freio", op.freio ?? false),
      situacao: () => Promise.resolve().then(() => passo("situacao", op.situacao ?? "liberada_admin")),
    },
  };
  const { deps, logs } = montarDepsNfse(tabelas, sandbox.provedor, {
    producao,
    ativacaoDesligada: () => op.desligada === true,
    usoNotasMes: () => Promise.resolve().then(() => passo("limite", op.uso ?? { usadas: 0, limite: 50 })),
    lojaSemLimite: () => Promise.resolve().then(() => passo("semLimite", op.semLimite ?? false)),
  });
  if (op.statusDono !== undefined) {
    deps.acessoDono = () => (op.statusDono instanceof Error ? Promise.reject(op.statusDono) : Promise.resolve(op.statusDono as "liberado"));
  }
  const banco = bancoComIndice(tabelas);
  /** Tabelas cuja leitura falha neste teste. */
  const foraDoAr = new Set<string>();
  deps.db = {
    from: (t: string) => {
      ordem.push(t);
      if (foraDoAr.has(t)) throw new Error(`leitura de ${t} falhou`);
      return banco.from(t);
    },
  };
  const titular = () => JSON.stringify([tabelas.fiscal_config[0], tabelas.fiscal_segredos[0], tabelas.notas_fiscais.filter((n) => n.user_id === ADMIN)]);
  const chamadas = () => sandbox.chamadas.length + prod.chamadas.length + leitura.chamadas.length;
  const eventos = () => tabelas.notas_fiscais_eventos.map((e) => (e.payload as Linha).motivo);
  return { tabelas, deps, logs, sandbox, prod, leitura, ordem, foraDoAr, titular, chamadas, eventos };
}
