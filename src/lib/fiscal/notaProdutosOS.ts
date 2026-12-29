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
 * Fase 6: o perfil pode ser DA LOJA (user_id = dono), preenchido por ela com o
 * contador. Vale quando está ativo, confirmado e completo; perfil de outra loja
 * nunca vale. CSOSN 101 leva a alíquota e o valor do crédito de ICMS por item.
 * CSOSN 201 e 202 exigem os valores do ICMS-ST informados na linha da OS
 * ("icms_st", RPC os_item_icms_st): o MecApp não calcula nem supõe nenhum deles.
 *
 * Fiscal 9: situacaoNotaItens é a parte comum (itens já lidos, venham da OS ou da
 * venda do PDV). situacaoNotaProdutosOS só lê a OS e chama ela; a venda do PDV fica
 * em notaProdutosVenda.ts.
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

/** ICMS-ST de um item, informado pelo lojista com o contador (fase 6). */
export interface IcmsStItem {
  /** Como a base foi formada, 0 a 6 (modBCST). A nota exige. */
  modalidade: number;
  /** Base de cálculo da ST, em reais. */
  base: number;
  /** Em %. */
  aliquota: number;
  /** Em reais. */
  valor: number;
}

export interface ItemNotaProdutosOS {
  /** id do item na OS (cadastro ou "avulso-..."). */
  id: string;
  nome: string;
  tipo: "produto" | "peca";
  /** "peca_separada" = veio de "Separar a peça"; "avulso" = sem cadastro por outro caminho; "estoque" = do cadastro. */
  origem: "peca_separada" | "avulso" | "estoque";
  quantidade: number;
  /** Valor total da linha (centavos arredondados). Já sem o desconto. */
  valor: number;
  /** Desconto da linha, em reais (só venda do PDV). Bruto = valor + desconto. */
  desconto?: number;
  /** Só item avulso: peça do cadastro de origem (5B). null = sem vínculo. */
  pecaOrigemId: string | null;
  /** Só item avulso: dados fiscais informados na linha (5B). null = nada informado. */
  fiscalLinha: FiscalLinhaAvulso | null;
  /** ICMS-ST informado na linha (qualquer origem). null = não informado ou incompleto. */
  icmsSt: IcmsStItem | null;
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

/** Quanto o valor da ST pode passar de base × alíquota (arredondamento), em centavos. */
const TOLERANCIA_ST_CENTAVOS = 5;

export const duasCasas = (n: number): boolean => Number(n.toFixed(2)) === n;

/** ICMS-ST gravado na linha. Faltou um campo ou veio fora do formato: null (nunca completa). */
export function lerIcmsSt(v: unknown): IcmsStItem | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const f = v as Record<string, unknown>;
  const n = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : NaN);
  const r: IcmsStItem = { modalidade: n(f.modalidade), base: n(f.base), aliquota: n(f.aliquota), valor: n(f.valor) };
  const ok = Number.isInteger(r.modalidade) && r.modalidade >= 0 && r.modalidade <= 6 &&
    r.base > 0 && duasCasas(r.base) && r.aliquota > 0 && r.aliquota <= 100 && r.valor > 0 && duasCasas(r.valor);
  return ok ? r : null;
}

/**
 * O valor da ST é base × alíquota MENOS o ICMS próprio: menor é o normal, então
 * base × alíquota é só o teto (com 5 centavos de folga). Nunca exige igualdade.
 */
export const icmsStDentroDoLimite = (st: IcmsStItem): boolean =>
  // 1e-7: só o erro do ponto flutuante.
  Math.round(st.valor * 100) <= st.base * st.aliquota + TOLERANCIA_ST_CENTAVOS + 1e-7;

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
      icmsSt: lerIcmsSt(p.icms_st),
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
  inscricao_estadual?: string | null;
}

/** Perfil tributário utilizável, com o que vai para a nota (5C). */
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
  /** Alíquota (%) do crédito de ICMS do Simples (fase 6). Só CSOSN 101 e 201. */
  aliquota_credito_sn?: number | string | null;
}

/** Linha de fiscal_perfis_tributarios com o que decide se ela pode ser usada (fase 6). */
export interface PerfilTributarioLinha extends PerfilTributarioNota {
  id: string;
  ativo: boolean | null;
  /** null = modelo global; preenchido = perfil da loja (dono). */
  user_id?: string | null;
  /** Modelo global: data da validação. Perfil de loja nunca tem. */
  validado_em?: string | null;
  /** Perfil de loja: quando o dono confirmou com o contador. */
  confirmado_em?: string | null;
}

/** O que falta (ou não serve) no perfil do item. */
export type FaltaPerfil =
  | "cfop"
  | "csosn"
  | "origem"
  | "pis_cofins"
  | "aliquota_credito"
  | "confirmacao"
  | "csosn_nao_aceito"
  | "pis_cofins_nao_aceito";

/** Forma de pagamento gravada nas colunas da OS. */
export interface PagamentoOrdem {
  forma_pagamento?: string | null;
  segunda_forma_pagamento?: string | null;
  valor_segunda_forma?: number | string | null;
}

/** Formas que a nota aceita hoje (nomes do emissor). */
export type MetodoPagamentoNota = "money" | "pix" | "debitCard" | "creditCard";

/** Uma forma de pagamento com a parte dela, em reais. */
export interface PagamentoNota {
  metodo: MetodoPagamentoNota;
  valor: number;
}

const METODO: Record<string, MetodoPagamentoNota> = {
  dinheiro: "money",
  pix: "pix",
  debito: "debitCard",
  credito: "creditCard",
  credito_parcelado: "creditCard",
};

export const metodoDaForma = (forma: string): MetodoPagamentoNota | null =>
  Object.prototype.hasOwnProperty.call(METODO, forma) ? METODO[forma] : null;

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
  const metodos = new Set(formas.map(metodoDaForma));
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
export const idsCadastroNotaProdutos = (avarias: unknown) => idsCadastroItens(itensNotaProdutosOS(avarias));

export function idsCadastroItens(itens: readonly ItemNotaProdutosOS[]): { produtos: string[]; pecas: string[] } {
  const produtos = new Set<string>();
  const pecas = new Set<string>();
  for (const i of itens) {
    if (i.origem === "estoque") (i.tipo === "produto" ? produtos : pecas).add(i.id);
    else if (i.pecaOrigemId) pecas.add(i.pecaOrigemId);
  }
  return { produtos: [...produtos].sort(), pecas: [...pecas].sort() };
}

/** Perfis citados nos dados da linha dos avulsos (para conferir validado_em). */
export const perfisLinhaNotaProdutos = (avarias: unknown): string[] => perfisLinhaItens(itensNotaProdutosOS(avarias));

export function perfisLinhaItens(itens: readonly ItemNotaProdutosOS[]): string[] {
  const ids = new Set<string>();
  for (const i of itens) if (i.fiscalLinha?.perfil_tributario_id) ids.add(i.fiscalLinha.perfil_tributario_id);
  return [...ids].sort();
}

export interface EntradaPendenciasProdutos {
  avarias: unknown;
  cliente: ClienteNotaProdutos | null | undefined;
  /** Cadastros encontrados, por chaveCadastro. Ausente = cadastro apagado/não encontrado. */
  cadastros: Record<string, CadastroFiscalItem>;
  /** ids de perfil tributário que valem para esta loja (separarPerfis). */
  perfisValidados: ReadonlySet<string>;
  /** Fase 6: perfis ativos DA LOJA que ainda não valem, com o que falta em cada um. */
  perfisPendentes?: Readonly<Record<string, FaltaPerfil[]>>;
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

/** Entrada da parte comum: os itens já lidos da OS ou da venda do PDV (Fiscal 9). */
export interface EntradaSituacaoItens extends Omit<EntradaPendenciasProdutos, "avarias" | "emissao"> {
  itens: ItemNotaProdutosOS[];
  /** OS com desconto: ainda bloqueia. A venda do PDV rateia o dela e não usa isto. */
  comDesconto?: boolean;
  /** Pendências próprias da origem (venda a receber, aparelho...). */
  proprias?: PendenciaProdutos[];
  emissao?: {
    perfis: Record<string, PerfilTributarioNota>;
    ufLoja: string | null;
    pagamentoDefinido: boolean;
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
  | "st_sem_valores"
  | "st_divergente"
  | "item_sem_valor"
  | "loja_sem_regime"
  | "loja_regime_nao_suportado"
  | "loja_sem_uf"
  | "loja_sem_ie"
  | "loja_sem_serie"
  | "loja_sem_csc"
  | "cliente_cnpj_sem_endereco"
  | "os_com_desconto"
  | "pagamento_indefinido"
  // Só venda do PDV (Fiscal 9):
  | "venda_cancelada"
  | "venda_a_receber"
  | "venda_com_troca"
  | "aparelho"
  | "cliente_documento_invalido";

export interface PendenciaProdutos {
  codigo: CodigoPendenciaProdutos;
  /** Nomes dos itens atingidos (só nas pendências de item). */
  itens?: string[];
  /** Só em perfil_incompleto: o que falta no perfil de cada item, na ordem de `itens`. */
  faltas?: FaltaPerfil[][];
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
  /** Crédito de ICMS de cada item, na MESMA ordem de `itens`; null = sem crédito (fase 6). */
  creditos: (CreditoIcmsItem | null)[];
  /** O perfil do item é 201/202 e pede o ICMS-ST? MESMA ordem de `itens` (fase 6). */
  exigeSt: boolean[];
  /** Itens 101, 201 ou 202 vendidos a consumidor ou a empresa sem IE: só aviso (a Sefaz costuma recusar). */
  avisoDestinatario: string[];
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
  "st_sem_valores",
  "st_divergente",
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
  "venda_cancelada",
  "venda_a_receber",
  "venda_com_troca",
  "aparelho",
  "cliente_documento_invalido",
];

const CAMPOS_ENDERECO_NFE: (keyof ClienteNotaProdutos)[] = ["endereco", "numero", "bairro", "cidade", "estado", "cep"];

const digitos = (v: unknown): string => texto(v).replace(/\D/g, "");
/** UF em 2 letras maiúsculas, ou "" se não for. */
export const ufNota = (v: unknown): string => (/^[a-z]{2}$/i.test(texto(v)) ? texto(v).toUpperCase() : "");

/** Regimes em que a nota sai com CSOSN. Os outros usam CST e impostos que o MecApp ainda não calcula. */
const REGIMES_CSOSN = ["mei", "simples_nacional"];
/** CSOSN com permissão de crédito: exigem a alíquota (taxes.icms.snCreditRate / snCreditAmount). */
export const CSOSN_COM_CREDITO = ["101", "201"];
/** CSOSN com ICMS-ST a recolher: exigem os valores da ST informados no item. */
export const CSOSN_COM_ST = ["201", "202"];
/** CSOSN que só servem para venda a contribuinte do ICMS (empresa com IE). */
const CSOSN_SO_CONTRIBUINTE = ["101", "201", "202"];
/** CSOSN que a nota leva hoje. 203 e 900 ficam de fora: pedem outros valores. */
export const CSOSN_SUPORTADOS = ["101", "102", "103", "201", "202", "300", "400", "500"];
/** CST de PIS/COFINS sem base nem alíquota (a nota leva só o código). */
export const PIS_COFINS_SUPORTADOS = ["04", "06", "07", "08", "09", "49", "99"];
/** CSOSN que existem no Simples (o mesmo CHECK do banco). */
export const CSOSN_SIMPLES = ["101", "102", "103", "201", "202", "203", "300", "400", "500", "900"];

/** Crédito de ICMS do Simples de um item. */
export interface CreditoIcmsItem {
  /** Em %, até 4 casas. */
  aliquota: number;
  /** Em reais, arredondado em centavos. */
  valor: number;
}

/** Alíquota válida (> 0 e <= 100), ou null. */
const aliquotaCredito = (v: unknown): number | null => {
  const n = v === null || v === undefined || v === "" ? 0 : num(v);
  return n > 0 && n <= 100 ? n : null;
};

/** Valor do item × alíquota / 100, em centavos. null = CSOSN sem crédito (ou sem alíquota). */
export function creditoIcmsItem(perfil: PerfilTributarioNota | null | undefined, valorItem: number): CreditoIcmsItem | null {
  if (!perfil || !CSOSN_COM_CREDITO.includes(texto(perfil.csosn_cst))) return null;
  const aliquota = aliquotaCredito(perfil.aliquota_credito_sn);
  if (aliquota === null) return null;
  // Conta em inteiros (centavos × décimos de milésimo): meio centavo sempre sobe, sem erro de ponto flutuante.
  return { aliquota, valor: Math.round((Math.round(valorItem * 100) * Math.round(aliquota * 10000)) / 1_000_000) / 100 };
}

/** Campos vazios ou fora do formato do perfil. Vazio = completo. */
export function camposFaltandoPerfil(p: PerfilTributarioNota): FaltaPerfil[] {
  const faltas: FaltaPerfil[] = [];
  if (!/^[56]\d{3}$/.test(texto(p.cfop))) faltas.push("cfop");
  if (!CSOSN_SIMPLES.includes(texto(p.csosn_cst))) faltas.push("csosn");
  if (!/^[0-8]$/.test(texto(p.origem))) faltas.push("origem");
  if (!/^\d{2}$/.test(texto(p.pis_cofins))) faltas.push("pis_cofins");
  if (CSOSN_COM_CREDITO.includes(texto(p.csosn_cst)) && aliquotaCredito(p.aliquota_credito_sn) === null) faltas.push("aliquota_credito");
  return faltas;
}

/** Códigos preenchidos certos, mas que a nota do MecApp ainda não leva. */
export function codigosNaoAceitosPerfil(p: PerfilTributarioNota): FaltaPerfil[] {
  const faltas: FaltaPerfil[] = [];
  const csosn = texto(p.csosn_cst);
  const pis = texto(p.pis_cofins);
  if (CSOSN_SIMPLES.includes(csosn) && !CSOSN_SUPORTADOS.includes(csosn)) faltas.push("csosn_nao_aceito");
  if (/^\d{2}$/.test(pis) && !PIS_COFINS_SUPORTADOS.includes(pis)) faltas.push("pis_cofins_nao_aceito");
  return faltas;
}

/** O que falta para o perfil DA LOJA valer (sem olhar ativo/desativado). */
export function faltasPerfilLoja(p: PerfilTributarioLinha): FaltaPerfil[] {
  return [...camposFaltandoPerfil(p), ...(p.confirmado_em ? [] : ["confirmacao" as const])];
}

/**
 * O perfil pode ser oferecido e aceito para a loja de `donoId`? Global: ativo e
 * validado. Da loja: do próprio dono, ativo, confirmado e completo. De outra loja: nunca.
 */
export function perfilValeParaLoja(p: PerfilTributarioLinha, donoId: string): boolean {
  if (p.ativo !== true) return false;
  if (!p.user_id) return !!p.validado_em;
  return p.user_id === donoId && faltasPerfilLoja(p).length === 0;
}

/** Separa as linhas lidas: as que valem e as ativas da própria loja que ainda têm pendência. */
export function separarPerfis(linhas: readonly PerfilTributarioLinha[], donoId: string): {
  perfis: Record<string, PerfilTributarioNota>;
  pendentes: Record<string, FaltaPerfil[]>;
} {
  const perfis: Record<string, PerfilTributarioNota> = {};
  const pendentes: Record<string, FaltaPerfil[]> = {};
  for (const l of linhas) {
    if (perfilValeParaLoja(l, donoId)) perfis[l.id] = l;
    else if (l.ativo === true && l.user_id && l.user_id === donoId) pendentes[l.id] = faltasPerfilLoja(l);
  }
  return { perfis, pendentes };
}

/** O que está errado no perfil COMPLETO do item para ESTA nota (null = nada). Pura. */
function problemaPerfil(
  p: PerfilTributarioNota,
  c: { regime: string; ufLoja: string; dentroDoEstado: boolean },
): "perfil_incompativel" | "cfop_destino" | null {
  if (texto(p.tipo_item) !== "produto") return "perfil_incompativel";
  if (texto(p.regime_tributario) && texto(p.regime_tributario) !== c.regime) return "perfil_incompativel";
  if (texto(p.uf) && ufNota(p.uf) !== c.ufLoja) return "perfil_incompativel";
  if (texto(p.cfop).startsWith(c.dentroDoEstado ? "5" : "6")) return null;
  return "cfop_destino";
}

/** Valor, itens e "O que falta" da nota de produtos da OS. */
export function situacaoNotaProdutosOS(e: EntradaPendenciasProdutos): SituacaoNotaProdutos {
  const desconto = (e.avarias as { dados_pagamento?: { desconto?: unknown } | null } | null)?.dados_pagamento?.desconto;
  return situacaoNotaItens({
    ...e,
    itens: itensNotaProdutosOS(e.avarias),
    comDesconto: num(desconto) > 0,
    emissao: e.emissao && {
      perfis: e.emissao.perfis,
      ufLoja: e.emissao.ufLoja,
      pagamentoDefinido: metodoPagamentoNota(e.avarias, e.emissao.pagamento) !== null,
    },
  });
}

/** A parte comum: mesma regra para os itens da OS e da venda do PDV. */
export function situacaoNotaItens(e: EntradaSituacaoItens): SituacaoNotaProdutos {
  const itens = e.itens;
  const modelo = modeloNotaProdutos(e.cliente);
  const valor = centavos(itens.reduce((t, i) => t + i.valor, 0));
  const porCodigo = new Map<CodigoPendenciaProdutos, string[]>();
  const marcar = (codigo: CodigoPendenciaProdutos, item?: string) => {
    const lista = porCodigo.get(codigo) ?? [];
    if (item !== undefined && !lista.includes(item)) lista.push(item);
    porCodigo.set(codigo, lista);
  };
  const faltasPorItem = new Map<string, FaltaPerfil[]>();
  const marcarIncompleto = (item: string, faltas: FaltaPerfil[]) => {
    marcar("perfil_incompleto", item);
    faltasPorItem.set(item, [...new Set([...(faltasPorItem.get(item) ?? []), ...faltas])]);
  };
  /** Sem perfil que valha: se o escolhido é da loja e só falta completar, diz o quê. */
  const marcarSemPerfil = (item: string, ids: (string | null | undefined)[]) => {
    const pendente = ids.find((id) => !!id && Object.prototype.hasOwnProperty.call(e.perfisPendentes ?? {}, id));
    if (pendente) marcarIncompleto(item, e.perfisPendentes![pendente]);
    else marcar("item_sem_perfil", item);
  };
  const exigirNota = e.config?.exigir_nota_entrada === true;
  const semNota: string[] = [];
  const avulsosPendentes: string[] = [];
  const fiscais: DadosFiscaisItemNota[] = [];
  const perfilValido = (id: string | null | undefined): id is string => !!id && e.perfisValidados.has(id);

  for (const p of e.proprias ?? []) {
    if (p.itens?.length) for (const nome of p.itens) marcar(p.codigo, nome);
    else marcar(p.codigo);
  }
  if (itens.length === 0 && !e.proprias?.length) marcar("sem_itens");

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
      if (!perfil) { marcarSemPerfil(item.nome, [cad?.perfil_tributario_id, linha?.perfil_tributario_id]); pendente = true; }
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
    if (!perfilValido(cad.perfil_tributario_id)) marcarSemPerfil(item.nome, [cad.perfil_tributario_id]);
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

  if (e.comDesconto) marcar("os_com_desconto");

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
      const faltas = perfil ? [...camposFaltandoPerfil(perfil), ...codigosNaoAceitosPerfil(perfil)] : [];
      if (!perfil || faltas.length > 0) {
        marcarIncompleto(item.nome, faltas);
        return;
      }
      // NFC-e é sempre venda dentro do estado. Sem as UFs não dá para conferir (e já há pendência).
      const dentroDoEstado = modelo === "nfce" || ufCliente === ufLoja;
      if (CSOSN_COM_ST.includes(texto(perfil.csosn_cst))) {
        if (!item.icmsSt) marcar("st_sem_valores", item.nome);
        else if (!icmsStDentroDoLimite(item.icmsSt)) marcar("st_divergente", item.nome);
      }
      const problema = problemaPerfil(perfil, { regime, ufLoja, dentroDoEstado });
      if (!problema) return;
      if (!regime || !ufLoja || (modelo === "nfe" && !ufCliente)) return;
      marcar(problema, item.nome);
    });
    if (itens.length > 0 && !e.emissao.pagamentoDefinido) marcar("pagamento_indefinido");
  }

  const pendencias: PendenciaProdutos[] = ORDEM.filter((c) => porCodigo.has(c)).map((codigo) => {
    const nomes = porCodigo.get(codigo) ?? [];
    if (codigo === "perfil_incompleto") return { codigo, itens: nomes, faltas: nomes.map((n) => faltasPorItem.get(n) ?? []) };
    return nomes.length > 0 ? { codigo, itens: nomes } : { codigo };
  });

  const perfilDe = (i: number): PerfilTributarioNota | undefined => {
    const id = fiscais[i].perfilId;
    return id ? e.emissao?.perfis[id] : undefined;
  };
  const csosnDe = (i: number): string => texto(perfilDe(i)?.csosn_cst);
  const creditos = itens.map((item, i) => creditoIcmsItem(perfilDe(i), item.valor));
  const exigeSt = itens.map((_, i) => CSOSN_COM_ST.includes(csosnDe(i)));
  // NFC-e, ou empresa sem Inscrição Estadual: o comprador não é contribuinte do ICMS.
  const naoContribuinte = modelo === "nfce" || !digitos(e.cliente?.inscricao_estadual);
  const avisoDestinatario = naoContribuinte
    ? [...new Set(itens.filter((_, i) => CSOSN_SO_CONTRIBUINTE.includes(csosnDe(i))).map((i) => i.nome))]
    : [];

  return {
    modelo, itens, valor, pendencias, avisoSemNotaEntrada: exigirNota ? [] : semNota, avulsosPendentes, fiscais,
    creditos, exigeSt, avisoDestinatario,
  };
}
