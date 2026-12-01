/**
 * Formulário "Dispositivo de Entrada (Troca)" (DialogDispositivoEntrada): a
 * montagem e a validação do que o botão "Usar" entrega ao PDV, sem React e sem
 * Supabase (testado com Deno em scripts/testes-troca-pdv/entradaTrocaForm.test.ts).
 *
 * Regra de ouro: sem IMEI 2 (campo ausente), o resultado é exatamente o de
 * antes desta extração — mesmas validações, na mesma ordem, e o mesmo objeto.
 */
import { duplicadoNaCompra } from "../origem/itensCompra.ts";
import { documentoDoCliente } from "../clientes/dadosCliente.ts";
import { apenasDigitos, normalizarTexto } from "../busca/normalizarBusca.ts";
import { dataBrasiliaISO } from "../dataBrasilia.ts";
import type { DadosEntradaTroca } from "./trocaPDV.ts";

/**
 * Seção "Endereço e dados pessoais" de quem entrega o aparelho (texto cru da
 * tela). Tudo opcional. Rua, número, bairro e complemento viram um texto só
 * (origem_pessoas não tem colunas para eles); o resto vai para a sua coluna.
 */
export interface ComplementaresVendedor {
  cep: string;
  rua: string;
  numero: string;
  bairro: string;
  complemento: string;
  cidade: string;
  estado: string;
  /** YYYY-MM-DD (input type="date") ou "". */
  dataNascimento: string;
  rg: string;
  email: string;
}

export const COMPLEMENTARES_VAZIOS: ComplementaresVendedor = {
  cep: "",
  rua: "",
  numero: "",
  bairro: "",
  complemento: "",
  cidade: "",
  estado: "",
  dataNascimento: "",
  rg: "",
  email: "",
};

const limparEspacos = (valor: string | null | undefined): string => (valor ?? "").replace(/\s+/g, " ").trim();

/**
 * "Rua, número, bairro, complemento" (só as partes preenchidas, separadas por
 * vírgula). Nenhuma preenchida → "".
 */
export function enderecoComposto(partes: {
  rua?: string | null;
  numero?: string | null;
  bairro?: string | null;
  complemento?: string | null;
}): string {
  return [partes.rua, partes.numero, partes.bairro, partes.complemento].map(limparEspacos).filter(Boolean).join(", ");
}

/** Alguma parte do endereço (inclusive CEP, cidade e UF) preenchida. */
export function temEnderecoComplementar(c: ComplementaresVendedor): boolean {
  return [c.cep, c.rua, c.numero, c.bairro, c.complemento, c.cidade, c.estado].some((v) => limparEspacos(v) !== "");
}

/** E-mail vazio vale; preenchido precisa de algo@algo.algo, sem espaço. */
export function emailValido(email: string): boolean {
  const e = email.trim();
  return e === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

/**
 * Nascimento vazio vale; preenchido precisa ser uma data real (YYYY-MM-DD), de
 * 1900 em diante e não depois de `hoje` (data de Brasília, YYYY-MM-DD).
 */
export function nascimentoValido(data: string, hoje: string): boolean {
  const d = data.trim();
  if (d === "") return true;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(ano, mes - 1, dia));
  if (real.getUTCFullYear() !== ano || real.getUTCMonth() !== mes - 1 || real.getUTCDate() !== dia) return false;
  return ano >= 1900 && d <= hoje;
}

/** Campos da seção → chaves opcionais de DadosEntradaTroca.vendedor (vazio = null). */
function vendedorComplementar(c: ComplementaresVendedor): Required<Omit<DadosEntradaTroca["vendedor"], "nome" | "cpf" | "telefone">> {
  const ou = (v: string) => limparEspacos(v) || null;
  return {
    endereco: enderecoComposto(c) || null,
    cidade: ou(c.cidade),
    estado: ou(c.estado),
    cep: ou(c.cep),
    dataNascimento: ou(c.dataNascimento),
    rg: ou(c.rg),
    email: ou(c.email),
  };
}

/** Os campos do diálogo como estão na tela (texto cru, sem trim). */
export interface CamposEntradaTroca {
  vendedorNome: string;
  vendedorCpf: string;
  vendedorTelefone: string;
  marca: string;
  modelo: string;
  imei: string;
  /** IMEI 2 (dual chip). Ausente = tela sem o campo: o resultado não ganha `imei2`. */
  imei2?: string;
  numeroSerie: string;
  cor: string;
  capacidadeGb: string;
  condicao: string;
  /** checklist.entrada do ChecklistDispositivo. */
  checklistEntrada: Record<string, boolean> | null | undefined;
  valorCusto: string;
  valorVenda: string;
  observacoes: string;
  /** URLs das fotos (UploadFotosDispositivo). Ausente = resultado sem a chave `fotos`. */
  fotos?: string[];
  /**
   * Seção "Endereço e dados pessoais". Ausente = tela sem a seção: o vendedor
   * do resultado não ganha as chaves novas (igual ao de antes).
   */
  vendedorComplementares?: ComplementaresVendedor;
}

/**
 * Motivo da recusa = chave do toast em `pdv` → `entradaTroca.toast.<erro>`.
 * As quatro de sempre; `imeiRepetido` só acontece com IMEI 2; `emailInvalido`
 * e `nascimentoInvalido` só com a seção de dados pessoais.
 */
export type ErroEntradaTroca =
  | "informeVendedor"
  | "informeMarcaModelo"
  | "imeiRepetido"
  | "custoInvalido"
  | "vendaInvalido"
  | "emailInvalido"
  | "nascimentoInvalido";

export type ResultadoEntradaTrocaForm =
  | { ok: true; dados: DadosEntradaTroca; erro?: undefined }
  | { ok: false; erro: ErroEntradaTroca; dados?: undefined };

/**
 * IMEI 1 igual ao IMEI 2 do mesmo aparelho (ignorando espaços, pontos e traços).
 * Mesma regra da compra (duplicadoNaCompra): só vale com os dois preenchidos.
 */
export function imeisRepetidos(imei: string | null | undefined, imei2: string | null | undefined): boolean {
  return duplicadoNaCompra({ imei, imei2 }, []) !== null;
}

/**
 * Valida e monta os dados da entrada. Nada é gravado aqui. `hoje` (YYYY-MM-DD,
 * Brasília) só serve para recusar nascimento no futuro.
 */
export function montarEntradaTroca(c: CamposEntradaTroca, hoje: string = dataBrasiliaISO()): ResultadoEntradaTrocaForm {
  if (!c.vendedorNome.trim()) return { ok: false, erro: "informeVendedor" };
  const comp = c.vendedorComplementares;
  if (comp && !emailValido(comp.email)) return { ok: false, erro: "emailInvalido" };
  if (comp && !nascimentoValido(comp.dataNascimento, hoje)) return { ok: false, erro: "nascimentoInvalido" };
  if (!c.marca.trim() || !c.modelo.trim()) return { ok: false, erro: "informeMarcaModelo" };
  if (c.imei2 !== undefined && imeisRepetidos(c.imei, c.imei2)) return { ok: false, erro: "imeiRepetido" };

  const custo = parseFloat(c.valorCusto.replace(",", "."));
  if (isNaN(custo) || custo <= 0) return { ok: false, erro: "custoInvalido" };
  const venda = parseFloat(c.valorVenda.replace(",", "."));
  if (isNaN(venda) || venda <= 0) return { ok: false, erro: "vendaInvalido" };

  const capacidade = c.capacidadeGb ? parseInt(c.capacidadeGb) : NaN;
  const checklistEntrada =
    c.checklistEntrada && Object.keys(c.checklistEntrada).length > 0 ? c.checklistEntrada : null;

  return {
    ok: true,
    dados: {
      vendedor: {
        nome: c.vendedorNome.trim(),
        cpf: c.vendedorCpf.trim() || null,
        telefone: c.vendedorTelefone.trim() || null,
        ...(comp ? vendedorComplementar(comp) : {}),
      },
      aparelho: {
        marca: c.marca.trim(),
        modelo: c.modelo.trim(),
        imei: c.imei.trim() || null,
        ...(c.imei2 !== undefined ? { imei2: c.imei2.trim() || null } : {}),
        numeroSerie: c.numeroSerie.trim() || null,
        cor: c.cor.trim() || null,
        capacidadeGb: Number.isFinite(capacidade) ? capacidade : null,
        condicao: c.condicao,
        checklistEntrada,
        ...(c.fotos !== undefined ? { fotos: c.fotos.filter(Boolean) } : {}),
      },
      // Centavos: o mesmo valor vai para vendas.valor_troca, compra e vendas_trocas (numeric(12,2)).
      valorEntrada: Math.round(custo * 100) / 100,
      valorVenda: Math.round(venda * 100) / 100,
      observacoes: c.observacoes.trim() || null,
    },
  };
}

/**
 * Colunas imei/imei2 de `dispositivos` para a entrada. Troca pendente antiga
 * (salva no navegador antes do IMEI 2) não tem `imei2`: grava null.
 */
export function colunasImeiDaEntrada(aparelho: DadosEntradaTroca["aparelho"]): { imei: string | null; imei2: string | null } {
  return { imei: aparelho.imei, imei2: aparelho.imei2 ?? null };
}

/**
 * Colunas fotos/foto_url de `dispositivos` para a entrada (mesmo critério do
 * DialogCadastroDispositivo). Sem foto, ou troca pendente salva antes das
 * fotos (sem o campo): [] e null, que são os padrões das colunas.
 */
export function colunasFotosDaEntrada(aparelho: DadosEntradaTroca["aparelho"]): { fotos: string[]; foto_url: string | null } {
  const fotos = (aparelho.fotos ?? []).filter(Boolean);
  return { fotos, foto_url: fotos[0] ?? null };
}

/**
 * Colunas de origem_pessoas com os dados de quem entrega o aparelho. Troca
 * pendente salva antes da seção de dados pessoais (sem as chaves novas) →
 * essas colunas vão null, como antes (eram os padrões).
 */
export function colunasPessoaDaEntrada(vendedor: DadosEntradaTroca["vendedor"]): {
  nome: string;
  cpf_cnpj: string | null;
  telefone: string | null;
  endereco: string | null;
  cidade: string | null;
  estado: string | null;
  cep: string | null;
  data_nascimento: string | null;
  rg: string | null;
  email: string | null;
} {
  return {
    nome: vendedor.nome,
    cpf_cnpj: vendedor.cpf,
    telefone: vendedor.telefone,
    endereco: vendedor.endereco ?? null,
    cidade: vendedor.cidade ?? null,
    estado: vendedor.estado ?? null,
    cep: vendedor.cep ?? null,
    data_nascimento: vendedor.dataNascimento ?? null,
    rg: vendedor.rg ?? null,
    email: vendedor.email ?? null,
  };
}

/** Partes do cadastro do cliente que viram a seção de dados pessoais. */
export interface ClienteParaVendedor {
  nome?: string | null;
  cpf?: string | null;
  cnpj?: string | null;
  telefone?: string | null;
  /** Rua (cliente antigo: o endereço inteiro, texto livre). */
  endereco?: string | null;
  numero?: string | null;
  bairro?: string | null;
  complemento?: string | null;
  cidade?: string | null;
  estado?: string | null;
  cep?: string | null;
  data_nascimento?: string | null;
}

/**
 * Cliente já cadastrado → campos do vendedor do aparelho, copiados como estão
 * no cadastro (sem máscara e sem trim). `complementares` traz endereço e
 * nascimento; RG e e-mail não vêm do cliente (ficam como a tela estiver).
 */
export function vendedorDoCliente(cliente: ClienteParaVendedor): {
  nome: string;
  documento: string;
  telefone: string;
  complementares: Omit<ComplementaresVendedor, "rg" | "email">;
} {
  return {
    nome: cliente.nome ?? "",
    documento: documentoDoCliente(cliente),
    telefone: cliente.telefone ?? "",
    complementares: {
      cep: cliente.cep ?? "",
      rua: cliente.endereco ?? "",
      numero: cliente.numero ?? "",
      bairro: cliente.bairro ?? "",
      complemento: cliente.complemento ?? "",
      cidade: cliente.cidade ?? "",
      estado: cliente.estado ?? "",
      dataNascimento: cliente.data_nascimento ?? "",
    },
  };
}

// ── Cliente cadastrado → quem entrega o aparelho (F3) ───────────────────────

export interface ClienteBuscaTroca {
  nome: string;
  cpf?: string | null;
  cnpj?: string | null;
  telefone?: string | null;
}

/** Máximo de clientes sugeridos na busca. */
export const LIMITE_CLIENTES_TROCA = 5;
/** CPF/CNPJ e telefone só entram na busca a partir de 3 dígitos digitados. */
const MIN_DIGITOS_BUSCA = 3;

/**
 * Busca na lista que o PDV já carregou (nada vai ao banco): nome sem acento e
 * por palavras; CPF, CNPJ e telefone só pelos dígitos (ignora pontos, traços,
 * barras, parênteses e espaços). Nomes que começam com o termo vêm primeiro;
 * o resto mantém a ordem da lista. Termo vazio → nenhuma sugestão.
 */
export function filtrarClientesTroca<T extends ClienteBuscaTroca>(
  clientes: readonly T[],
  termo: string,
  limite = LIMITE_CLIENTES_TROCA,
): T[] {
  const texto = normalizarTexto(termo);
  if (!texto) return [];
  const palavras = texto.split(" ");
  const digitos = apenasDigitos(termo);
  const porDigitos = digitos.length >= MIN_DIGITOS_BUSCA;

  const achados: { c: T; comeca: boolean }[] = [];
  for (const c of clientes) {
    const nome = normalizarTexto(c.nome);
    const peloNome = palavras.every((p) => nome.includes(p));
    const pelosDigitos = porDigitos && [c.cpf, c.cnpj, c.telefone].some((v) => apenasDigitos(v).includes(digitos));
    if (peloNome || pelosDigitos) achados.push({ c, comeca: peloNome && nome.startsWith(texto) });
  }
  // sort estável: dentro de cada grupo, a ordem da lista (useClientes ordena por nome).
  return achados.sort((a, b) => Number(b.comeca) - Number(a.comeca)).slice(0, limite).map((a) => a.c);
}

/**
 * O que a seção "puxar cliente" mostra. Sem a prop `clientes` (cartão do
 * aparelho), não há busca; sem `clienteVenda`, não há o botão. Sem nenhuma das
 * duas, a seção não existe e o diálogo fica igual ao de antes.
 */
export function secaoClienteTroca(p: { clientes?: readonly unknown[] | null; clienteVenda?: { nome?: string | null } | null }): {
  busca: boolean;
  usarClienteVenda: boolean;
} {
  return {
    busca: Array.isArray(p.clientes),
    usarClienteVenda: !!p.clienteVenda && !!p.clienteVenda.nome?.trim(),
  };
}

// ── Reaproveitar a pessoa de origem pelo documento ──────────────────────────

/** Colunas da pessoa já cadastrada que a troca pode completar (só se estiverem vazias). */
export const COLUNAS_PESSOA_COMPLETAVEIS = [
  "telefone",
  "endereco",
  "cidade",
  "estado",
  "cep",
  "data_nascimento",
  "rg",
  "email",
] as const;
type ColunaCompletavel = (typeof COLUNAS_PESSOA_COMPLETAVEIS)[number];

export type PessoaExistente = { id: string; user_id: string; ativo: boolean | null; cpf_cnpj: string | null; created_at?: string | null } &
  Partial<Record<ColunaCompletavel, string | null>>;

/** Documento que permite reaproveitar: só os dígitos, com 11 ou mais (CPF ou CNPJ). Senão null. */
export function documentoReaproveitavel(documento: string | null | undefined): string | null {
  const digitos = apenasDigitos(documento);
  return digitos.length >= 11 ? digitos : null;
}

/**
 * Padrão ILIKE que acha o documento gravado com ou sem máscara ("%1%2%3…%"):
 * só estreita a busca no banco; a conferência exata é escolherPessoaReaproveitada.
 */
export function padraoBuscaDocumento(digitos: string): string {
  return `%${digitos.split("").join("%")}%`;
}

/**
 * A pessoa a reaproveitar: ATIVA, do MESMO dono e com exatamente os mesmos
 * dígitos no documento. Mais de uma → a mais antiga (empate: menor id).
 */
export function escolherPessoaReaproveitada<T extends PessoaExistente>(
  candidatas: readonly T[],
  userId: string,
  digitos: string,
): T | null {
  const iguais = candidatas.filter(
    (p) => p.user_id === userId && p.ativo === true && apenasDigitos(p.cpf_cnpj) === digitos,
  );
  iguais.sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
  return iguais[0] ?? null;
}

/**
 * O que completar na pessoa reaproveitada: só colunas vazias nela (null ou só
 * espaços) que a troca trouxe preenchidas. Nada preenchido é sobrescrito; nome
 * e documento nunca mudam. Nada a completar → {}.
 */
export function camposParaCompletar(
  existente: Partial<Record<ColunaCompletavel, string | null>>,
  novas: Partial<Record<ColunaCompletavel, string | null>>,
): Partial<Record<ColunaCompletavel, string>> {
  const completar: Partial<Record<ColunaCompletavel, string>> = {};
  for (const coluna of COLUNAS_PESSOA_COMPLETAVEIS) {
    const atual = (existente[coluna] ?? "").trim();
    const nova = (novas[coluna] ?? "").trim();
    if (!atual && nova) completar[coluna] = novas[coluna] as string;
  }
  return completar;
}

/**
 * Lupa do CEP (ViaCEP, só endereços do Brasil): só no mercado Brasil em
 * português. Fora disso o campo fica livre (código postal sem máscara nem busca).
 */
export function lupaCepDisponivel(p: { mercado: string; idioma: string }): boolean {
  return p.mercado === "BR" && p.idioma === "pt-BR";
}
