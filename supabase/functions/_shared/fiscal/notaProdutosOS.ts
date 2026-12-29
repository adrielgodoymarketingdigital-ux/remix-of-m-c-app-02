/**
 * Nota de PRODUTOS da OS (5A/5B: o que entra e "O que falta"; 5C: emissão de teste).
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
 * 5B: o item avulso pode ter peca_origem_id (peça do cadastro de onde a peça
 * separada veio) e/ou "fiscal" (dados informados na própria linha). A lista
 * herda primeiro do cadastro de origem e completa com a linha, campo a campo.
 *
 * 5C: com `emissao` preenchido, confere também o que só a emissão usa: conteúdo
 * do perfil tributário (CFOP, CSOSN, origem, PIS/COFINS), estado, forma de
 * pagamento e valor. Nada tem valor padrão: o que falta vira pendência e bloqueia.
 *
 * ESTE ARQUIVO EXISTE EM DOIS LUGARES, IGUAIS: src/lib/fiscal/notaProdutosOS.ts
 * (tela) e supabase/functions/_shared/fiscal/notaProdutosOS.ts (servidor, que é
 * quem decide). Mudou um, copie para o outro; o teste notaProdutosCopia.test.ts
 * falha se ficarem diferentes.
 *
 * Sem imports "@/": testado com node --test (notaProdutosOS.test.ts).
 */
import { cnpjValido } from "./reformaTributaria.ts";

export type ModeloNotaProdutos = "nfce" | "nfe";

/** Dados fiscais gravados no próprio item avulso (os_item_avulso_dados_fiscais, modo "linha"). */
export interface FiscalLinhaAvulso {
  ncm: string | null;
  unidade: string | null;
  perfil_tributario_id: string | null;
  /** null = não informado. */
  tem_nota_entrada: boolean | null;
}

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
  /** Só item avulso: peça do cadastro de origem (5B). null = sem vínculo. */
  pecaOrigemId: string | null;
  /** Só item avulso: dados fiscais informados na linha (5B). null = nada informado. */
  fiscalLinha: FiscalLinhaAvulso | null;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const centavos = (v: number): number => Math.round(v * 100) / 100;
const texto = (v: unknown): string => (v === null || v === undefined ? "" : String(v)).trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function lerFiscalLinha(v: unknown): FiscalLinhaAvulso | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const f = v as Record<string, unknown>;
  const r: FiscalLinhaAvulso = {
    ncm: texto(f.ncm) || null,
    unidade: texto(f.unidade) || null,
    perfil_tributario_id: texto(f.perfil_tributario_id) || null,
    tem_nota_entrada: typeof f.tem_nota_entrada === "boolean" ? f.tem_nota_entrada : null,
  };
  return r.ncm || r.unidade || r.perfil_tributario_id || r.tem_nota_entrada !== null ? r : null;
}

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
      pecaOrigemId: (separada || avulso) && UUID.test(texto(p.peca_origem_id)) ? texto(p.peca_origem_id) : null,
      fiscalLinha: separada || avulso ? lerFiscalLinha(p.fiscal) : null,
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

/** Perfil tributário ativo e validado, com o que vai para a nota (5C). */
export interface PerfilTributarioNota {
  regime_tributario: string | null;
  cfop: string | null;
  csosn_cst: string | null;
  /** Origem da mercadoria, 0 a 8. */
  origem: string | null;
  /** CST de 2 dígitos do PIS/COFINS. */
  pis_cofins: string | null;
  /** null = vale para qualquer estado. */
  uf: string | null;
  tipo_item: string | null;
}

/** Forma de pagamento gravada nas colunas da OS. */
export interface PagamentoOrdem {
  forma_pagamento?: string | null;
  segunda_forma_pagamento?: string | null;
  valor_segunda_forma?: number | string | null;
}

/** Formas que a nota aceita hoje (nomes do emissor). */
export type MetodoPagamentoNota = "money" | "pix" | "debitCard" | "creditCard";

const METODO: Record<string, MetodoPagamentoNota> = {
  dinheiro: "money",
  pix: "pix",
  debito: "debitCard",
  credito: "creditCard",
  credito_parcelado: "creditCard",
};

/**
 * Forma de pagamento única da OS, ou null. Mesma leitura do caixa: 1ª forma =
 * dados_pagamento.forma ou a coluna; entrada sem forma própria usa a 1ª. A OS paga
 * serviço e peça juntos: com duas formas diferentes não dá para saber quanto de
 * cada uma é da peça, e "a prazo" ainda não foi pago. Nos dois casos: null (bloqueia).
 */
export function metodoPagamentoNota(avarias: unknown, ordem: PagamentoOrdem | null | undefined): MetodoPagamentoNota | null {
  const dp = ((avarias && typeof avarias === "object" ? (avarias as { dados_pagamento?: unknown }).dados_pagamento : null) ?? {}) as Record<string, unknown>;
  const primeira = texto(dp.forma) || texto(ordem?.forma_pagamento);
  const formas = [primeira];
  if (num(dp.entrada) > 0) formas.push(texto(dp.forma_pagamento_entrada) || primeira);
  if (texto(ordem?.segunda_forma_pagamento)) formas.push(texto(ordem?.segunda_forma_pagamento));
  const metodos = new Set(formas.map((f) => (Object.prototype.hasOwnProperty.call(METODO, f) ? METODO[f] : null)));
  return metodos.size === 1 ? [...metodos][0] : null;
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
  /** CEST do cadastro (5C). Opcional: vai na nota quando existe. */
  cest?: string | null;
}

/** Chave do mapa de cadastros: tipo + id (produto e peça podem ter o mesmo uuid em tese). */
export const chaveCadastro = (tipo: "produto" | "peca", id: string): string => `${tipo}:${id}`;

/** Cadastros que a lista precisa ler: itens de estoque + peças de origem dos avulsos. */
export function idsCadastroNotaProdutos(avarias: unknown): { produtos: string[]; pecas: string[] } {
  const produtos = new Set<string>();
  const pecas = new Set<string>();
  for (const i of itensNotaProdutosOS(avarias)) {
    if (i.origem === "estoque") (i.tipo === "produto" ? produtos : pecas).add(i.id);
    else if (i.pecaOrigemId) pecas.add(i.pecaOrigemId);
  }
  return { produtos: [...produtos].sort(), pecas: [...pecas].sort() };
}

/** Perfis citados nos dados da linha dos avulsos (para conferir validado_em). */
export function perfisLinhaNotaProdutos(avarias: unknown): string[] {
  const ids = new Set<string>();
  for (const i of itensNotaProdutosOS(avarias)) if (i.fiscalLinha?.perfil_tributario_id) ids.add(i.fiscalLinha.perfil_tributario_id);
  return [...ids].sort();
}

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
  /** 5C: dados que só a emissão usa. Ausente = só a lista das fases 5A/5B. */
  emissao?: {
    /** Conteúdo dos perfis validados, por id. */
    perfis: Record<string, PerfilTributarioNota>;
    /** UF do cadastro da loja (2 letras). */
    ufLoja: string | null;
    pagamento: PagamentoOrdem | null;
  };
}

export type CodigoPendenciaProdutos =
  | "sem_itens"
  | "peca_separada_sem_dados"
  | "item_sem_cadastro"
  | "item_sem_ncm"
  | "item_sem_unidade"
  | "item_sem_perfil"
  | "item_sem_nota_entrada"
  | "ncm_invalido"
  | "unidade_invalida"
  | "perfil_incompleto"
  | "perfil_incompativel"
  | "cfop_destino"
  | "item_sem_valor"
  | "loja_sem_regime"
  | "loja_regime_nao_suportado"
  | "loja_sem_uf"
  | "loja_sem_ie"
  | "loja_sem_serie"
  | "loja_sem_csc"
  | "cliente_cnpj_sem_endereco"
  | "os_com_desconto"
  | "pagamento_indefinido";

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
  /** ids dos itens avulsos que ainda pedem dados fiscais (botão "Informar dados fiscais"). */
  avulsosPendentes: string[];
  /** Dados fiscais de cada item, na MESMA ordem de `itens` ("" = falta). */
  fiscais: DadosFiscaisItemNota[];
}

/** O que vale para o item depois de juntar cadastro e linha da OS. */
export interface DadosFiscaisItemNota {
  /** Só dígitos. */
  ncm: string;
  unidade: string;
  /** Só dígitos; "" = sem CEST. */
  cest: string;
  /** Perfil ativo e validado; null = nenhum. */
  perfilId: string | null;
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
  "ncm_invalido",
  "unidade_invalida",
  "perfil_incompleto",
  "perfil_incompativel",
  "cfop_destino",
  "item_sem_valor",
  "loja_sem_regime",
  "loja_regime_nao_suportado",
  "loja_sem_uf",
  "loja_sem_ie",
  "loja_sem_serie",
  "loja_sem_csc",
  "cliente_cnpj_sem_endereco",
  "os_com_desconto",
  "pagamento_indefinido",
];

const CAMPOS_ENDERECO_NFE: (keyof ClienteNotaProdutos)[] = ["endereco", "numero", "bairro", "cidade", "estado", "cep"];

const digitos = (v: unknown): string => texto(v).replace(/\D/g, "");
/** UF em 2 letras maiúsculas, ou "" se não for. */
export const ufNota = (v: unknown): string => (/^[a-z]{2}$/i.test(texto(v)) ? texto(v).toUpperCase() : "");

/** Regimes em que a nota sai com CSOSN. Os outros usam CST e impostos que o MecApp ainda não calcula. */
const REGIMES_CSOSN = ["mei", "simples_nacional"];
/** CSOSN que a nota leva só com origem e código (sem base, alíquota, crédito ou ST a recolher). */
export const CSOSN_SUPORTADOS = ["102", "103", "300", "400", "500"];
/** CST de PIS/COFINS sem base nem alíquota (a nota leva só o código). */
export const PIS_COFINS_SUPORTADOS = ["04", "06", "07", "08", "09", "49", "99"];

/** O que está errado no perfil do item para ESTA nota (null = nada). Pura. */
function problemaPerfil(
  p: PerfilTributarioNota,
  c: { regime: string; ufLoja: string; dentroDoEstado: boolean },
): "perfil_incompleto" | "perfil_incompativel" | "cfop_destino" | null {
  const cfop = texto(p.cfop);
  if (
    !/^[56]\d{3}$/.test(cfop) || !CSOSN_SUPORTADOS.includes(texto(p.csosn_cst)) || !/^[0-8]$/.test(texto(p.origem)) ||
    !PIS_COFINS_SUPORTADOS.includes(texto(p.pis_cofins))
  ) return "perfil_incompleto";
  if (texto(p.tipo_item) !== "produto") return "perfil_incompativel";
  if (texto(p.regime_tributario) && texto(p.regime_tributario) !== c.regime) return "perfil_incompativel";
  if (texto(p.uf) && ufNota(p.uf) !== c.ufLoja) return "perfil_incompativel";
  if (cfop.startsWith(c.dentroDoEstado ? "5" : "6")) return null;
  return "cfop_destino";
}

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
  const avulsosPendentes: string[] = [];
  const fiscais: DadosFiscaisItemNota[] = [];
  const perfilValido = (id: string | null | undefined): id is string => !!id && e.perfisValidados.has(id);

  if (itens.length === 0) marcar("sem_itens");

  for (const item of itens) {
    if (item.origem !== "estoque") {
      // 5B: herda do cadastro da peça de origem e completa com a linha, campo a campo.
      const chaveOrigem = item.pecaOrigemId ? chaveCadastro("peca", item.pecaOrigemId) : null;
      const cad = chaveOrigem ? e.cadastros[chaveOrigem] : undefined;
      const linha = item.fiscalLinha;
      if (!cad && !linha) {
        // Sem origem (ou origem apagada) e nada na linha: não há de onde tirar os dados.
        marcar("peca_separada_sem_dados", item.nome);
        semNota.push(item.nome);
        avulsosPendentes.push(item.id);
        fiscais.push({ ncm: "", unidade: "", cest: "", perfilId: null });
        continue;
      }
      const ncm = texto(cad?.ncm) || texto(linha?.ncm);
      const unidade = texto(cad?.unidade) || texto(linha?.unidade);
      const perfil = [cad?.perfil_tributario_id, linha?.perfil_tributario_id].find(perfilValido);
      let pendente = false;
      if (!ncm) { marcar("item_sem_ncm", item.nome); pendente = true; }
      if (!unidade) { marcar("item_sem_unidade", item.nome); pendente = true; }
      if (!perfil) { marcar("item_sem_perfil", item.nome); pendente = true; }
      const temNota = cad?.tem_nota_entrada === true || (chaveOrigem !== null && e.comXmlEntrada.has(chaveOrigem))
        || linha?.tem_nota_entrada === true;
      if (!temNota) {
        semNota.push(item.nome);
        if (exigirNota) pendente = true;
      }
      if (pendente) avulsosPendentes.push(item.id);
      fiscais.push({ ncm: digitos(ncm), unidade, cest: digitos(cad?.cest), perfilId: perfil ?? null });
      continue;
    }
    const chave = chaveCadastro(item.tipo, item.id);
    const cad = e.cadastros[chave];
    if (!cad) {
      marcar("item_sem_cadastro", item.nome);
      semNota.push(item.nome);
      fiscais.push({ ncm: "", unidade: "", cest: "", perfilId: null });
      continue;
    }
    if (!texto(cad.ncm)) marcar("item_sem_ncm", item.nome);
    if (!texto(cad.unidade)) marcar("item_sem_unidade", item.nome);
    if (!cad.perfil_tributario_id || !e.perfisValidados.has(cad.perfil_tributario_id)) marcar("item_sem_perfil", item.nome);
    const temNota = cad.tem_nota_entrada === true || e.comXmlEntrada.has(chave);
    if (!temNota) semNota.push(item.nome);
    fiscais.push({
      ncm: digitos(cad.ncm),
      unidade: texto(cad.unidade),
      cest: digitos(cad.cest),
      perfilId: perfilValido(cad.perfil_tributario_id) ? cad.perfil_tributario_id : null,
    });
  }

  if (exigirNota) for (const nome of semNota) marcar("item_sem_nota_entrada", nome);

  if (!texto(e.config?.regime_tributario)) marcar("loja_sem_regime");
  if (!texto(e.loja?.inscricao_estadual)) marcar("loja_sem_ie");
  if (!texto(modelo === "nfe" ? e.config?.serie_nfe : e.config?.serie_nfce)) marcar("loja_sem_serie");
  if (modelo === "nfce" && e.cscConfigurado === false) marcar("loja_sem_csc");
  if (modelo === "nfe" && CAMPOS_ENDERECO_NFE.some((c) => !texto(e.cliente?.[c]))) marcar("cliente_cnpj_sem_endereco");

  const desconto = (e.avarias as { dados_pagamento?: { desconto?: unknown } | null } | null)?.dados_pagamento?.desconto;
  if (num(desconto) > 0) marcar("os_com_desconto");

  if (e.emissao) {
    const regime = texto(e.config?.regime_tributario);
    const ufLoja = ufNota(e.emissao.ufLoja);
    const ufCliente = ufNota(e.cliente?.estado);
    if (regime && !REGIMES_CSOSN.includes(regime)) marcar("loja_regime_nao_suportado");
    if (!ufLoja) marcar("loja_sem_uf");
    if (modelo === "nfe" && (!ufCliente || digitos(e.cliente?.cep).length !== 8)) marcar("cliente_cnpj_sem_endereco");
    itens.forEach((item, i) => {
      const f = fiscais[i];
      // Campo vazio já virou pendência acima; aqui só o que está preenchido errado.
      if (f.ncm && f.ncm.length !== 8) marcar("ncm_invalido", item.nome);
      if (f.unidade && !/^[A-Za-z0-9]{1,6}$/.test(f.unidade)) marcar("unidade_invalida", item.nome);
      if (item.valor <= 0) marcar("item_sem_valor", item.nome);
      if (!f.perfilId) return;
      const perfil = e.emissao!.perfis[f.perfilId];
      if (!perfil) {
        marcar("perfil_incompleto", item.nome);
        return;
      }
      // NFC-e é sempre venda dentro do estado. Sem as UFs não dá para conferir (e já há pendência).
      const dentroDoEstado = modelo === "nfce" || ufCliente === ufLoja;
      const problema = problemaPerfil(perfil, { regime, ufLoja, dentroDoEstado });
      if (!problema) return;
      if (problema !== "perfil_incompleto" && (!regime || !ufLoja || (modelo === "nfe" && !ufCliente))) return;
      marcar(problema, item.nome);
    });
    if (itens.length > 0 && !metodoPagamentoNota(e.avarias, e.emissao.pagamento)) marcar("pagamento_indefinido");
  }

  const pendencias: PendenciaProdutos[] = ORDEM.filter((c) => porCodigo.has(c)).map((codigo) => {
    const nomes = porCodigo.get(codigo) ?? [];
    return nomes.length > 0 ? { codigo, itens: nomes } : { codigo };
  });

  return { modelo, itens, valor, pendencias, avisoSemNotaEntrada: exigirNota ? [] : semNota, avulsosPendentes, fiscais };
}
