// Offline support.
// App files: network first (revalidated with the server, skipping the browser's HTTP cache, so updates show
// on the next open), falling back to the cache when offline.
// The AI library from the CDN is versioned, so it's cache first, in a cache of its own that an app update keeps
// (v4.1: before, every update threw it away with the old app files, so the AI runtime, ~20 MB, downloaded again).
// (Model files are cached by transformers.js itself, in 'transformers-cache', which this never touches.)
const CACHE = 'mini-painter-v100';
const CDN = 'mini-painter-cdn';
const SHELL = ['./', 'index.html', 'style.css', 'js/app.js', 'js/render.js', 'js/namer.js', 'js/colsplit.js', 'js/edgefx.js', 'js/symbols.js', 'js/store.js', 'js/paints.js', 'js/paints-tap.js', 'js/sam-worker.js', 'js/depth-worker.js',
  'manifest.webmanifest', 'icon.svg', 'LICENSE', 'THIRD_PARTY_NOTICES.md'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== CDN && k.startsWith('mini-painter-')).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const r = await fetch(e.request, { cache: 'no-cache' });
        if (r.ok) c.put(e.request, r.clone());
        return r;
      } catch (err) {
        return (await c.match(e.request, { ignoreSearch: true })) || Response.error();
      }
    })());
  } else if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.open(CDN).then(async c => {
      const hit = await c.match(e.request) || await (await caches.open(CACHE)).match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
  }
});
