// Fakes dos testes de NFS-e (fase 4): emissor de NFS-e roteirizado, Storage em
// memória e banco com o índice único da "NFS-e ativa por OS". Valores FALSOS.
import type { Linha } from "../fiscal/acesso.ts";
import type { ConfigNfseEmpresa, MunicipioNfse, NotaServicoEmissor, ProvedorNfse } from "../fiscal/nfse.ts";
import type { DependenciasNfse } from "../fiscal/nfseAcesso.ts";
import { bancoFake } from "./bancoFake.ts";
import { ADMIN, CONFIG_ID, configMatriz, montarDeps, provedorFake, segredoCifrado } from "./fiscalFake.ts";

export const OS_ID = "aaaaaaaa-0000-4000-8000-000000000001";
export const OS_OUTRA_LOJA = "aaaaaaaa-0000-4000-8000-000000000002";
export const CLIENTE_ID = "cccccccc-0000-4000-8000-000000000001";
export const OUTRO_USUARIO = "33333333-3333-3333-3333-333333333333";
export const MATRIZ_ID = "eeeeeeee-0000-4000-8000-000000000001";
export const FILIAL_ID = "eeeeeeee-0000-4000-8000-000000000002";
export const MATRIZ_OUTRO_USUARIO = "eeeeeeee-0000-4000-8000-000000000003";

type Resposta<T> = T | Error | (() => T | Promise<T>);

export const notaEmissor = (extra: Partial<NotaServicoEmissor> = {}): NotaServicoEmissor => ({
  id: "nf-spedy-1",
  status: "enqueued",
  ambiente: "development",
  numero: null,
  protocolo: null,
  codigoProcessamento: null,
  mensagemProcessamento: null,
  ...extra,
});

const bytes = (t: string) => new TextEncoder().encode(t);

export function provedorNfseFake(roteiro: {
  config?: Resposta<ConfigNfseEmpresa>;
  emitir?: Resposta<NotaServicoEmissor>;
  consultar?: Resposta<NotaServicoEmissor>;
  buscar?: Resposta<NotaServicoEmissor | null>;
  xml?: Resposta<Uint8Array>;
  pdf?: Resposta<Uint8Array>;
  municipio?: Resposta<MunicipioNfse | null>;
  /** Padrão: pedido aceito, nota ainda "authorized" (a Spedy cancela de forma assíncrona). */
  cancelar?: Resposta<NotaServicoEmissor>;
} = {}) {
  const chamadas: { metodo: string; args: unknown[] }[] = [];
  const responder = async <T>(r: Resposta<T> | undefined, padrao: T): Promise<T> => {
    if (r instanceof Error) throw r;
    if (typeof r === "function") return await (r as () => T | Promise<T>)();
    return r === undefined ? padrao : r;
  };
  const reg = (metodo: string, ...args: unknown[]) => chamadas.push({ metodo, args });
  const provedor: ProvedorNfse = {
    lerConfigNfse: (id, chave) => (reg("lerConfigNfse", id, chave),
      responder(roteiro.config, { ambiente: "development", metodoEmissao: "annfs", serie: "1", proximoNumero: 15 })),
    emitir: (chave, corpo) => (reg("emitir", chave, corpo), responder(roteiro.emitir, notaEmissor())),
    consultar: (chave, id) => (reg("consultar", chave, id), responder(roteiro.consultar, notaEmissor({ status: "authorized", numero: "14", protocolo: "prot-1" }))),
    buscarPorIntegracao: (chave, id) => (reg("buscarPorIntegracao", chave, id), responder(roteiro.buscar, null)),
    baixarXml: async (chave, id) => (reg("baixarXml", chave, id), { bytes: await responder(roteiro.xml, bytes("<?xml version=\"1.0\"?><NFSe/>")) }),
    baixarPdf: async (chave, id) => (reg("baixarPdf", chave, id), { bytes: await responder(roteiro.pdf, bytes("%PDF-1.4 teste")) }),
    cancelar: (chave, id, motivo) => (reg("cancelar", chave, id, motivo),
      responder(roteiro.cancelar, notaEmissor({ id, status: "authorized", numero: "14", protocolo: "prot-1" }))),
    lerMunicipio: (ibge, chave) => (chave === undefined ? reg("lerMunicipio", ibge) : reg("lerMunicipio", ibge, chave), responder(roteiro.municipio, {
      codigoIbge: ibge,
      nome: "Cidade Teste",
      uf: "SP",
      provedores: [{ codigo: "nacional", nome: "Emissor Nacional", regimes: ["simplesNacional", "simplesNacionalMEI"], metodoEmissao: "annfs", autenticacao: "certificate" }],
    })),
  };
  return { provedor, chamadas, quantas: (m: string) => chamadas.filter((c) => c.metodo === m).length };
}

const ATIVOS = ["processando", "autorizada"];

/**
 * bancoFake + os índices únicos parciais de nota ativa por OS: insert ou
 * update que deixaria duas NFS-e (ou duas notas de produtos) ativas para a mesma OS volta erro 23505.
 */
export function bancoComIndice(tabelas: Record<string, Linha[]>) {
  const base = bancoFake(tabelas);
  // Três índices: NFS-e, e nota de produtos (NFC-e e NF-e juntas) da OS (5C) e da venda do PDV (Fiscal 9).
  const grupo = (tipo: unknown) => (tipo === "nfse" ? "servico" : tipo === "nfce" || tipo === "nfe" ? "produtos" : null);
  const conflito = (linha: Linha, ignorar?: unknown) =>
    grupo(linha.tipo) !== null && (linha.origem === "os" || (linha.origem === "venda" && grupo(linha.tipo) === "produtos")) && ATIVOS.includes(String(linha.status)) &&
    (tabelas.notas_fiscais ?? []).some((n) =>
      n.id !== ignorar && n.origem_id === linha.origem_id && grupo(n.tipo) === grupo(linha.tipo) && n.origem === linha.origem && ATIVOS.includes(String(n.status))
    );
  const erro = { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
  const falha = () => {
    // deno-lint-ignore no-explicit-any
    const f: any = { select: () => f, eq: () => f, maybeSingle: () => Promise.resolve(erro), then: (ok: (v: unknown) => unknown) => Promise.resolve(erro).then(ok) };
    return f;
  };
  return {
    from: (t: string) => {
      const b = base.from(t);
      if (t !== "notas_fiscais") return b;
      const insert = b.insert;
      b.insert = (p: Linha) => (conflito(p) ? falha() : insert(p));
      const update = b.update;
      b.update = (p: Linha) => {
        const eq = (c: string, v: unknown) => {
          const alvo = (tabelas.notas_fiscais ?? []).find((n) => n[c] === v);
          if (alvo && p.status && conflito({ ...alvo, ...p }, alvo.id)) return falha();
          return update(p).eq(c, v);
        };
        return { eq };
      };
      return b;
    },
  };
}

export const configNfse = (extra: Linha = {}): Linha =>
  configMatriz({
    spedy_company_id: "emp-falsa-1",
    certificado_status: "valido",
    certificado_validade: "2027-03-09",
    codigo_ibge_municipio: "3503307",
    nfse_codigo_tributacao_nacional: "010701",
    nfse_codigo_servico_municipal: null,
    nfse_codigo_nbs: null,
    nfse_item_lista_servico: null,
    nfse_aliquota_simples: 6,
    nfse_revisado_contador: true,
    ...extra,
  });

/** OS só com mão de obra (2 serviços, um com peça repassada) e uma peça que NÃO entra na nota. */
export const osBase = (extra: Linha = {}): Linha => ({
  id: OS_ID,
  user_id: ADMIN,
  empresa_id: null,
  numero_os: "1234",
  cliente_id: CLIENTE_ID,
  deleted_at: null,
  avarias: {
    servicos_realizados: [
      { id: "s1", nome: "Troca de tela", preco: 120, custo: 300, peca_id: "p1", peca_valor: 300, peca_repassada: true },
      { id: "s2", nome: "Limpeza", preco: 50, custo: 0 },
    ],
    produtos_utilizados: [{ id: "p9", nome: "Película", tipo: "produto", quantidade: 1, preco_unitario: 40, custo_unitario: 10, preco_total: 40 }],
  },
  ...extra,
});

export const clienteCpf = (extra: Linha = {}): Linha => ({
  id: CLIENTE_ID,
  user_id: ADMIN,
  nome: "Cliente Teste",
  cpf: "123.456.789-09",
  cnpj: null,
  cidade: "Araras",
  estado: "SP",
  ...extra,
});

export async function tabelasNfse(
  over: { config?: Linha; os?: Linha[]; clientes?: Linha[]; notas?: Linha[]; loja?: Linha[]; empresas?: Linha[] } = {},
) {
  return {
    fiscal_config: [configNfse(over.config)],
    fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() }],
    ordens_servico: over.os ?? [osBase()],
    clientes: over.clientes ?? [clienteCpf()],
    configuracoes_loja: over.loja ?? [{ id: "loja-1", user_id: ADMIN, empresa_id: null, cidade: "Araras", estado: "SP", created_at: "2026-01-01" }],
    notas_fiscais: over.notas ?? [],
    notas_fiscais_eventos: [] as Linha[],
    // Matriz e filial do admin; matriz de outro usuário (nunca vale para o admin).
    empresas: over.empresas ?? [
      { id: MATRIZ_ID, proprietario_id: ADMIN, tipo: "matriz", ativa: true },
      { id: FILIAL_ID, proprietario_id: ADMIN, tipo: "filial", ativa: true },
      { id: MATRIZ_OUTRO_USUARIO, proprietario_id: OUTRO_USUARIO, tipo: "matriz", ativa: true },
    ],
  } as Record<string, Linha[]>;
}

export function montarDepsNfse(tabelas: Record<string, Linha[]>, nfse: ProvedorNfse, extra: Partial<DependenciasNfse> = {}) {
  const arquivos = new Map<string, { bytes: Uint8Array; tipo: string }>();
  const { deps: base, logs } = montarDeps(tabelas, provedorFake().provedor, { db: bancoComIndice(tabelas) });
  const deps: DependenciasNfse = {
    ...base,
    nfse,
    armazenamento: { gravar: (c, b, t) => (arquivos.set(c, { bytes: b, tipo: t }), Promise.resolve()) },
    agora: () => "2026-12-16T15:00:00.000Z",
    // Parte D (D6): dono longe do limite; os testes de limite trocam.
    usoNotasMes: () => Promise.resolve({ usadas: 0, limite: 50 }),
    lojaSemLimite: () => Promise.resolve(false),
    ...extra,
  };
  return { deps, logs, arquivos };
}
