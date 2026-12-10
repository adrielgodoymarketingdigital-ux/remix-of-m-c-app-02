// Detecta se o MécApp está aberto dentro do app Android da Google Play (TWA).
// Não usa display-mode: standalone, que também vale para o PWA instalado pelo navegador.
// Ainda não é usada por nenhum componente.

/** Chave do localStorage que guarda a marca de "aberto pelo app Android". */
export const CHAVE_ORIGEM_APP = "mec_origem_app";
/** Valor do parâmetro ?origem= que o app Android põe na URL de abertura. */
export const ORIGEM_TWA = "twa";

function lerMarca(): string | null {
  try {
    return window.localStorage.getItem(CHAVE_ORIGEM_APP);
  } catch {
    return null;
  }
}

function gravarMarca(): void {
  try {
    window.localStorage.setItem(CHAVE_ORIGEM_APP, ORIGEM_TWA);
  } catch {
    // localStorage bloqueado: vale só para esta página
  }
}

/**
 * true quando o app roda dentro do TWA:
 * 1. a URL tem ?origem=twa (a marca é gravada para valer nas próximas navegações);
 * 2. a marca já está gravada; ou
 * 3. document.referrer começa com "android-app://".
 */
export function estaNoAppAndroid(): boolean {
  if (typeof window === "undefined") return false;

  let origem: string | null = null;
  try {
    origem = new URLSearchParams(window.location?.search ?? "").get("origem");
  } catch {
    origem = null;
  }
  if (origem === ORIGEM_TWA) {
    gravarMarca();
    return true;
  }

  if (lerMarca() === ORIGEM_TWA) return true;

  const referrer = typeof document !== "undefined" ? document.referrer ?? "" : "";
  return referrer.startsWith("android-app://");
}
