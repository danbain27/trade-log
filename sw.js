// 설치한 뒤 인터넷 없이도 열리게 앱 파일만 담아 둔다. 기록은 여기에 담지 않는다.
const CACHE = 'trade-log-16f5aa5253ff';
const FILES = ["./","app.js","engine.js","extra.js","icon-180.png","icon-192.png","icon-512.png","ingest.js","manifest.webmanifest","parse.js","sample.js","signals.js","store.js","styles.css"];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('trade-log-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((w) => (w.length ? w[0].focus() : self.clients.openWindow('./#signals'))));
});
