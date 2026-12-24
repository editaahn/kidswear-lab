self.addEventListener("install", (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (
    e.request.mode !== "navigate" ||
    new URL(e.request.url).origin !== self.location.origin
  )
    return;
  e.respondWith(
    fetch(e.request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>꼬마핏</title><body style="padding:12%;background:#fffdf8;color:#332e2b;font-family:system-ui"><h1>꼬마핏</h1><p>오프라인 상태입니다. 연결 후 최신 행사를 확인해 주세요.</p><a style="color:#73478b" href="/">다시 연결</a></body></html>',
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        ),
    ),
  );
});
self.addEventListener("push", (event) => {
  const { id, title, body } = event.data.json();
  if (/^[a-f0-9-]{36}$/.test(id))
    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: "/192.png",
        tag: id,
        data: id,
      }),
    );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    fetch("/api/v1/events/" + encodeURIComponent(event.notification.data), {cache: "no-store"})
      .then(res => res.ok ? res.json() : null)
      .then(deal => self.clients.openWindow(deal?.url?.startsWith("https://") ? deal.url : "/"))
      .catch(() => self.clients.openWindow("/")),
  );
});
