/* Offline cache. Bump VERSION when files change; keep ?v= in FILES equal to the HTML script/link tags. */
const VERSION = 'psc-v27';
const FILES = ['./', 'index.html', 'forex.html', 'css/styles.css?v=26', 'js/common.js?v=26', 'js/crypto.js?v=26',
  'js/forex.js?v=26', 'js/instruments.js?v=26', 'js/rates.js?v=26', 'manifest.json', 'icons/icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network-first for same-origin files (fresh updates), cache fallback offline. Rate API is not cached here.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request)));
});
