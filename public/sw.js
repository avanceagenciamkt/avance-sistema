/* Recebe os avisos com o sistema fechado. Não guarda páginas: o sistema sempre mostra dados atuais. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let m = {};
  try {
    m = event.data.json();
  } catch {
    // Sem conteúdo legível: mostra o aviso genérico.
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(m.title || "AVANCE Sistema", {
        body: m.body || "Há uma novidade na sua loja.",
        icon: "/icones/app-192.png",
        badge: "/icones/aviso-96.png",
        tag: m.tag,
        renotify: Boolean(m.tag),
        requireInteraction: true,
        silent: false,
        vibrate: [300, 120, 300, 120, 500],
        data: { url: m.url || "/app" },
      });
      // Sistema aberto: a tela toca o som dela e se atualiza.
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of open) c.postMessage({ type: "aviso" });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/app", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const app = open.find((c) => new URL(c.url).pathname.startsWith("/app"));
      if (app) {
        try {
          await app.focus();
          await app.navigate(url.href);
          return;
        } catch {
          // Aba que este arquivo ainda não controla: abre outra.
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
