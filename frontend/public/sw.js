const version = "queueswap-static-v2";
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(version)
      .then((c) =>
        c.addAll([
          "/offline.html",
          "/retry.js",
          "/manifest.webmanifest",
          "/icon192.png",
          "/icon512.png",
        ]),
      ),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("queueswap-static-") && key !== version)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("message", (e) => {
  if (e.data === "activate") self.skipWaiting();
});
self.addEventListener("fetch", (e) => {
  const r = e.request,
    u = new URL(r.url);
  if (
    r.method !== "GET" ||
    u.origin !== location.origin ||
    u.pathname.startsWith("/api") ||
    u.pathname.startsWith("/socket.io")
  )
    return;
  if (r.mode === "navigate") {
    e.respondWith(fetch(r).catch(() => caches.match("/offline.html")));
    return;
  }
  if (
    !/^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(u.pathname) &&
    ![
      "/retry.js",
      "/manifest.webmanifest",
      "/icon192.png",
      "/icon512.png",
    ].includes(u.pathname)
  )
    return;
  e.respondWith(
    (async () => {
      const c = await caches.open(version),
        hit = await c.match(r);
      if (hit) return hit;
      const response = await fetch(r);
      if (response.ok && !response.redirected) await c.put(r, response.clone());
      return response;
    })(),
  );
});
