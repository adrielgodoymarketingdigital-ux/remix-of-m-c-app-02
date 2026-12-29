// Fake do Fiscal 8: a loja da 5C com TODAS as camadas de produção prontas, contra uma
// Spedy de produção EM MEMÓRIA atrás do adaptador real. Cada teste tira uma camada.
// Chaves, CSC e CNPJ FALSOS; nenhuma chamada sai da máquina.
import type { Linha } from "../fiscal/acesso.ts";
import { cifrarProducao, importarChaveMestra } from "../fiscal/cifra.ts";
import type { UsoNotas } from "../fiscal/limiteNotas.ts";
import type { AcessoProducaoProdutos, ResultadoIniciar } from "../fiscal/produtosProducao.ts";
import { cifrarCscProducao } from "../fiscal/produtosProducao.ts";
import type { DependenciasProdutos } from "../fiscal/produtosAcesso.ts";
import { criarSpedyProdutos } from "../fiscal/spedyProdutos.ts";
import { ADMIN, CHAVE_MESTRA_TESTE, DONO_LIBERADO, provedorFake } from "./fiscalFake.ts";
import { CFG, loja5c, spedyFalsa } from "./produtosFake.ts";
import { CHAVE_REAL, CHAVE_TITULAR_PROD, CNPJ_LOJA, EMPRESA_REAL, TITULAR_PROD } from "./producaoFake.ts";
import { provedorNfseFake } from "./nfseFake.ts";

export const CSC_REAL = "CSC-REAL-FALSO-8-0123456789-zyxw";
export const CSC_REAL_ID = "000001";
export const AGORA = "2027-01-04T15:00:00.000Z";
export const numeracaoGravada = (extra: Linha = {}): Linha => ({ empresa: EMPRESA_REAL, serie: "1", proximo: 100, gravada_em: "2027-01-02T00:00:00Z", token: null, tentativa_ate: null, ...extra });
export const blocosProducao = () => ({
  consumerInvoice: { environmentType: "production", series: "1", nextNumber: 100, tokenId: CSC_REAL_ID, csc: CSC_REAL },
  productInvoice: { environmentType: "production", series: "1", nextNumber: 50 },
});

export interface OpProducao extends NonNullable<Parameters<typeof loja5c>[0]> {
  freio?: boolean;
  /** Decisão da loja para a NFS-e/produção (camada que já existia). */
  situacao?: string;
  decisaoProdutos?: string | Error;
  uso?: UsoNotas | Error;
  empresa?: Linha | null;
  semAceite?: boolean;
  numeracao?: Linha;
  real?: ReturnType<typeof spedyFalsa>;
  desligada?: boolean;
  statusDono?: "liberado" | "nao_liberado";
}

export const spedyReal = (op: Omit<NonNullable<Parameters<typeof spedyFalsa>[0]>, "producao"> = {}) =>
  spedyFalsa({ settings: blocosProducao(), ...op, producao: { chaveTitular: CHAVE_TITULAR_PROD, chaveEmpresa: CHAVE_REAL } });

export async function lojaProdutosReal(op: OpProducao = {}) {
  const mestra = await importarChaveMestra(CHAVE_MESTRA_TESTE);
  const l = await loja5c({
    ...op,
    // O certificado, o CSC e as séries de TESTE ficam ruins de propósito: em produção não podem valer.
    config: { ambiente: "producao", serie_nfce: "9", serie_nfe: "9", certificado_validade: "2020-01-01", certificado_status: "vencido", ...op.config },
    segredo: {
      csc_id: null, csc_token_cifrado: null,
      csc_producao_id: CSC_REAL_ID, csc_producao_token_cifrado: await cifrarCscProducao(CSC_REAL, mestra, CFG), csc_producao_enviado_em: "2027-01-02T00:00:00Z",
      numeracao_producao: op.numeracao ?? { nfce: numeracaoGravada(), nfe: numeracaoGravada({ proximo: 50 }) },
      ...op.segredo,
    },
  });
  Object.assign(l.tabelas.configuracoes_loja[0], { cnpj: "98.765.432/0001-98" });
  l.tabelas.fiscal_empresas_producao = op.empresa === null ? [] : [{
    id: "ep-8", config_id: CFG, user_id: DONO_LIBERADO, cnpj: CNPJ_LOJA, estado: "ativa", spedy_company_id: EMPRESA_REAL,
    api_key_cifrada: await cifrarProducao(CHAVE_REAL, mestra, { configId: CFG, lojaId: DONO_LIBERADO, empresaId: EMPRESA_REAL }),
    certificado_validade: "2027-06-01", certificado_status: "valido", ...op.empresa,
  }];
  if (op.semAceite) l.tabelas.fiscal_aceites = [];
  const real = op.real ?? spedyReal();

  // O que as RPCs da migration fazem, em memória (as de verdade: produtos-producao-8-pglite.mjs).
  const numeracao = () => (l.tabelas.fiscal_segredos[0].numeracao_producao ??= {}) as Record<string, Linha>;
  let tokens = 0;
  const producao: AcessoProducaoProdutos = {
    nfse: provedorNfseFake().provedor,
    chaveTitular: () => CHAVE_TITULAR_PROD,
    titularId: () => TITULAR_PROD,
    usuariosLiberados: () => ADMIN,
    empresa: provedorFake({ ler: { certificado: { validade: "2028-01-01", ativo: true, documentoTitular: CNPJ_LOJA } } }).provedor,
    loja: { freioLigado: () => op.freio ?? false, situacao: () => Promise.resolve((op.situacao ?? "liberada_admin")) },
    produtos: criarSpedyProdutos({ fetch: real.fetch, ambiente: "producao" }),
    decisaoProdutos: () => (op.decisaoProdutos instanceof Error ? Promise.reject(op.decisaoProdutos) : Promise.resolve(op.decisaoProdutos ?? "liberada")),
    numeracao: {
      iniciar: (_c, empresa, modelo, operacao) => {
        const n = numeracao()[modelo];
        const daEmpresa = n?.empresa === empresa ? n : null;
        const r = (resultado: ResultadoIniciar, token: string | null = null) => Promise.resolve({ resultado, token });
        if (daEmpresa?.tentativa_ate && String(daEmpresa.tentativa_ate) > AGORA) return r("em_andamento");
        if (operacao === "numerar" && daEmpresa?.gravada_em) return r("ja_gravada");
        if (operacao === "csc" && !daEmpresa?.gravada_em) return r("sem_numeracao");
        const token = `token-${++tokens}`;
        numeracao()[modelo] = { ...(daEmpresa ?? { empresa }), token, tentativa_ate: "2027-01-04T15:05:00.000Z" };
        return r("ok", token);
      },
      encerrar: (_c, modelo, token, gravada) => {
        const n = numeracao()[modelo];
        if (n?.token !== token) return Promise.resolve(false);
        Object.assign(n, { token: null, tentativa_ate: null }, gravada ? { serie: gravada.serie, proximo: gravada.proximoNumero, gravada_em: AGORA } : {});
        return Promise.resolve(true);
      },
    },
  };
  const deps: DependenciasProdutos = {
    ...l.deps,
    producao,
    ativacaoDesligada: () => op.desligada === true,
    ...(op.statusDono ? { acessoDono: () => Promise.resolve(op.statusDono!) } : {}),
    usoNotasMes: () => (op.uso instanceof Error ? Promise.reject(op.uso) : Promise.resolve(op.uso ?? { usadas: 0, limite: 50 })),
    ...op.deps,
  };
  return { ...l, deps, real, sandbox: l.spedy, numeracao };
}
