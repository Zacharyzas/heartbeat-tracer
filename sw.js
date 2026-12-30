// Offline support. The build fills in the version and file list (see vite.config.ts).
// Only the app's own files are kept. Nothing about the person using it ever passes through here.
const PREFIX = 'heartbeat-tracer-';
const CACHE = PREFIX + "c1545c338b5f";
const FILES = ["assets/anybody-latin-standard-normal-CHqbGEEr.woff2","assets/index-D3ZOKkfC.js","assets/index-DSeiMwL1.css","assets/instrument-sans-latin-wght-normal-BbzFLZTg.woff2","icon-192.png","icon-512.png","icon.svg","index.html","manifest.webmanifest","mediapipe/vision_wasm_internal.js","mediapipe/vision_wasm_internal.wasm","models/face_landmarker.task"];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // "no-cache" asks the server whether each file changed, so an update never mixes old and new files.
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Other projects on the same github.io address have caches too: leave those alone.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(request.mode === 'navigate' ? page(request) : asset(request));
});

/** The page itself: newest version when online, saved version when offline or on a very slow connection. */
async function page(request) {
  const saved = await caches.match('index.html', { cacheName: CACHE });
  if (!saved) return fetch(request);
  const late = new Promise((resolve) => setTimeout(() => resolve(saved.clone()), 3000));
  return Promise.race([fetch(request).then((r) => (r.ok ? r : saved.clone())).catch(() => saved.clone()), late]);
}

/** Everything else: saved copy first, which also makes repeat visits start faster. */
async function asset(request) {
  return (await caches.match(request, { cacheName: CACHE, ignoreSearch: true })) ?? fetch(request);
}
