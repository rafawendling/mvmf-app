/* Service worker do MVMF: só recebe e mostra as notificações (não guarda páginas em cache) */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { m = { corpo: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(m.titulo || "MVMF", {
    body: m.corpo || "", icon: "/icone-192.png", badge: "/icone-192.png", data: { url: m.url || "/" }, tag: m.tipo || undefined, renotify: !!m.tipo,
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const alvo = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const abas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of abas) if (c.url.startsWith(self.location.origin)) {
      await c.focus();
      try { return await c.navigate(alvo); } catch (_) { return c.postMessage({ abrir: alvo }); }
    }
    return self.clients.openWindow(alvo);
  })());
});
