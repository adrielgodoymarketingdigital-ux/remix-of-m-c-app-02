/// <reference lib="webworker" />

import { precacheAndRoute, cleanupOutdatedCaches } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst, NetworkFirst, NetworkOnly } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{
    url: string;
    revision: string | null;
  }>;
};

// O SW responde a skipWaiting() enviado pelo cliente (src/lib/pwa/atualizacaoApp.ts).
// Isso só é chamado quando o usuário toca em "Atualizar agora" (PWAUpdateBanner).
self.addEventListener('install', (event) => {
  console.log('[SW] Nova versão instalada - aguardando sinal do cliente para ativar');
  // Não chama skipWaiting() automaticamente — espera o cliente decidir o momento certo
});

// Rede de segurança do "Atualizar agora" que roda AQUI, na versão nova que espera:
// é o único código novo que a página com o aviso antigo executa (ela só manda
// SKIP_WAITING e recarrega em 4 s). Se esta versão continuar esperando 3 s depois
// do pedido, desregistra o service worker e apaga os caches do app; a recarga da
// página vem então do servidor, já com o app novo. Só acontece depois do clique;
// não toca em localStorage, IndexedDB nem no login.
const ESPERA_ATIVACAO_MS = 3000;

async function conferirAtivacao(eu: ServiceWorker) {
  await new Promise((ok) => setTimeout(ok, ESPERA_ATIVACAO_MS));
  if (eu.state !== 'installed') return; // ativou (ou foi substituída): nada a fazer
  console.warn('[SW] [PWA] A versão nova não ativou em 3 s: desregistrando e apagando os caches do app');
  await self.registration.unregister().catch(() => false);
  const nomes = await caches.keys().catch(() => [] as string[]);
  await Promise.all(nomes.map((n) => caches.delete(n).catch(() => false)));
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    console.log('[SW] Recebido SKIP_WAITING - ativando nova versão');
    self.skipWaiting();
    // self.serviceWorker = este worker (navegadores sem a API ficam sem a rede de segurança).
    // Sem event.waitUntil: segurar o evento atrasa a ativação até ele terminar
    // (medido no Chromium: recarga em 4,1 s em vez de 1,2 s). O worker fica vivo
    // ~30 s depois do último evento, então o timer de 3 s roda.
    const eu = (self as { serviceWorker?: ServiceWorker }).serviceWorker;
    if (eu?.state === 'installed') void conferirAtivacao(eu);
  }
});

self.addEventListener('activate', (event) => {
  console.log('[SW] Service Worker ativado');
  event.waitUntil(self.clients.claim());
});

// Precache (gerenciado pelo vite-plugin-pwa)
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// index.html sempre da rede — garante que o browser receba o HTML mais recente após deploy
registerRoute(
  ({ request, url }) =>
    request.mode === 'navigate' || (request.destination === 'document' && url.origin === self.location.origin),
  new NetworkOnly()
);

// Assets JS/CSS: NetworkFirst garante que após deploy o browser sempre receba o bundle mais recente.
// Cache serve de fallback se offline. Hash no nome garante que nova versão = nova URL = sem conflito.
registerRoute(
  ({ request, url }) =>
    url.origin === self.location.origin &&
    (request.destination === "script" || request.destination === "style"),
  new NetworkFirst({
    cacheName: "app-assets-cache",
    networkTimeoutSeconds: 5,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === "https://fonts.googleapis.com",
  new CacheFirst({
    cacheName: "google-fonts-cache",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === "https://fonts.gstatic.com",
  new CacheFirst({
    cacheName: "gstatic-fonts-cache",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
);

// Não cachear requisições autenticadas
registerRoute(
  ({ request }) => request.headers.has("Authorization"),
  new NetworkOnly()
);

// Não cachear requisições do backend (dados dinâmicos)
registerRoute(
  ({ url }) => url.hostname.endsWith("supabase.co"),
  new NetworkOnly()
);

// Push Notifications
self.addEventListener("push", (event) => {
  let data: any = null;

  try {
    data = event.data ? event.data.json() : null;
  } catch {
    try {
      data = event.data ? { body: event.data.text() } : null;
    } catch {
      data = null;
    }
  }

  const title = data?.title ?? "Méc";
  const body = data?.body ?? "Você recebeu uma nova notificação.";
  const icon = data?.icon ?? "/pwa-192x192.png";
  const badge = data?.badge ?? "/pwa-192x192.png";
  const url = data?.data?.url ?? data?.url ?? "/dashboard";

  const notificationId = data?.notification_id ?? data?.data?.notification_id ?? null;
  const sound = data?.sound ?? data?.data?.sound ?? "default";
  const isSilent = sound === "silent";
  const isCustomSound = sound !== "default" && sound !== "silent";

  event.waitUntil(
    (async () => {
      // Quando há som customizado, tenta tocar via cliente aberto (SW não consegue tocar áudio direto).
      // Se nenhum cliente estiver aberto, cai no som padrão do sistema.
      let playedCustom = false;
      if (isCustomSound) {
        const allClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const client of allClients) {
          try {
            client.postMessage({ type: "PLAY_NOTIFICATION_SOUND", sound });
            playedCustom = true;
          } catch {}
        }
      }

      // Se tocou som customizado, mostra notificação SILENCIOSA (evita som duplicado do sistema)
      const shouldSilence = isSilent || playedCustom;

      await self.registration.showNotification(title, {
        body,
        icon,
        badge,
        data: { url, notification_id: notificationId, sound },
        silent: shouldSilence,
        // @ts-ignore - vibrate is supported on Android but not in TS types
        vibrate: isSilent ? [] : [200, 100, 200],
      } as NotificationOptions);
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const notifData = event.notification.data as any;
  let url = notifData?.url || "/dashboard";
  const notificationId = notifData?.notification_id;
  if (notificationId) {
    const separator = url.includes("?") ? "&" : "?";
    url = `${url}${separator}notification_id=${notificationId}`;
  }

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      // Reaproveita aba aberta se possível
      for (const client of allClients) {
        if ("focus" in client) {
          await client.focus();
          client.navigate(url);
          return;
        }
      }

      await self.clients.openWindow(url);
    })()
  );
});
