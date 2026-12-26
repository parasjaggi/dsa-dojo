// Dojo's offline cache. The world's models, textures, sky and engine files are big and change only with a new
// version, so after the first visit they come straight from this cache and the world opens almost at once.
// The page itself and its scripts always try the network first, so updates show up as soon as they are online.
// The cache is named after the version in the page's register call (sw.js?v=N); a new N installs a fresh cache
// and deletes the old one, so a release never mixes old and new files.
const VERSION = new URL(self.location).searchParams.get('v') || '0', CACHE = 'dojo-' + VERSION;
const HEAVY = /\.(glb|jpg|jpeg|png|webp|hdr|wasm|ktx2)$/i;
self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dojo-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== self.location.origin) return;
  if (HEAVY.test(url.pathname) || url.pathname.includes('/assets/vendor/')) {   // cache first
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok && res.status === 200) c.put(req, res.clone()); return res; }))));
    return;
  }
  // network first for the page and its own scripts, with the cached copy when offline
  e.respondWith(fetch(req).then(res => { if (res.ok && res.status === 200) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; }).catch(() => caches.match(req)));
});
