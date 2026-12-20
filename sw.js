/* The app no longer caches anything. This removes the old offline worker from browsers that installed it.
   Keep the file: deleting it can leave the old worker running. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('psc-')).map(k => caches.delete(k))))
    .then(() => self.registration.unregister()));
});
