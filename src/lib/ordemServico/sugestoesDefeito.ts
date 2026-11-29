// Sugestões de defeito (chips) no campo "Defeito Relatado" da criação/edição de OS.
// Funções puras, sem React e sem alias @/ (testadas com deno em scripts/testes-os-sugestoes-defeito/).
//
// As sugestões só ajudam a preencher o texto: o que vai para o banco continua sendo
// ordens_servico.defeito_relatado, como sempre. Padrões ficam no código (abaixo +
// i18n servicos.sugestoesDefeito.padrao.<chave>); as próprias da loja e as padrão
// ocultas ficam na tabela os_defeitos_sugeridos (uma linha por sugestão própria ou
// por padrão oculto).

/** Chaves estáveis das sugestões padrão, na ordem em que aparecem. Não renomear: a chave oculta fica gravada no banco. */
export const CHAVES_SUGESTOES_PADRAO = [
  "troca_tela",
  "tela_quebrada",
  "touch_nao_responde",
  "manchas_tela",
  "bateria_danificada",
  "bateria_viciada",
  "nao_liga",
  "nao_carrega",
  "sem_audio",
  "microfone",
  "camera",
  "sem_sinal",
  "wifi_bluetooth",
  "molhou",
  "travando_lento",
  "botao",
] as const;

export type ChaveSugestaoPadrao = (typeof CHAVES_SUGESTOES_PADRAO)[number];

/** Texto da sugestão própria: 3 a 80 caracteres (o banco tem o mesmo CHECK). */
export const SUGESTAO_MIN = 3;
export const SUGESTAO_MAX = 80;
/** Máximo de sugestões próprias por loja (só o app confere). */
export const MAX_SUGESTOES_PROPRIAS = 50;
/**
 * Limite para o chip acrescentar texto ao campo. O campo defeito_relatado não tem
 * limite no banco nem maxLength na tela; este teto vale só para o clique no chip
 * (digitar continua livre, como antes).
 */
export const LIMITE_TEXTO_DEFEITO = 1000;
/** Chips visíveis antes de "Ver todas". */
export const CHIPS_INICIAIS = 8;
/** Acima disto, a lista expandida ganha campo de busca. */
export const BUSCA_A_PARTIR_DE = 13;

const SEPARADOR = /([,;\n])/;
const SEPARADORES = /[,;\n]/;

/** Minúscula, sem acento e com espaços colapsados — para comparar, nunca para exibir. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Texto como será gravado: sem espaços nas pontas e sem espaços repetidos. */
export function limparTexto(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

/** Itens do campo (separados por vírgula, ponto e vírgula ou quebra de linha), já normalizados, sem vazios. */
export function itensDoTexto(texto: string): string[] {
  return texto.split(SEPARADORES).map(normalizar).filter((s) => s.length > 0);
}

/** true quando o item aparece no campo como item INTEIRO ("tela" não casa com "Troca de tela"). */
export function itemPresente(texto: string, item: string): boolean {
  const alvo = normalizar(item);
  if (!alvo) return false;
  return itensDoTexto(texto).includes(alvo);
}

/** Acrescenta o item no fim: campo vazio vira o item; senão ", item". Não duplica. */
export function acrescentarItem(texto: string, item: string): string {
  const novo = limparTexto(item);
  if (!novo || itemPresente(texto, novo)) return texto;
  const base = texto.replace(/[\s,;]+$/, "");
  return base ? `${base}, ${novo}` : novo;
}

/** Remove o item (todas as ocorrências como item inteiro). O resto do texto fica como o usuário digitou. */
export function removerItem(texto: string, item: string): string {
  const alvo = normalizar(item);
  if (!alvo || !itemPresente(texto, item)) return texto;
  const partes = texto.split(SEPARADOR);
  const entradas: { texto: string; sep: string; pos: number }[] = [];
  for (let i = 0; i < partes.length; i += 2) entradas.push({ texto: partes[i], sep: partes[i + 1] ?? "", pos: i / 2 });
  const ficam = entradas.filter((e) => normalizar(e.texto) !== alvo && e.texto.trim() !== "");
  if (ficam.length === 0) return "";
  // Item que ficou colado num separador que antes não era o dele: "a; X\nb" − X = "a; b".
  for (let i = 1; i < ficam.length; i++) {
    const anterior = ficam[i - 1];
    if (ficam[i].pos !== anterior.pos + 1 && anterior.sep !== "\n" && !/^\s/.test(ficam[i].texto)) {
      ficam[i] = { ...ficam[i], texto: ` ${ficam[i].texto}` };
    }
  }
  ficam[0] = { ...ficam[0], texto: ficam[0].texto.trimStart() };
  const ultima = ficam.length - 1;
  ficam[ultima] = { ...ficam[ultima], texto: ficam[ultima].texto.trimEnd(), sep: "" };
  return ficam.map((e) => e.texto + e.sep).join("");
}

export type ResultadoAlternar =
  | { acao: "acrescentado"; texto: string }
  | { acao: "removido"; texto: string }
  | { acao: "limite"; texto: string };

/** Clique no chip: tira se já está no campo; senão acrescenta, se couber no limite. */
export function alternarItem(texto: string, item: string, limite = LIMITE_TEXTO_DEFEITO): ResultadoAlternar {
  if (itemPresente(texto, item)) return { acao: "removido", texto: removerItem(texto, item) };
  const novo = acrescentarItem(texto, item);
  if (novo.length > limite) return { acao: "limite", texto };
  return { acao: "acrescentado", texto: novo };
}

// ---------------------------------------------------------------------------
// Lista de chips: padrão + próprias + ocultas
// ---------------------------------------------------------------------------

export interface SugestaoPropria {
  id: string;
  texto: string;
  created_at: string;
}

export interface SugestaoPadraoTexto {
  chave: string;
  texto: string;
}

export interface ChipSugestao {
  /** "p:<id>" (própria) ou "d:<chave>" (padrão) — estável para key do React. */
  id: string;
  texto: string;
  tipo: "propria" | "padrao";
}

/** Próprias primeiro (mais recentes antes), depois as padrão visíveis, sem repetir texto. */
export function mesclarSugestoes(
  padroes: readonly SugestaoPadraoTexto[],
  proprias: readonly SugestaoPropria[],
  ocultas: readonly string[],
): ChipSugestao[] {
  const vistos = new Set<string>();
  const saida: ChipSugestao[] = [];
  const ordenadas = [...proprias].sort((a, b) =>
    a.created_at === b.created_at ? (a.id < b.id ? 1 : -1) : a.created_at < b.created_at ? 1 : -1,
  );
  for (const p of ordenadas) {
    const n = normalizar(p.texto);
    if (!n || vistos.has(n)) continue;
    vistos.add(n);
    saida.push({ id: `p:${p.id}`, texto: limparTexto(p.texto), tipo: "propria" });
  }
  const escondidas = new Set(ocultas);
  for (const d of padroes) {
    if (escondidas.has(d.chave)) continue;
    const n = normalizar(d.texto);
    if (!n || vistos.has(n)) continue;
    vistos.add(n);
    saida.push({ id: `d:${d.chave}`, texto: d.texto, tipo: "padrao" });
  }
  return saida;
}

/** Filtro da busca da lista expandida (sem acento/maiúscula, por pedaço). */
export function filtrarChips(chips: readonly ChipSugestao[], busca: string): ChipSugestao[] {
  const b = normalizar(busca);
  if (!b) return [...chips];
  return chips.filter((c) => normalizar(c.texto).includes(b));
}

export type MotivoInvalida = "curta" | "longa" | "separador" | "duplicada" | "limite";
export type ResultadoValidacao = { ok: true; texto: string } | { ok: false; motivo: MotivoInvalida };

/**
 * Nova sugestão própria (ou edição de uma). `existentes` = textos de TODAS as
 * sugestões (próprias e padrão, inclusive as ocultas); na edição, sem a própria
 * que está sendo editada. Vírgula, ponto e vírgula e quebra de linha não entram:
 * são os separadores do campo e quebrariam o "clicar de novo tira".
 */
export function validarSugestao(
  texto: string,
  existentes: readonly string[],
  quantidadeProprias: number,
  editando = false,
): ResultadoValidacao {
  const limpo = limparTexto(texto);
  if (SEPARADORES.test(texto.trim())) return { ok: false, motivo: "separador" };
  if (limpo.length < SUGESTAO_MIN) return { ok: false, motivo: "curta" };
  if (limpo.length > SUGESTAO_MAX) return { ok: false, motivo: "longa" };
  const n = normalizar(limpo);
  if (existentes.some((e) => normalizar(e) === n)) return { ok: false, motivo: "duplicada" };
  if (!editando && quantidadeProprias >= MAX_SUGESTOES_PROPRIAS) return { ok: false, motivo: "limite" };
  return { ok: true, texto: limpo };
}

// ---------------------------------------------------------------------------
// Leitura da tabela os_defeitos_sugeridos
// ---------------------------------------------------------------------------

interface ErroPostgrest {
  code?: string | null;
  message?: string | null;
}

/** Tabela inexistente (front publicado antes da migration): PGRST205 / 42P01. */
export function ehTabelaAusente(erro: ErroPostgrest | null | undefined): boolean {
  if (!erro) return false;
  if (erro.code === "PGRST205" || erro.code === "42P01") return true;
  const msg = erro.message ?? "";
  return msg.includes("os_defeitos_sugeridos") && (msg.includes("schema cache") || msg.includes("does not exist"));
}

export interface LinhaSugestao {
  id?: unknown;
  texto?: unknown;
  padrao_chave?: unknown;
  created_at?: unknown;
}

export interface LeituraSugestoes {
  proprias: SugestaoPropria[];
  ocultas: string[];
  /** false quando a tabela ainda não existe no banco. */
  tabelaDisponivel: boolean;
  /** true quando a leitura falhou por outro motivo (rede, permissão): só padrão, sem gerenciar. */
  falhou: boolean;
}

export const LEITURA_VAZIA: LeituraSugestoes = { proprias: [], ocultas: [], tabelaDisponivel: true, falhou: false };

/** Interpreta a resposta do select. Nunca lança: erro vira "só as padrão". */
export function interpretarLeitura(
  linhas: readonly LinhaSugestao[] | null | undefined,
  erro: ErroPostgrest | null | undefined,
): LeituraSugestoes {
  if (erro) return { proprias: [], ocultas: [], tabelaDisponivel: !ehTabelaAusente(erro), falhou: true };
  const proprias: SugestaoPropria[] = [];
  const ocultas: string[] = [];
  for (const l of linhas ?? []) {
    if (typeof l.padrao_chave === "string" && l.padrao_chave) ocultas.push(l.padrao_chave);
    else if (typeof l.texto === "string" && typeof l.id === "string" && limparTexto(l.texto)) {
      proprias.push({ id: l.id, texto: l.texto, created_at: typeof l.created_at === "string" ? l.created_at : "" });
    }
  }
  return { proprias, ocultas, tabelaDisponivel: true, falhou: false };
}
