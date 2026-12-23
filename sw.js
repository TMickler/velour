// Offline support. Always tries the network first, so updates appear as soon as you are online.
const CACHE = 'velour-v24';
const FILES = [
  './', 'style.css?v=24', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  ...['ride', 'app', 'intervals', 'progress', 'sim', 'view3d', 'speech', 'history', 'control', 'ftp', 'workouts', 'power', 'markings', 'scenery', 'heart', 'cardio', 'backup', 'field', 'sound', 'plan', 'training', 'update', 'launches']
    .map((name) => `${name}.js?v=24`),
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

// How long to wait for the network before opening the saved copy instead. Without a limit,
// a connection that stalls (as can happen when the app is reopened) leaves it on the splash screen.
const WAIT_MS = 3000;

// The worker's half of the launch log (see index.html): each time the page itself is asked for.
const LOG_CACHE = 'log-velour'; // not named velour-…, so new versions keep it
let logging = Promise.resolve();
function note(entry) {
  logging = logging.then(async () => {
    const cache = await caches.open(LOG_CACHE);
    const saved = await cache.match('launch-log');
    const all = (saved ? await saved.json() : []).filter((e) => e.at !== entry.at);
    await cache.put('launch-log', new Response(JSON.stringify([...all, entry].slice(-15))));
  }).catch(() => {});
  return logging;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const network = fetch(request, { cache: 'no-cache' }).then((response) => {
    if (response.ok && !new URL(request.url).searchParams.has('update')) { // update checks are not worth keeping
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  });
  network.catch(() => {}); // a late failure after the saved copy was used is fine
  let from = 'saved copy';
  const answer = (async () => {
    // A file named with its version never changes, so a saved copy of it is as good as the network's.
    if (new URL(request.url).searchParams.has('v')) {
      const saved = await caches.match(request);
      if (saved) return saved;
    }
    try {
      const first = await Promise.race([network, new Promise((resolve) => setTimeout(resolve, WAIT_MS, null))]);
      if (first) {
        from = 'network';
        return first;
      }
    } catch {
      // offline: use the saved copy
    }
    const saved = await caches.match(request);
    from = saved ? 'saved copy' : 'network, late';
    return saved ?? network.catch(() => Response.error()); // nothing saved: keep waiting for the network
  })();
  event.respondWith(answer);
  if (request.mode === 'navigate') {
    const entry = { at: Date.now() };
    event.waitUntil(note(entry));
    event.waitUntil(answer.then(() => note({ ...entry, from, ms: Date.now() - entry.at }), () => {}));
  }
});
