/**
 * Seções recolhíveis do cadastro de OS (OS simplificada e OS completa no
 * PWA): quais seções o usuário deixou recolhidas, guardado no aparelho
 * (localStorage), e os resumos de uma linha mostrados no cabeçalho quando a
 * seção está recolhida. Só visual: nada aqui toca no que a OS grava.
 *
 * Sem alias "@/" nem dependências: roda direto no node:test.
 */

export type TelaOS = "simplificada" | "completa";

/** Seções que têm o botão em cada tela ("Dados do Cliente" fica sempre aberta). */
export const SECOES_RECOLHIVEIS: Record<TelaOS, readonly string[]> = {
  simplificada: ["origem", "dispositivo", "servico", "checklist", "servicos", "produtos", "financeiro"],
  completa: ["origem", "dispositivo", "servico", "checklist", "servicosProdutos", "resumo"],
};

export const chaveSecoesRecolhidas = (tela: TelaOS) => `mecapp:os-secoes-recolhidas:${tela}`;

/** Armazenamento mínimo (localStorage ou um falso nos testes). */
export interface ArmazenamentoSecoes {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
}

/** localStorage do navegador; null se não existir ou estiver bloqueado (acessar pode lançar). */
export function armazenamentoPadrao(): ArmazenamentoSecoes | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Seções recolhidas guardadas. Qualquer falha (bloqueado, JSON inválido) = nenhuma. */
export function lerSecoesRecolhidas(
  tela: TelaOS,
  armazenamento: ArmazenamentoSecoes | null = armazenamentoPadrao(),
): string[] {
  if (!armazenamento) return [];
  try {
    const bruto = armazenamento.getItem(chaveSecoesRecolhidas(tela));
    if (!bruto) return [];
    const lista: unknown = JSON.parse(bruto);
    if (!Array.isArray(lista)) return [];
    const validas = SECOES_RECOLHIVEIS[tela];
    return [...new Set(lista.filter((id): id is string => typeof id === "string" && validas.includes(id)))];
  } catch {
    return [];
  }
}

/** Grava as seções recolhidas; falha calada (cota cheia, modo privado, bloqueado). */
export function gravarSecoesRecolhidas(
  tela: TelaOS,
  ids: Iterable<string>,
  armazenamento: ArmazenamentoSecoes | null = armazenamentoPadrao(),
): void {
  if (!armazenamento) return;
  try {
    const validas = SECOES_RECOLHIVEIS[tela];
    const lista = [...new Set(ids)].filter((id) => validas.includes(id));
    armazenamento.setItem(chaveSecoesRecolhidas(tela), JSON.stringify(lista));
  } catch {
    // sem lembrar: a tela funciona igual
  }
}

/** "Marca Modelo" com o que estiver preenchido; vazio = sem resumo. */
export function resumoDispositivo(marca: string | null | undefined, modelo: string | null | undefined): string {
  return [marca, modelo].map((v) => (v ?? "").trim()).filter(Boolean).join(" ");
}

/** Itens marcados no checklist de entrada (só os true contam). */
export function contarItensChecklist(entrada: Record<string, unknown> | null | undefined): number {
  if (!entrada) return 0;
  return Object.values(entrada).filter((v) => v === true).length;
}

/** Primeira linha de um texto livre (ex.: defeito relatado), sem espaços nas pontas. */
export function primeiraLinha(texto: string | null | undefined): string {
  return (texto ?? "").trim().split(/\r?\n/)[0].trim();
}

/** Rótulo do canal de origem como aparece no seletor; desconhecido = o próprio valor. */
const ROTULOS_ORIGEM: Record<string, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  google: "Google",
  facebook: "Facebook",
  youtube: "YouTube",
  chatgpt_ads: "ChatGPT Ads",
  indicacao: "Indicação",
  outro: "Outro",
};

export function rotuloOrigemCliente(origem: string | null | undefined): string {
  const valor = (origem ?? "").trim();
  return ROTULOS_ORIGEM[valor] ?? valor;
}
