/**
 * "Separar a peça" de uma OS para a NFS-e (lógica pura, sem banco nem React).
 *
 * A NFS-e só leva mão de obra. Uma linha de serviço com peça EMBUTIDA no preço
 * (peca_id ou peca_valor > 0, sem peca_repassada) é recusada pelo servidor com
 * motivo "peca_embutida" (supabase/functions/_shared/fiscal/nfseRegras.ts ›
 * maoDeObraDaOS — a trava continua como está). Separar a peça:
 *   linha:  preco P -> P − V (só mão de obra), custo/peca_valor -> 0, sem peca_id
 *   item:   peça avulsa em produtos_utilizados, custo = custo antigo C, venda = V
 * Total da OS: (P − V) + V = P. Custo: 0 + C = C. Lucro: igual.
 *
 * Quem grava é a função SQL os_separar_peca_servico (atômica, idempotente, só o
 * dono). Este arquivo só decide o que mostrar e valida o que vai para ela; a
 * função confere tudo de novo.
 */

/** Prefixo do id da peça avulsa (sem cadastro): o estoque nunca mexe nela. */
export const PREFIXO_ITEM_AVULSO = "avulso-";

/** Peça/produto da OS que não veio do cadastro (criado ao separar a peça). */
export function itemAvulsoOS(item: { id?: unknown; avulso?: unknown } | null | undefined): boolean {
  if (!item) return false;
  return item.avulso === true || (typeof item.id === "string" && item.id.startsWith(PREFIXO_ITEM_AVULSO));
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const centavos = (v: number): number => Math.round(v * 100) / 100;

/** Mesma regra do servidor (maoDeObraDaOS): linha que trava a NFS-e por peça embutida. */
export function linhaTemPecaEmbutida(s: Record<string, unknown> | null | undefined): boolean {
  if (!s || typeof s !== "object") return false;
  const temPeca = !!s.peca_id || num(s.peca_valor) > 0;
  return temPeca && s.peca_repassada !== true;
}

/** Linha de serviço que o diálogo oferece separar. */
export interface LinhaPecaEmbutida {
  /** Posição em servicos_realizados (a função SQL confere). */
  indice: number;
  /** linha_id quando existe, senão o índice em texto (como chaveLinhaServico). */
  chave: string;
  nome: string;
  /** Preço atual da linha (total da linha). */
  preco: number;
  /** Custo interno da peça (peca_valor, senão custo). */
  custo: number;
  /** Linha com quantidade > 1: não dá para separar por aqui (os unitários ficariam quebrados). */
  comQuantidade: boolean;
  /** Nome que a peça recebe sem "Nome da peça" digitado (mesma regra da função SQL). */
  nomePadraoPeca: string;
}

function chaveDaLinha(s: Record<string, unknown>, indice: number): string {
  return typeof s.linha_id === "string" && s.linha_id !== "" ? s.linha_id : String(indice);
}

/** Linhas de servicos_realizados que travam a NFS-e por peça embutida. */
export function linhasComPecaEmbutida(avarias: unknown): LinhaPecaEmbutida[] {
  const a = (avarias && typeof avarias === "object" ? avarias : {}) as { servicos_realizados?: unknown };
  const servicos = Array.isArray(a.servicos_realizados) ? (a.servicos_realizados as unknown[]) : [];
  const linhas: LinhaPecaEmbutida[] = [];
  servicos.forEach((bruto, indice) => {
    if (!bruto || typeof bruto !== "object") return;
    const s = bruto as Record<string, unknown>;
    if (!linhaTemPecaEmbutida(s)) return;
    const quantidade = Number(s.quantidade);
    linhas.push({
      indice,
      chave: chaveDaLinha(s, indice),
      nome: String(s.nome ?? "").trim(),
      preco: centavos(num(s.preco)),
      custo: centavos(num(s.peca_valor ?? s.custo)),
      comQuantidade: Number.isInteger(quantidade) && quantidade > 1,
      nomePadraoPeca: String(s.peca_nome ?? "").trim() || `Peça - ${String(s.nome ?? "").trim() || "serviço"}`,
    });
  });
  return linhas;
}

export type ErroVendaPeca = "vazio" | "invalido" | "negativo" | "centavos" | "maior_que_preco";

/**
 * Lê o "Valor de venda da peça" digitado (aceita vírgula). Sem sugestão: vazio
 * é erro. Aceita de 0 até preço − 0,01 (sobra mão de obra > 0).
 */
export function validarVendaPeca(preco: number, texto: string): { ok: true; venda: number } | { ok: false; erro: ErroVendaPeca } {
  const limpo = String(texto ?? "").trim().replace(/\s/g, "");
  if (!limpo) return { ok: false, erro: "vazio" };
  // "1.234,56" -> 1234.56; "12,5" -> 12.5; "12.5" -> 12.5
  const normalizado = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  if (!/^-?\d+(\.\d+)?$/.test(normalizado)) return { ok: false, erro: "invalido" };
  const venda = Number(normalizado);
  if (!Number.isFinite(venda)) return { ok: false, erro: "invalido" };
  if (venda < 0) return { ok: false, erro: "negativo" };
  if (Math.abs(centavos(venda) - venda) > 1e-9) return { ok: false, erro: "centavos" };
  if (centavos(preco - venda) <= 0) return { ok: false, erro: "maior_que_preco" };
  return { ok: true, venda: centavos(venda) };
}

/** Mão de obra que sobra na linha depois de separar. */
export function maoDeObraAposSeparar(preco: number, venda: number): number {
  return centavos(preco - venda);
}

/** O que a caixa da NFS-e mostra sobre a peça embutida. */
export type SituacaoPecaEmbutida =
  | { tipo: "nenhuma" }
  | { tipo: "ja_tem_nfse" }
  | { tipo: "separar"; linhas: LinhaPecaEmbutida[] };

/**
 * Com NFS-e ativa (processando ou autorizada) a OS não é alterada: mostra
 * "Esta OS já tem NFS-e" e não oferece o botão. Sem peça embutida: nada.
 */
export function situacaoPecaEmbutida(
  linhas: LinhaPecaEmbutida[],
  statusNota: string | null | undefined,
): SituacaoPecaEmbutida {
  if (linhas.length === 0) return { tipo: "nenhuma" };
  if (statusNota === "autorizada" || statusNota === "processando") return { tipo: "ja_tem_nfse" };
  return { tipo: "separar", linhas };
}

/** Códigos que a função SQL devolve no texto do erro (RAISE 'os_separar:<codigo>'). */
export const ERROS_SEPARAR = [
  "nao_autenticado",
  "separacoes_vazias",
  "os_nao_encontrada",
  "nfse_existente",
  "linha_mudou",
  "linha_repetida",
  "linha_sem_peca",
  "linha_com_quantidade",
  "custo_divergente",
  "venda_invalida",
  "nome_invalido",
] as const;
export type ErroSepararPeca = (typeof ERROS_SEPARAR)[number] | "desconhecido";

export function codigoErroSeparar(mensagem: unknown): ErroSepararPeca {
  const m = /os_separar:([a-z_]+)/.exec(String(mensagem ?? ""));
  const codigo = m?.[1] as ErroSepararPeca | undefined;
  return codigo && (ERROS_SEPARAR as readonly string[]).includes(codigo) ? codigo : "desconhecido";
}

/** Linha que o diálogo manda para a função SQL. preco/custo = o que a tela viu (a função confere). */
export interface SeparacaoPeca {
  indice: number;
  chave: string;
  preco: number;
  custo: number;
  venda: number;
  /** Nome da peça digitado (já normalizado). Ausente = nome padrão da função SQL. */
  nome?: string;
}

/** Máximo de caracteres do nome da peça (a função SQL confere o mesmo). */
export const NOME_PECA_MAX = 80;

/** Sem quebra de linha/tab (viram espaço) e sem espaços nas pontas. */
export function normalizarNomePeca(texto: unknown): string {
  return String(texto ?? "").replace(/[\r\n\t]+/g, " ").trim();
}

/** Caracteres como o Postgres conta (char_length): emoji conta 1. */
const tamanhoNome = (nome: string): number => Array.from(nome).length;

/**
 * "Nome da peça" do diálogo: opcional. Vazio = nome padrão (nome: null).
 * Mais de 80 caracteres = erro.
 */
export function validarNomePeca(texto: unknown): { ok: true; nome: string | null } | { ok: false; erro: "longo" } {
  const nome = normalizarNomePeca(texto);
  if (!nome) return { ok: true, nome: null };
  if (tamanhoNome(nome) > NOME_PECA_MAX) return { ok: false, erro: "longo" };
  return { ok: true, nome };
}

/** Peça que veio de "Separar a peça" (avulsa e com a linha de origem): só ela pode ser renomeada na OS. */
export function pecaSeparadaRenomeavel(item: { id?: unknown; avulso?: unknown; separado_da_linha?: unknown } | null | undefined): boolean {
  return !!item && itemAvulsoOS(item) && typeof item.separado_da_linha === "string" && item.separado_da_linha !== "";
}

/**
 * Renomear a peça separada já na OS (antes de salvar). Vazio ou mais de 80:
 * erro e nada muda. Só mexe no item `id` se ele for peça separada; devolve
 * uma lista nova com o nome trocado.
 */
export function renomearPecaSeparada<P extends { id: string; nome: string; avulso?: boolean; separado_da_linha?: string }>(
  produtos: P[],
  id: string,
  texto: unknown,
): { ok: true; produtos: P[] } | { ok: false; erro: "vazio" | "longo" | "nao_renomeavel" } {
  const nome = normalizarNomePeca(texto);
  if (!nome) return { ok: false, erro: "vazio" };
  if (tamanhoNome(nome) > NOME_PECA_MAX) return { ok: false, erro: "longo" };
  const alvo = produtos.find((p) => p.id === id);
  if (!alvo || !pecaSeparadaRenomeavel(alvo)) return { ok: false, erro: "nao_renomeavel" };
  return { ok: true, produtos: produtos.map((p) => (p.id === id ? { ...p, nome } : p)) };
}

/**
 * Hint do cadastro da OS: alguma linha com custo de peça > 0 (sem repasse) e
 * nenhuma peça lançada como item separado em "Produtos e Peças".
 */
export function mostrarDicaSepararPeca(
  servicos: { peca_valor?: unknown; peca_repassada?: unknown }[],
  produtos: { tipo?: unknown }[],
): boolean {
  const temPecaNoServico = servicos.some((s) => s && s.peca_repassada !== true && num(s.peca_valor) > 0);
  if (!temPecaNoServico) return false;
  return !produtos.some((p) => p && p.tipo === "peca");
}
