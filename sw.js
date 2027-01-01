// Dojo's offline cache. The world's models, textures, sky and engine files are big, so after the first visit they
// come straight from this cache and the world opens almost at once.
// The page itself and its scripts always try the network first, so updates show up as soon as they are online.
// The big files live in one cache that outlasts releases (dojo-heavy). A new version (sw.js?v=N in the page's register
// call) does not throw them away: the first time a big file is needed under a new version, the server is asked whether
// it changed (a reply of a few hundred bytes when it has not), and only a file that did change is downloaded again.
// Before, every release deleted the whole cache and the next visit downloaded all ~57 MB again.
const VERSION = new URL(self.location).searchParams.get('v') || '0';
const CACHE = 'dojo-' + VERSION, HEAVY = 'dojo-heavy', CHECKED = 'dojo-checked-' + VERSION;
const BIG = /\.(glb|jpg|jpeg|png|webp|hdr|wasm|ktx2)$/i;
const isBig = url => BIG.test(url.pathname) || url.pathname.includes('/assets/vendor/');
self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil((async () => {
  const keep = new Set([CACHE, HEAVY, CHECKED]), heavy = await caches.open(HEAVY);
  for (const k of await caches.keys()) {
    if (!k.startsWith('dojo-') || keep.has(k)) continue;
    // an older release's cache: its big files move into the lasting cache (to be checked, not downloaded again)
    if (!k.startsWith('dojo-checked-')) { const old = await caches.open(k); for (const req of await old.keys()) { if (!isBig(new URL(req.url)) || await heavy.match(req)) continue; const res = await old.match(req); if (res) await heavy.put(req, res); } }
    await caches.delete(k);
  }
  await self.clients.claim();
})()); });
async function big(req) {
  const heavy = await caches.open(HEAVY), checked = await caches.open(CHECKED), hit = await heavy.match(req);
  const mark = () => checked.put(req.url, new Response('')).catch(() => {});
  if (hit) {
    if (await checked.match(req.url)) return hit;   // already checked under this version
    const h = {}, tag = hit.headers.get('ETag'), mod = hit.headers.get('Last-Modified');
    if (tag) h['If-None-Match'] = tag; if (mod) h['If-Modified-Since'] = mod;
    if (!tag && !mod) { mark(); return hit; }
    try {
      const res = await fetch(req.url, { headers: h, cache: 'no-store' });
      if (res.status === 304) { mark(); return hit; }
      if (res.ok && res.status === 200) { await heavy.put(req, res.clone()); mark(); return res; }
    } catch (e) {}
    return hit;   // offline or the server could not say: the copy we have
  }
  const res = await fetch(req);
  if (res.ok && res.status === 200) { await heavy.put(req, res.clone()); mark(); }
  return res;
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== self.location.origin) return;
  if (isBig(url)) { e.respondWith(big(req).catch(() => fetch(req))); return; }
  // network first for the page and its own scripts, with the cached copy when offline
  e.respondWith(fetch(req).then(res => { if (res.ok && res.status === 200) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; }).catch(() => caches.match(req)));
});
