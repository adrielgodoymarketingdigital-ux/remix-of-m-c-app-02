// Decisões do "Atualizar agora" (lógica pura, sem navegador; testes em
// scripts/testes-pwa-atualizacao/). Quem aplica é src/lib/pwa/atualizacaoApp.ts.
//
// Fluxo do clique: SKIP_WAITING → a versão nova assume (controllerchange) → recarrega.
// Rede de segurança: se a versão nova não assumir em ESPERA_CONTROLE_MS, ou se a
// página voltar da recarga com a versão nova ainda esperando, "recupera":
// desregistra o service worker, apaga os caches do app e recarrega. Só existe
// depois de um clique do usuário (nunca recarrega sozinho) e roda no máximo uma
// vez a cada INTERVALO_RECUPERACAO_MS por aba (marcador no sessionStorage).

/** Quanto esperar a versão nova assumir depois do clique. */
export const ESPERA_CONTROLE_MS = 4000;
/** Depois de uma recuperação, a próxima só depois disto (evita laço de recargas). */
export const INTERVALO_RECUPERACAO_MS = 10 * 60 * 1000;
/** O marcador do clique só vale para a recarga que ele mesmo causou. */
export const VALIDADE_CLIQUE_MS = 2 * 60 * 1000;

/** sessionStorage: clique em "Atualizar agora" ({ de: build, em: ms }). */
export const CHAVE_CLIQUE = "mec-pwa-atualizando";
/** sessionStorage: momento (ms) da última recuperação nesta aba. */
export const CHAVE_RECUPERACAO = "mec-pwa-recuperacao";

export interface MarcadorClique {
  de: string;
  em: number;
}

export function lerMarcadorClique(texto: string | null): MarcadorClique | null {
  if (!texto) return null;
  try {
    const m = JSON.parse(texto) as Partial<MarcadorClique>;
    return typeof m.de === "string" && typeof m.em === "number" ? { de: m.de, em: m.em } : null;
  } catch {
    return null;
  }
}

export function lerMomento(texto: string | null): number | null {
  const n = Number(texto);
  return texto && Number.isFinite(n) && n > 0 ? n : null;
}

/** Pode desregistrar/limpar agora? Não se já fez isso há menos de INTERVALO_RECUPERACAO_MS. */
export function podeRecuperar(ultimaRecuperacao: number | null, agora: number): boolean {
  return ultimaRecuperacao === null || agora - ultimaRecuperacao >= INTERVALO_RECUPERACAO_MS || agora < ultimaRecuperacao;
}

/** O clique pediu a versão nova e ela não assumiu no prazo: recupera (ou só recarrega, se já recuperou há pouco). */
export function decidirSemControle(ultimaRecuperacao: number | null, agora: number): "recuperar" | "recarregar" {
  return podeRecuperar(ultimaRecuperacao, agora) ? "recuperar" : "recarregar";
}

export type DecisaoAoCarregar =
  /** Não veio de um clique (ou o marcador venceu), ou mesma versão sem nada esperando: segue normal. */
  | "nada"
  /** Nada esperando e a versão mudou: o clique deu certo. */
  | "atualizou"
  /** Recarregou e a versão nova continua esperando (não assumiu): recupera. */
  | "recuperar"
  /** Idem, mas já recuperou há pouco: desiste e mostra o aviso de novo (sem laço). */
  | "desistir";

/**
 * Ao abrir a página: veio da recarga de um clique em "Atualizar agora"?
 * `versaoEsperando`: há versão nova esperando (waiting) com esta página controlada.
 *
 * O critério de falha é "ainda há versão esperando", não "o build não mudou": o
 * index.html vem sempre da rede (sw.ts), então a página recarregada já roda o
 * código novo mesmo quando o service worker novo não assumiu (medido no teste
 * de reprodução: build novo na tela, SW novo ainda em waiting, aviso de volta).
 */
export function decidirAoCarregar(p: {
  clique: MarcadorClique | null;
  buildAtual: string;
  versaoEsperando: boolean;
  ultimaRecuperacao: number | null;
  agora: number;
}): DecisaoAoCarregar {
  const { clique, buildAtual, versaoEsperando, ultimaRecuperacao, agora } = p;
  if (!clique || agora - clique.em > VALIDADE_CLIQUE_MS || agora < clique.em) return "nada";
  if (versaoEsperando) return podeRecuperar(ultimaRecuperacao, agora) ? "recuperar" : "desistir";
  return clique.de !== buildAtual ? "atualizou" : "nada";
}

/** Só o registro do app (escopo raiz, /sw.js); o do OneSignal (/push/onesignal/) fica. */
export function ehRegistroDoApp(escopo: string, origem: string, urlsScript: (string | null | undefined)[]): boolean {
  if (escopo !== `${origem}/`) return false;
  const urls = urlsScript.filter((u): u is string => Boolean(u));
  return urls.length === 0 || urls.some((u) => new URL(u).pathname === "/sw.js");
}
