// Registro do service worker (src/sw.ts) e estado de "há versão nova".
//
// Regra: a página NUNCA recarrega sozinha. A versão nova fica esperando
// (waiting) até o usuário tocar em "Atualizar agora" (PWAUpdateBanner) ou até a
// próxima abertura do app do zero, quando o navegador ativa a versão sozinho.
// Diagnóstico e motivos: docs/atualizacao-app-pwa.md.
//
// Feito direto com navigator.serviceWorker, sem o registerSW do plugin: ele
// recarrega a página no controllerchange (inclusive em outras abas), e o
// workbox-window deixa de perceber uma segunda versão no mesmo carregamento.
//
// Rede de segurança do clique (decisões em recuperacaoAtualizacao.ts): se a
// versão nova não assumir em ESPERA_CONTROLE_MS, ou se a página voltar da
// recarga com a versão nova ainda esperando, desregistra o service
// worker, apaga os caches do app e recarrega. Só depois de um clique; não toca
// em localStorage, IndexedDB nem no login.

import { APP_BUILD_ID } from "@/lib/build";
import {
  CHAVE_CLIQUE,
  CHAVE_RECUPERACAO,
  ESPERA_CONTROLE_MS,
  decidirAoCarregar,
  decidirSemControle,
  ehRegistroDoApp,
  lerMarcadorClique,
  lerMomento,
} from "./recuperacaoAtualizacao";

const URL_SW = "/sw.js";
const VERIFICAR_A_CADA_MS = 60 * 60 * 1000;
const ADIAR_POR_MS = 60 * 60 * 1000;
// Desregistrar e apagar caches não podem segurar a recarga se o navegador travar.
const LIMITE_LIMPEZA_MS = 3000;

let registro: ServiceWorkerRegistration | null = null;
let pendente = false;
let adiadoAte = 0;
// O usuário tocou em "Atualizar agora" nesta página.
let aplicando = false;
// A página voltou da recarga de um clique: conferindo se a versão nova assumiu.
let retomando = false;
let recuperando = false;
let recarregando = false;
const ouvintes = new Set<() => void>();

const avisar = () => ouvintes.forEach((f) => f());

function marcarPendente() {
  if (pendente) return;
  pendente = true;
  console.log("[PWA] Nova versão disponível");
  avisar();
}

// sessionStorage pode falhar (cota, bloqueio): a rede de segurança só perde o marcador.
function lerSessao(chave: string) {
  try {
    return sessionStorage.getItem(chave);
  } catch {
    return null;
  }
}
function gravarSessao(chave: string, valor: string | null) {
  try {
    if (valor === null) sessionStorage.removeItem(chave);
    else sessionStorage.setItem(chave, valor);
  } catch {
    /* sem sessionStorage */
  }
}
const marcarClique = () => gravarSessao(CHAVE_CLIQUE, JSON.stringify({ de: APP_BUILD_ID, em: Date.now() }));

/** Para useSyncExternalStore. */
export function assinarAtualizacao(f: () => void) {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
}

/** Há versão nova e o usuário não pediu "Depois" na última hora. */
export function mostrarAvisoAtualizacao() {
  return pendente && Date.now() >= adiadoAte;
}

/** Depois do clique em "Atualizar agora", até a página recarregar. */
export function atualizacaoEmAndamento() {
  return aplicando || retomando;
}

export function adiarAtualizacao() {
  adiadoAte = Date.now() + ADIAR_POR_MS;
  avisar();
  window.setTimeout(avisar, ADIAR_POR_MS);
}

function recarregar() {
  if (recarregando) return;
  recarregando = true;
  window.location.reload();
}

/** Desregistra o service worker do app, apaga os caches do app e recarrega. */
async function recuperar(motivo: string) {
  if (recuperando) return;
  recuperando = true;
  gravarSessao(CHAVE_RECUPERACAO, String(Date.now()));
  // A próxima página confere se mudou de versão (e não recupera de novo: ver INTERVALO_RECUPERACAO_MS).
  marcarClique();
  console.warn(`[PWA] Recuperação (${motivo}): desregistrando o service worker e apagando os caches do app`);
  const limpeza = (async () => {
    const registros = await navigator.serviceWorker.getRegistrations();
    const doApp = registros.filter((r) =>
      ehRegistroDoApp(r.scope, window.location.origin, [r.active?.scriptURL, r.waiting?.scriptURL, r.installing?.scriptURL]),
    );
    const desregistrados = await Promise.all(doApp.map((r) => r.unregister().catch(() => false)));
    let caches_ = 0;
    if ("caches" in window) {
      const nomes = await caches.keys();
      await Promise.all(nomes.map((n) => caches.delete(n)));
      caches_ = nomes.length;
    }
    return `${desregistrados.filter(Boolean).length} registro(s) desfeito(s), ${caches_} cache(s) apagado(s)`;
  })();
  const resultado = await Promise.race([
    limpeza.catch((e) => `falhou: ${String(e)}`),
    new Promise<string>((ok) => window.setTimeout(() => ok("passou do limite de tempo"), LIMITE_LIMPEZA_MS)),
  ]);
  console.warn(`[PWA] Recuperação: ${resultado}; recarregando`);
  recarregar();
}

function semControleNoPrazo() {
  if (recarregando || recuperando) return;
  const decisao = decidirSemControle(lerMomento(lerSessao(CHAVE_RECUPERACAO)), Date.now());
  console.warn(`[PWA] A versão nova não assumiu em ${ESPERA_CONTROLE_MS / 1000} s (${decisao})`);
  if (decisao === "recuperar") void recuperar("versão nova não assumiu");
  else recarregar();
}

async function pedirVersaoNova() {
  let reg = registro;
  if (!reg?.waiting) {
    // O registro guardado pode não existir ainda (load atrasado) ou estar sem a versão:
    // pergunta de novo ao navegador antes de concluir que não há nada esperando.
    reg = (await navigator.serviceWorker.getRegistration("/").catch(() => undefined)) ?? reg;
  }
  const esperando = reg?.waiting;
  if (!esperando) {
    // Já ativada (por outra aba) ou arquivo do app que sumiu: basta recarregar.
    console.log("[PWA] Nenhuma versão esperando: recarregando");
    recarregar();
    return;
  }
  window.setTimeout(semControleNoPrazo, ESPERA_CONTROLE_MS);
  try {
    esperando.postMessage({ type: "SKIP_WAITING" });
    console.log("[PWA] SKIP_WAITING enviado");
  } catch (e) {
    console.warn("[PWA] Falha ao enviar SKIP_WAITING", e);
  }
}

/** "Atualizar agora": ativa a versão que está esperando e recarrega só esta página. */
export function aplicarAtualizacao() {
  if (aplicando) return;
  aplicando = true;
  avisar();
  marcarClique();
  console.log(`[PWA] Clique em "Atualizar agora" (versão ${APP_BUILD_ID})`);
  pedirVersaoNova().catch((e) => {
    console.warn("[PWA] Falha ao atualizar", e);
    recarregar();
  });
}

/** A página veio da recarga de um clique em "Atualizar agora"? Confere se a versão mudou. */
function conferirVoltaDoClique(reg: ServiceWorkerRegistration) {
  const clique = lerMarcadorClique(lerSessao(CHAVE_CLIQUE));
  if (!clique) return;
  gravarSessao(CHAVE_CLIQUE, null);
  const decisao = decidirAoCarregar({
    clique,
    buildAtual: APP_BUILD_ID,
    versaoEsperando: Boolean(reg.waiting && navigator.serviceWorker.controller),
    ultimaRecuperacao: lerMomento(lerSessao(CHAVE_RECUPERACAO)),
    agora: Date.now(),
  });
  if (decisao === "atualizou") console.log(`[PWA] Atualizado: ${clique.de} → ${APP_BUILD_ID}`);
  if (decisao === "recuperar") {
    void recuperar("recarregou e a versão nova continua esperando");
    return;
  }
  if (decisao === "desistir") {
    console.warn("[PWA] A versão nova continua esperando mesmo depois da recuperação; o aviso volta a aparecer");
  }
  retomando = false;
  avisar();
}

function procurarVersaoNova() {
  if (!registro || document.visibilityState !== "visible" || !navigator.onLine) return;
  registro.update().catch(() => {});
}

async function registrar() {
  const sw = navigator.serviceWorker;
  const reg = await sw.register(URL_SW, { scope: "/" });
  registro = reg;
  conferirVoltaDoClique(reg);

  // Só é atualização se já havia um SW controlando a página; na primeira
  // instalação o SW ativa direto, sem passar por waiting.
  const conferirEspera = () => {
    if (reg.waiting && sw.controller) marcarPendente();
  };
  conferirEspera();
  reg.addEventListener("updatefound", () => {
    const novo = reg.installing;
    novo?.addEventListener("statechange", () => {
      if (novo.state === "installed") conferirEspera();
    });
  });

  document.addEventListener("visibilitychange", procurarVersaoNova);
  window.setInterval(procurarVersaoNova, VERIFICAR_A_CADA_MS);
}

export function registrarServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;

  // Voltou da recarga de um clique: se o aviso aparecer antes de conferirVoltaDoClique
  // decidir (depois do load), o botão fica em "Atualizando…".
  retomando = lerMarcadorClique(lerSessao(CHAVE_CLIQUE)) !== null;

  let controlada = Boolean(sw.controller);
  sw.addEventListener("controllerchange", () => {
    if (aplicando) {
      if (recuperando) return; // a recuperação recarrega quando terminar de limpar
      console.log("[PWA] controllerchange: a versão nova assumiu; recarregando");
      recarregar();
      return;
    }
    // Versão nova ativada por outra aba: esta continua com o código antigo e
    // não recarrega; o aviso aparece e o botão só recarrega. Na primeira
    // instalação (clients.claim sem SW anterior) não há nada a avisar.
    if (controlada) marcarPendente();
    controlada = true;
  });

  // Arquivo do app que não carregou (ex.: apagado por uma publicação nova):
  // procura a versão nova na hora, para o aviso aparecer se ela existir.
  window.addEventListener("vite:preloadError", procurarVersaoNova);

  const iniciar = () => {
    registrar().catch((e) => {
      console.warn("[PWA] Falha ao registrar o service worker", e);
      retomando = false;
      avisar();
    });
  };
  if (document.readyState === "complete") iniciar();
  else window.addEventListener("load", iniciar, { once: true });
}
