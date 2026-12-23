// Offline support. Always tries the network first, so updates appear as soon as you are online.
const CACHE = 'velour-v22';
const FILES = [
  './', 'style.css?v=22', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  ...['ride', 'app', 'intervals', 'progress', 'sim', 'view3d', 'speech', 'history', 'control', 'ftp', 'workouts', 'power', 'markings', 'scenery', 'heart', 'cardio', 'backup', 'field', 'sound', 'plan', 'training', 'update']
    .map((name) => `${name}.js?v=22`),
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Other apps share this github.io origin, so only our own old caches go.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('velour-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok && !new URL(request.url).searchParams.has('update')) { // update checks are not worth keeping
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit ?? Response.error())),
  );
});
