const CACHE = 'qso-shell-v29';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './fonts/manrope-latin.woff2', './fonts/geistmono-latin.woff2', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-180.png', './icons/qr.svg', './css/app.css', './css/look.css',
  './js/zxing.min.js', './js/store.js', './js/seed.js', './js/auth.js', './js/stock.js', './js/checks.js',
  './js/today.js', './js/me.js', './js/office.js', './js/office2.js', './js/app.js', './js/look.js'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network-first so updates arrive when online; cache fallback so the app opens during load-shedding.
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(r, copy));
    return res;
  }).catch(() => caches.match(r).then(m => m || caches.match('./index.html'))));
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.openWindow('./')); });
