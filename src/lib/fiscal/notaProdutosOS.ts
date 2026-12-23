/**
 * Nota de PRODUTOS da OS (fase 5A: só mostra; nada é emitido).
 *
 * Reúne numa nota só (a) a peça separada do serviço ("Separar a peça": item
 * avulso com separado_da_linha) e (b) os produtos/peças de estoque lançados na
 * OS (avarias.produtos_utilizados). Cliente com CNPJ válido = NF-e (modelo 55);
 * CPF ou sem documento = NFC-e (modelo 65).
 *
 * "O que falta" são regras puras (sem banco nem React). A regra "sem nota de
 * entrada, não emite" só vale com fiscal_config.exigir_nota_entrada = true
 * (ainda não confirmada pelo contador); desligada vira só aviso.
 *
 * Sem imports "@/": testado com node --test (notaProdutosOS.test.ts).
 */
import { cnpjValido } from "./reformaTributaria.ts";

export type ModeloNotaProdutos = "nfce" | "nfe";

export interface ItemNotaProdutosOS {
  /** id do item na OS (cadastro ou "avulso-..."). */
  id: string;
  nome: string;
  tipo: "produto" | "peca";
  /** "peca_separada" = veio de "Separar a peça"; "avulso" = sem cadastro por outro caminho; "estoque" = do cadastro. */
  origem: "peca_separada" | "avulso" | "estoque";
  quantidade: number;
  /** Valor total da linha (centavos arredondados). */
  valor: number;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const centavos = (v: number): number => Math.round(v * 100) / 100;
const texto = (v: unknown): string => (v === null || v === undefined ? "" : String(v)).trim();

/** Itens da OS que iriam na nota de produtos, na ordem da OS. */
export function itensNotaProdutosOS(avarias: unknown): ItemNotaProdutosOS[] {
  const lista = (avarias && typeof avarias === "object" ? (avarias as { produtos_utilizados?: unknown }).produtos_utilizados : null);
  if (!Array.isArray(lista)) return [];
  const itens: ItemNotaProdutosOS[] = [];
  for (const bruto of lista) {
    if (!bruto || typeof bruto !== "object") continue;
    const p = bruto as Record<string, unknown>;
    const id = texto(p.id);
    if (!id) continue;
    const separada = typeof p.separado_da_linha === "string" && p.separado_da_linha !== "";
    const avulso = p.avulso === true || id.startsWith("avulso-");
    const quantidade = num(p.quantidade) > 0 ? num(p.quantidade) : 1;
    const total = p.preco_total !== undefined && p.preco_total !== null
      ? num(p.preco_total)
      : num(p.preco_unitario) * quantidade;
    itens.push({
      id,
      nome: texto(p.nome) || (separada ? "Peça" : "Item"),
      tipo: p.tipo === "produto" ? "produto" : "peca",
      origem: separada ? "peca_separada" : avulso ? "avulso" : "estoque",
      quantidade,
      valor: centavos(total),
    });
  }
  return itens;
}

/** A OS tem algo para a nota de produtos? Sem isso a caixa fiscal fica como antes (sem abas). */
export function osTemItensNotaProdutos(avarias: unknown): boolean {
  return itensNotaProdutosOS(avarias).length > 0;
}

/** "Fora desta nota" da aba de serviços: soma dos itens da nota de produtos. */
export function valorForaDaNfse(avarias: unknown): number {
  return centavos(itensNotaProdutosOS(avarias).reduce((t, i) => t + i.valor, 0));
}

export interface ClienteNotaProdutos {
  cpf?: string | null;
  cnpj?: string | null;
  endereco?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  estado?: string | null;
  cep?: string | null;
}

/** CNPJ válido (na coluna cnpj ou digitado na cpf) = NF-e; CPF ou nada = NFC-e. */
export function modeloNotaProdutos(cliente: ClienteNotaProdutos | null | undefined): ModeloNotaProdutos {
  if (!cliente) return "nfce";
  return cnpjValido(cliente.cnpj) || cnpjValido(cliente.cpf) ? "nfe" : "nfce";
}

/** Dados fiscais do cadastro (produtos/pecas) de um item de estoque. */
export interface CadastroFiscalItem {
  ncm: string | null;
  unidade: string | null;
  perfil_tributario_id: string | null;
  /** NULL = não informado (ou coluna ainda não criada). */
  tem_nota_entrada: boolean | null;
}

/** Chave do mapa de cadastros: tipo + id (produto e peça podem ter o mesmo uuid em tese). */
export const chaveCadastro = (tipo: "produto" | "peca", id: string): string => `${tipo}:${id}`;

export interface EntradaPendenciasProdutos {
  avarias: unknown;
  cliente: ClienteNotaProdutos | null | undefined;
  /** Cadastros encontrados, por chaveCadastro. Ausente = cadastro apagado/não encontrado. */
  cadastros: Record<string, CadastroFiscalItem>;
  /** ids de perfil tributário ATIVOS e com validado_em. */
  perfisValidados: ReadonlySet<string>;
  /** chaveCadastro dos itens que entraram por XML de compra importado (não cancelado). */
  comXmlEntrada: ReadonlySet<string>;
  config: {
    regime_tributario?: string | null;
    serie_nfce?: string | null;
    serie_nfe?: string | null;
    exigir_nota_entrada?: boolean | null;
  } | null | undefined;
  loja: { inscricao_estadual?: string | null } | null | undefined;
  /** Resultado da RPC fiscal_csc_configurado; null = não conferido (não lista nada). */
  cscConfigurado: boolean | null;
}

export type CodigoPendenciaProdutos =
  | "sem_itens"
  | "peca_separada_sem_dados"
  | "item_sem_cadastro"
  | "item_sem_ncm"
  | "item_sem_unidade"
  | "item_sem_perfil"
  | "item_sem_nota_entrada"
  | "loja_sem_regime"
  | "loja_sem_ie"
  | "loja_sem_serie"
  | "loja_sem_csc"
  | "cliente_cnpj_sem_endereco"
  | "os_com_desconto";

export interface PendenciaProdutos {
  codigo: CodigoPendenciaProdutos;
  /** Nomes dos itens atingidos (só nas pendências de item). */
  itens?: string[];
}

export interface SituacaoNotaProdutos {
  modelo: ModeloNotaProdutos;
  itens: ItemNotaProdutosOS[];
  valor: number;
  pendencias: PendenciaProdutos[];
  /** Itens sem nota de entrada com a regra DESLIGADA: só aviso. */
  avisoSemNotaEntrada: string[];
}

/** Ordem fixa das pendências na tela (item primeiro, depois loja, cliente e OS). */
const ORDEM: CodigoPendenciaProdutos[] = [
  "sem_itens",
  "peca_separada_sem_dados",
  "item_sem_cadastro",
  "item_sem_ncm",
  "item_sem_unidade",
  "item_sem_perfil",
  "item_sem_nota_entrada",
  "loja_sem_regime",
  "loja_sem_ie",
  "loja_sem_serie",
  "loja_sem_csc",
  "cliente_cnpj_sem_endereco",
  "os_com_desconto",
];

const CAMPOS_ENDERECO_NFE: (keyof ClienteNotaProdutos)[] = ["endereco", "numero", "bairro", "cidade", "estado", "cep"];

/** Valor, itens e "O que falta" da nota de produtos da OS. */
export function situacaoNotaProdutosOS(e: EntradaPendenciasProdutos): SituacaoNotaProdutos {
  const itens = itensNotaProdutosOS(e.avarias);
  const modelo = modeloNotaProdutos(e.cliente);
  const valor = centavos(itens.reduce((t, i) => t + i.valor, 0));
  const porCodigo = new Map<CodigoPendenciaProdutos, string[]>();
  const marcar = (codigo: CodigoPendenciaProdutos, item?: string) => {
    const lista = porCodigo.get(codigo) ?? [];
    if (item !== undefined && !lista.includes(item)) lista.push(item);
    porCodigo.set(codigo, lista);
  };
  const exigirNota = e.config?.exigir_nota_entrada === true;
  const semNota: string[] = [];

  if (itens.length === 0) marcar("sem_itens");

  for (const item of itens) {
    if (item.origem !== "estoque") {
      // Sem cadastro: não há de onde tirar NCM, unidade, perfil nem nota de entrada.
      marcar("peca_separada_sem_dados", item.nome);
      semNota.push(item.nome);
      continue;
    }
    const chave = chaveCadastro(item.tipo, item.id);
    const cad = e.cadastros[chave];
    if (!cad) {
      marcar("item_sem_cadastro", item.nome);
      semNota.push(item.nome);
      continue;
    }
    if (!texto(cad.ncm)) marcar("item_sem_ncm", item.nome);
    if (!texto(cad.unidade)) marcar("item_sem_unidade", item.nome);
    if (!cad.perfil_tributario_id || !e.perfisValidados.has(cad.perfil_tributario_id)) marcar("item_sem_perfil", item.nome);
    const temNota = cad.tem_nota_entrada === true || e.comXmlEntrada.has(chave);
    if (!temNota) semNota.push(item.nome);
  }

  if (exigirNota) for (const nome of semNota) marcar("item_sem_nota_entrada", nome);

  if (!texto(e.config?.regime_tributario)) marcar("loja_sem_regime");
  if (!texto(e.loja?.inscricao_estadual)) marcar("loja_sem_ie");
  if (!texto(modelo === "nfe" ? e.config?.serie_nfe : e.config?.serie_nfce)) marcar("loja_sem_serie");
  if (modelo === "nfce" && e.cscConfigurado === false) marcar("loja_sem_csc");
  if (modelo === "nfe" && CAMPOS_ENDERECO_NFE.some((c) => !texto(e.cliente?.[c]))) marcar("cliente_cnpj_sem_endereco");

  const desconto = (e.avarias as { dados_pagamento?: { desconto?: unknown } | null } | null)?.dados_pagamento?.desconto;
  if (num(desconto) > 0) marcar("os_com_desconto");

  const pendencias: PendenciaProdutos[] = ORDEM.filter((c) => porCodigo.has(c)).map((codigo) => {
    const nomes = porCodigo.get(codigo) ?? [];
    return nomes.length > 0 ? { codigo, itens: nomes } : { codigo };
  });

  return { modelo, itens, valor, pendencias, avisoSemNotaEntrada: exigirNota ? [] : semNota };
}
