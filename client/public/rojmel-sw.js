// Rojmel service worker: keeps the app shell so the book opens with no network. API calls are never cached (entries are queued by the app).
const V = 'rojmel-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(V).then((c) => c.add('/rojmel')).catch(() => {})); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (r.mode === 'navigate') { e.respondWith(fetch(r).then((x) => { const c = x.clone(); caches.open(V).then((k) => k.put('/rojmel', c)); return x; }).catch(() => caches.match('/rojmel'))); return; }
  if (u.pathname.startsWith('/assets/')) e.respondWith(caches.match(r).then((h) => h || fetch(r).then((x) => { const c = x.clone(); caches.open(V).then((k) => k.put(r, c)); return x; })));
});
