// Offline cache for the app shell and libraries. Bump VERSION on every update.
const VERSION = "mero-v2.3.2";
const SHELL = ["./", "index.html", "app.js", "config.js", "tpl.js", "jszip.min.js", "manifest.webmanifest",
  "icon-192.png", "icon-512.png", "maskable-512.png", "apple-touch-icon.png"];
const FB = "https://www.gstatic.com/firebasejs/10.14.1/";
const LIBS = [FB + "firebase-app.js", FB + "firebase-auth.js", FB + "firebase-firestore.js"];
self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })));
    await c.addAll(LIBS);
    self.skipWaiting();
  })());
});
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
const cacheable = u => u.origin === location.origin || u.hostname === "www.gstatic.com" || u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const u = new URL(req.url); if (!cacheable(u)) return; // Firestore/Auth traffic goes straight to network
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(req, { ignoreSearch: u.origin === location.origin });
    if (hit && u.hostname !== location.hostname) return hit; // versioned libs & fonts never change
    const net = fetch(req).then(async r => { if (r && (r.ok || r.type === "opaque")) await c.put(req, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const r = await net; if (r) return r;
    if (req.mode === "navigate") return (await c.match("index.html")) || Response.error();
    return Response.error();
  })());
});
