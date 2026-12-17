// Regras puras (sem React, sem rede) do preenchimento por CNPJ: monta a prévia
// ("Encontramos estes dados. Aplicar?"), decide o que vem marcado e separa o que
// foi escolhido em dados da loja e dados fiscais. Buscar NUNCA grava: só
// confirmarPrevia chama a função de gravar, e só com os itens marcados.
// Testes: scripts/fiscal-cnpj/tela.test.tsx.
import { cnpjCom14Digitos } from "@/lib/fiscal/cnpj";

/** O que a Edge Function consultar-cnpj devolve (já normalizado no servidor). */
export interface DadosCnpjConsulta {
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
  codigoIbge: string | null;
  cnaePrincipal: string | null;
  regimeSugerido: "mei" | "simples_nacional" | null;
  fonte: string;
  consultadoEm: string;
}

export type CampoLoja =
  | "razao_social" | "nome_loja" | "email" | "cep" | "logradouro" | "numero"
  | "complemento" | "bairro" | "cidade" | "estado";
export type CampoFiscal = "regime_tributario" | "cnae" | "codigo_ibge_municipio";

export type ValoresLoja = Partial<Record<CampoLoja, string | null | undefined>>;
export type ValoresFiscais = Partial<Record<CampoFiscal, string | null | undefined>>;

export interface ItemPrevia {
  /** "loja.cep", "fiscal.cnae"... */
  chave: string;
  grupo: "loja" | "fiscal";
  campo: CampoLoja | CampoFiscal;
  rotulo: string;
  /** Valor a gravar. */
  novo: string;
  atualTexto: string;
  novoTexto: string;
  /** O campo já tinha outro valor: só muda se o usuário marcar. */
  conflito: boolean;
}

export const ROTULO_REGIME: Record<string, string> = {
  mei: "MEI",
  simples_nacional: "Simples Nacional",
  lucro_presumido: "Lucro Presumido",
  lucro_real: "Lucro Real",
};

export const AVISO_REGIME_RECEITA = "Regime vindo da Receita, confirme com o seu contador.";
export const AVISO_REGIME_VAZIO =
  "A Receita não indica MEI nem Simples Nacional. Escolha o regime (Lucro Presumido ou Lucro Real) com o seu contador.";

/** Nome que a loja ganha ao ser criada (useConfiguracaoLoja): conta como vazio. */
const NOME_LOJA_PADRAO = "Minha Loja";

const limpo = (v: string | null | undefined) => (v ?? "").trim();
const digitos = (v: string | null | undefined) => limpo(v).replace(/\D/g, "");
const formatarCep = (d: string) => (d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : d);
const formatarCnae = (d: string) => (d.length === 7 ? `${d.slice(0, 4)}-${d.slice(4, 5)}/${d.slice(5)}` : d);

/** Compara sem diferenciar maiúsculas, acentos e espaços ("RUA X" = "Rua x"). */
const mesmoTexto = (a: string, b: string) => {
  const n = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  return n(a) === n(b);
};

interface Regra<C extends string> {
  campo: C;
  rotulo: string;
  novo: (d: DadosCnpjConsulta) => string | null;
  /** Só propõe se o campo atual estiver vazio. */
  soSeVazio?: boolean;
  vazio?: (atual: string) => boolean;
  igual?: (atual: string, novo: string) => boolean;
  exibir?: (v: string) => string;
}

const REGRAS_LOJA: Regra<CampoLoja>[] = [
  { campo: "razao_social", rotulo: "Razão social", novo: (d) => d.razaoSocial },
  {
    campo: "nome_loja", rotulo: "Nome da loja (nome fantasia)", novo: (d) => d.nomeFantasia, soSeVazio: true,
    vazio: (a) => a === "" || a === NOME_LOJA_PADRAO,
  },
  { campo: "email", rotulo: "E-mail", novo: (d) => d.email, soSeVazio: true },
  { campo: "cep", rotulo: "CEP", novo: (d) => d.cep, igual: (a, n) => digitos(a) === n, exibir: (v) => formatarCep(digitos(v)) },
  { campo: "logradouro", rotulo: "Logradouro", novo: (d) => d.logradouro },
  { campo: "numero", rotulo: "Número", novo: (d) => d.numero },
  { campo: "complemento", rotulo: "Complemento", novo: (d) => d.complemento },
  { campo: "bairro", rotulo: "Bairro", novo: (d) => d.bairro },
  { campo: "cidade", rotulo: "Cidade", novo: (d) => d.cidade },
  { campo: "estado", rotulo: "Estado (UF)", novo: (d) => d.uf },
];

const REGRAS_FISCAIS: Regra<CampoFiscal>[] = [
  {
    campo: "regime_tributario", rotulo: "Regime tributário", novo: (d) => d.regimeSugerido,
    exibir: (v) => ROTULO_REGIME[v] ?? v,
  },
  {
    campo: "cnae", rotulo: "CNAE principal", novo: (d) => d.cnaePrincipal,
    igual: (a, n) => digitos(a) === n, exibir: (v) => formatarCnae(digitos(v)),
  },
  { campo: "codigo_ibge_municipio", rotulo: "Código IBGE do município", novo: (d) => d.codigoIbge },
];

function montarItens<C extends CampoLoja | CampoFiscal>(
  grupo: "loja" | "fiscal",
  regras: Regra<C>[],
  atual: Partial<Record<C, string | null | undefined>>,
  dados: DadosCnpjConsulta,
): ItemPrevia[] {
  const itens: ItemPrevia[] = [];
  for (const r of regras) {
    const novo = limpo(r.novo(dados));
    if (!novo) continue;
    const valorAtual = limpo(atual[r.campo]);
    const estaVazio = (r.vazio ?? ((a: string) => a === ""))(valorAtual);
    if (r.soSeVazio && !estaVazio) continue;
    if (!estaVazio && (r.igual ?? mesmoTexto)(valorAtual, novo)) continue;
    const exibir = r.exibir ?? ((v: string) => v);
    itens.push({
      chave: `${grupo}.${r.campo}`,
      grupo,
      campo: r.campo,
      rotulo: r.rotulo,
      novo,
      atualTexto: estaVazio ? "" : exibir(valorAtual),
      novoTexto: exibir(novo),
      conflito: !estaVazio,
    });
  }
  return itens;
}

/** Dados da loja: razão social, nome (só se vazio), e-mail (só se vazio) e endereço. */
export const previaLoja = (atual: ValoresLoja, dados: DadosCnpjConsulta) =>
  montarItens<CampoLoja>("loja", REGRAS_LOJA, atual, dados);

/** Dados fiscais: regime (só MEI/Simples), CNAE e código IBGE. */
export const previaFiscal = (atual: ValoresFiscais, dados: DadosCnpjConsulta) =>
  montarItens<CampoFiscal>("fiscal", REGRAS_FISCAIS, atual, dados);

/** Vêm marcados só os campos vazios; campo com outro valor precisa de marcação explícita. */
export const selecaoInicial = (itens: ItemPrevia[]): string[] => itens.filter((i) => !i.conflito).map((i) => i.chave);

export const alternarSelecao = (selecionados: string[], chave: string): string[] =>
  selecionados.includes(chave) ? selecionados.filter((c) => c !== chave) : [...selecionados, chave];

export interface Escolha {
  loja: Partial<Record<CampoLoja, string>>;
  fiscal: Partial<Record<CampoFiscal, string>>;
}

export function separarEscolha(itens: ItemPrevia[], selecionados: string[]): Escolha {
  const escolha: Escolha = { loja: {}, fiscal: {} };
  for (const i of itens) {
    if (!selecionados.includes(i.chave)) continue;
    if (i.grupo === "loja") escolha.loja[i.campo as CampoLoja] = i.novo;
    else escolha.fiscal[i.campo as CampoFiscal] = i.novo;
  }
  return escolha;
}

// ── Fluxo (busca -> prévia -> confirmação), sem React, para testar sem navegador ──

export type EstadoBusca =
  | { fase: "ocioso" }
  | { fase: "previa"; cnpj: string; dados: DadosCnpjConsulta; itens: ItemPrevia[]; selecionados: string[] }
  | { fase: "erro"; mensagem: string };

export const MSG_FALHA_CONSULTA = "Não foi possível consultar o CNPJ agora. Preencha os dados manualmente.";

/** Consulta e monta a prévia. Não grava nada; uma falha vira estado de erro (o manual segue). */
export async function buscarPrevia(
  cnpj: string,
  consultar: (cnpj: string) => Promise<DadosCnpjConsulta>,
  montar: (dados: DadosCnpjConsulta) => ItemPrevia[],
): Promise<EstadoBusca> {
  try {
    const dados = await consultar(cnpj);
    const itens = montar(dados);
    return { fase: "previa", cnpj, dados, itens, selecionados: selecaoInicial(itens) };
  } catch (err) {
    return { fase: "erro", mensagem: err instanceof Error && err.message ? err.message : MSG_FALHA_CONSULTA };
  }
}

/** Grava só o que foi marcado, e só quando chamado (o clique em Aplicar). */
export async function confirmarPrevia(
  estado: EstadoBusca,
  gravar: (escolha: Escolha, cnpj: string) => Promise<boolean>,
): Promise<boolean> {
  if (estado.fase !== "previa") return false;
  return gravar(separarEscolha(estado.itens, estado.selecionados), estado.cnpj);
}

// ── O que falta para conectar ao emissor (mesmas regras de fiscal-empresa-criar/montarDados.ts) ──

export interface Pendencia {
  item: string;
  onde: "Dados da loja" | "Fiscal";
}

export function pendenciasConexao(
  loja: { razao_social?: string | null; cnpj?: string | null; tipo_documento?: string | null } | null,
  config: { regime_tributario?: string | null; codigo_ibge_municipio?: string | null } | null,
): Pendencia[] {
  const p: Pendencia[] = [];
  if (!limpo(loja?.razao_social)) p.push({ item: "Razão social", onde: "Dados da loja" });
  // Perfil em CPF: emissão exige CNPJ (o cnpj antigo que sobrar na linha não vale).
  if (loja?.tipo_documento === "cpf") p.push({ item: "CNPJ (o perfil da loja está como CPF)", onde: "Dados da loja" });
  else if (!cnpjCom14Digitos(loja?.cnpj)) p.push({ item: "CNPJ com 14 dígitos", onde: "Dados da loja" });
  if (!Object.keys(ROTULO_REGIME).includes(limpo(config?.regime_tributario))) p.push({ item: "Regime tributário", onde: "Fiscal" });
  if (!/^\d{7}$/.test(limpo(config?.codigo_ibge_municipio))) p.push({ item: "Código IBGE do município", onde: "Fiscal" });
  return p;
}
