// Hors ligne : l'appli s'ouvre sans réseau (dans la voiture). Version à changer à chaque mise à jour des fichiers.
const CACHE = "mez-mobile-v4";
const FILES = ["./", "index.html", "app.js", "proto.js", "alerts.js", "layout.js", "manifest.webmanifest", "icon.svg", "logo-mez.png",
  "fonts/Inter-Regular.woff2", "fonts/Inter-Medium.woff2", "fonts/Inter-SemiBold.woff2"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));
