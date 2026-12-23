// Retired. This used to keep an offline copy, but on Android the installed app could hang on its
// splash screen when reopened soon after closing: the worker answered and the page never started.
// This version only removes itself, for devices that still have the old one.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Other apps share this github.io origin, so only our own caches go.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('velour-') || k === 'log-velour').map((k) => caches.delete(k))))
      .then(() => self.registration.unregister()),
  );
});
