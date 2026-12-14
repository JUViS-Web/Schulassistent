self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) {}
  const title = payload.title || "Untis Life";
  const options = {
    icon: "./assets/untis-life-apple-touch-icon.png?v=20261214-02",
    badge: "./assets/untis-life-apple-touch-icon.png?v=20261214-02",
    body: payload.body || "Es gibt neue Informationen für deinen Schultag.",
    tag: payload.tag || "untis-life-notification",
    data: { url: payload.url || "https://juvis-web.github.io/Schulassistent/" },
    renotify: true
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "./", self.location.href).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("navigate" in client) await client.navigate(target);
      if ("focus" in client) return client.focus();
    }
    return self.clients.openWindow(target);
  })());
});
