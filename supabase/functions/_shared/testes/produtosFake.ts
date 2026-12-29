// Fake da 5C: um "sandbox da Spedy" em memória atrás do adaptador REAL
// (criarSpedyProdutos), mais a loja, a OS, os itens e os perfis. Tudo FALSO.
import { cifrar, importarChaveMestra } from "../fiscal/cifra.ts";
import type { Linha } from "../fiscal/acesso.ts";
import type { DependenciasProdutos } from "../fiscal/produtosAcesso.ts";
import { criarSpedyProdutos } from "../fiscal/spedyProdutos.ts";
import { hashTermos, VERSAO_TERMOS_FISCAIS } from "../fiscal/termosFiscais.ts";
import { bancoFake } from "./bancoFake.ts";
import { CHAVE_EMPRESA_FALSA, CHAVE_MESTRA_TESTE, CHAVE_TITULAR_FALSA, DONO_LIBERADO, montarDeps, provedorFake, segredoCifrado } from "./fiscalFake.ts";
import { bancoComIndice, configNfse } from "./nfseFake.ts";

export const CFG = "cfg-loja-5c";
export const EMPRESA = "emp-teste-5c";
export const OS = "aaaaaaaa-0000-4000-8000-0000000005c1";
export const CLIENTE = "cccccccc-0000-4000-8000-0000000005c1";
export const PRODUTO = "dddddddd-0000-4000-8000-0000000005c1";
export const PECA = "dddddddd-0000-4000-8000-0000000005c2";
export const VENDA = "bbbbbbbb-0000-4000-8000-0000000009a1";
export const PERFIL = "ffffffff-0000-4000-8000-0000000005c1";
export const CSC_FALSO = "CSC-FALSO-5C-0123456789-abcdef";
export const CPF_CLIENTE = "529.982.247-25";
export const CNPJ_CLIENTE = "11.222.333/0001-81";

export interface Pedido { metodo: string; caminho: string; chave: string | null; corpo: Record<string, unknown> | null }

/** Spedy em memória: sandbox ou, com `producao`, a API de produção (só o NOME do host; nada sai daqui). `falhar` devolve uma resposta (ou lança) no lugar da normal. */
export function spedyFalsa(op: {
  settings?: Record<string, unknown>;
  falhar?: (p: Pedido) => Response | null | Promise<Response | null>;
  statusAoEmitir?: string;
  ambienteDaNota?: string;
  producao?: { chaveTitular: string; chaveEmpresa: string };
  /** O que o DELETE faz com a nota. Padrão: aceita e a nota segue autorizada (cancelamento assíncrono). */
  aoCancelar?: Record<string, unknown>;
} = {}) {
  const host = op.producao ? "api.spedy.com.br" : "sandbox-api.spedy.com.br";
  const chaveTitular = op.producao?.chaveTitular ?? CHAVE_TITULAR_FALSA;
  const chaveEmpresa = op.producao?.chaveEmpresa ?? CHAVE_EMPRESA_FALSA;
  const ambiente = op.producao ? "production" : "development";
  const pedidos: Pedido[] = [];
  const settings: Record<string, Record<string, unknown>> = {
    serviceInvoice: { environmentType: "development", issueType: "annfs", series: "1", nextNumber: 9 },
    consumerInvoice: { environmentType: "development", series: "1", nextNumber: 1, allowOfflineContingency: false },
    productInvoice: { environmentType: "development", series: "1", nextNumber: 1, danfePrintLayout: "portrait" },
    ...(op.settings as Record<string, Record<string, unknown>> | undefined),
  };
  const notas: Record<string, unknown>[] = [];
  const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
  const f = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const p: Pedido = {
      metodo: init.method ?? "GET",
      caminho: u.pathname.replace(/^\/v1/, "") + u.search,
      chave: (init.headers as Record<string, string> | undefined)?.["X-Api-Key"] ?? null,
      corpo: init.body ? JSON.parse(String(init.body)) : null,
    };
    if (u.host !== host) throw new Error(`host errado: ${u.host}`);
    pedidos.push(p);
    const falha = await op.falhar?.(p);
    if (falha) return falha;
    const [, recurso, id, resto] = u.pathname.replace(/^\/v1/, "").split("/");
    if (recurso === "companies" && resto === "settings") {
      if (p.chave !== chaveTitular) return j({}, 403);
      if (p.metodo === "PUT") Object.assign(settings, p.corpo);
      return j(settings);
    }
    if (p.chave !== chaveEmpresa) return j({}, 401);
    if (p.metodo === "POST") {
      let n = notas.find((x) => x.integrationId === p.corpo?.integrationId && x.recurso === recurso);
      if (!n) notas.push(n = { id: `${recurso}-${notas.length + 1}`, recurso, integrationId: p.corpo?.integrationId, number: null, series: 1 });
      Object.assign(n, { status: op.statusAoEmitir ?? "enqueued", environmentType: op.ambienteDaNota ?? ambiente });
      return j(n);
    }
    if (!id) return j({ items: notas.filter((n) => n.recurso === recurso && n.integrationId === u.searchParams.get("integrationId")) });
    const n = notas.find((x) => x.id === id && x.recurso === recurso);
    if (!n) return j({}, 404);
    if (p.metodo === "DELETE") return j(Object.assign(n, op.aoCancelar ?? {}));
    if (resto === "xml") return new Response("<?xml version=\"1.0\"?><nfeProc/>");
    if (resto === "pdf") return new Response("%PDF-1.4 teste");
    return j(n);
  };
  const emissoes = () => pedidos.filter((p) => p.metodo === "POST");
  const cancelamentos = () => pedidos.filter((p) => p.metodo === "DELETE");
  const autorizar = (extra: Record<string, unknown> = {}) =>
    notas.forEach((n) => Object.assign(n, { status: "authorized", number: 41, accessKey: "3".repeat(44), authorization: { protocol: "prot-5c" }, ...extra }));
  return { fetch: f as unknown as typeof fetch, pedidos, settings, notas, emissoes, cancelamentos, autorizar };
}

export const itemEstoque = (extra: Linha = {}): Linha => ({ id: PRODUTO, nome: "Película 3D", tipo: "produto", quantidade: 2, preco_unitario: 20, preco_total: 40, ...extra });
export const itemPeca = (extra: Linha = {}): Linha => ({ id: PECA, nome: "Conector", tipo: "peca", quantidade: 1, preco_unitario: 30.1, preco_total: 30.1, ...extra });
export const clienteCnpj = (extra: Linha = {}): Linha => ({
  cpf: null, cnpj: CNPJ_CLIENTE, endereco: "Rua Falsa", numero: "10", complemento: "Sala 2", bairro: "Centro", cidade: "Araras", estado: "SP", cep: "13600-000", ...extra,
});

/** Linhas de `vendas` como o PDV grava: uma por item, total BRUTO, desconto em partes iguais. */
export const linhaVenda = (extra: Linha = {}): Linha => ({
  id: crypto.randomUUID(), user_id: DONO_LIBERADO, empresa_id: null, grupo_venda: VENDA, cliente_id: CLIENTE, data: "2027-01-04T14:00:00Z",
  tipo: "produto", produto_id: PRODUTO, peca_id: null, dispositivo_id: null, quantidade: 2, total: 40, valor_desconto_manual: 0, valor_desconto_cupom: 0,
  valor_troca: null, forma_pagamento: "pix", segunda_forma_pagamento: null, valor_segunda_forma: null, total_parcelas: null,
  observacoes: "Película 3D", cancelada: false, deleted_at: null, ...extra,
});
export const linhaPeca = (extra: Linha = {}): Linha =>
  linhaVenda({ produto_id: null, peca_id: PECA, quantidade: 1, total: 30.1, observacoes: "Conector", data: "2027-01-04T14:00:01Z", ...extra });

export async function loja5c(op: {
  vendas?: Linha[];
  config?: Linha;
  segredo?: Linha;
  os?: Linha;
  itens?: Linha[];
  cliente?: Linha | null;
  perfil?: Linha;
  produto?: Linha;
  notas?: Linha[];
  spedy?: ReturnType<typeof spedyFalsa>;
  deps?: Partial<DependenciasProdutos>;
  /** Tabelas cuja leitura devolve erro. */
  foraDoAr?: string[];
} = {}) {
  const mestra = await importarChaveMestra(CHAVE_MESTRA_TESTE);
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [configNfse({ id: CFG, user_id: DONO_LIBERADO, spedy_company_id: EMPRESA, serie_nfce: "1", serie_nfe: "1", exigir_nota_entrada: false, ...op.config })],
    fiscal_segredos: [{
      id: "seg-5c", config_id: CFG, api_key_cifrada: await segredoCifrado(CHAVE_EMPRESA_FALSA, CFG),
      csc_id: "1", csc_token_cifrado: await cifrar(CSC_FALSO, mestra, CFG), csc_enviado_em: null, ...op.segredo,
    }],
    fiscal_aceites: [{ id: "ac-5c", user_id: DONO_LIBERADO, versao: VERSAO_TERMOS_FISCAIS, hash_sha256: await hashTermos() }],
    ordens_servico: [{
      id: OS, user_id: DONO_LIBERADO, empresa_id: null, numero_os: "77", cliente_id: op.cliente === null ? null : CLIENTE, deleted_at: null, forma_pagamento: "pix",
      // Serviço e peça na mesma OS: só a peça/produto entra nesta nota.
      avarias: { servicos_realizados: [{ id: "s1", nome: "Troca de tela", preco: 120 }], produtos_utilizados: op.itens ?? [itemEstoque(), itemPeca()], dados_pagamento: { forma: "pix" } },
      ...op.os,
    }],
    vendas: op.vendas ?? [linhaVenda(), linhaPeca()],
    clientes: op.cliente === null ? [] : [{ id: CLIENTE, user_id: DONO_LIBERADO, nome: "Cliente Falso Silva", cpf: CPF_CLIENTE, cnpj: null, estado: "SP", ...op.cliente }],
    configuracoes_loja: [{ id: "loja-5c", user_id: DONO_LIBERADO, empresa_id: null, estado: "SP", inscricao_estadual: "110042490114", created_at: "2026-01-01" }],
    produtos: [{ id: PRODUTO, user_id: DONO_LIBERADO, ncm: "39199090", cest: null, unidade: "UN", perfil_tributario_id: PERFIL, tem_nota_entrada: true, ...op.produto }],
    pecas: [{ id: PECA, user_id: DONO_LIBERADO, ncm: "8517.79.00", cest: "21.053.00", unidade: "un", perfil_tributario_id: PERFIL, tem_nota_entrada: true }],
    fiscal_perfis_tributarios: [{
      id: PERFIL, ativo: true, validado_em: "2027-01-02", regime_tributario: "simples_nacional", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", uf: "SP", tipo_item: "produto", ...op.perfil,
    }],
    compras_xml_itens: [],
    compras_xml_importadas: [],
    notas_fiscais: op.notas ?? [],
    notas_fiscais_eventos: [],
    empresas: [],
  };
  const spedy = op.spedy ?? spedyFalsa();
  const { deps: base, logs } = montarDeps(tabelas, provedorFake().provedor);
  const banco = bancoComIndice(tabelas);
  const quebrado = bancoFake(tabelas, () => "leitura falhou");
  const arquivos = new Map<string, Uint8Array>();
  const deps: DependenciasProdutos = {
    ...base,
    db: { from: (t) => (op.foraDoAr?.includes(t) ? quebrado : banco).from(t) },
    produtos: criarSpedyProdutos({ fetch: spedy.fetch }),
    armazenamento: { gravar: (c, b) => (arquivos.set(c, b), Promise.resolve()) },
    usoNotasMes: () => Promise.resolve({ usadas: 0, limite: 50 }),
    lojaSemLimite: () => Promise.resolve(false),
    agora: () => "2027-01-04T15:00:00.000Z",
    hoje: () => "2027-01-04",
    ...op.deps,
  };
  const eventos = () => tabelas.notas_fiscais_eventos.map((e) => (e.payload as Linha).motivo ?? e.tipo);
  return { tabelas, deps, logs, spedy, arquivos, eventos };
}
