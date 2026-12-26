// Appli disponible sans réseau. VERSION est mise à jour par « npm run stamp ».
const VERSION = 'aeedf6c386';
const SHELL = `seance-${VERSION}`;
const FILES = [
  './', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/core.js', 'js/icons.js', 'js/library.js', 'js/store.js', 'js/theme.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/anton-latin-400-normal.woff2', 'fonts/anton-latin-ext-400-normal.woff2',
  'fonts/montserrat-latin-500-normal.woff2', 'fonts/montserrat-latin-700-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// Les autres applis de la même adresse (Tracé) ont leurs propres caches : on ne touche qu'aux nôtres.
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('seance-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Un fichier absent du cache y est remis dès qu'il y a du réseau : l'appli se répare si une autre a vidé les caches.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const key = e.request.mode === 'navigate' ? './' : e.request;
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) await cache.put(key, res.clone());
    return res;
  })());
});
