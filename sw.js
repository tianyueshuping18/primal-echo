// 离线缓存：静态资源优先走缓存，index.html 走网络优先以便拿到新版本
const VERSION = 'pe-cache-v2';
const CORE = [
  './', './index.html',
  './js/main.js', './js/world.js', './js/combat.js', './js/ui.js', './js/state.js',
  './js/data.js', './js/gacha.js', './js/story.js', './js/story2.js', './js/story3.js',
  './js/chapters.js', './js/audio.js', './js/util.js', './js/three-view.js',
  './assets/portraits/lin.svg', './assets/portraits/lan.svg', './assets/portraits/sun.svg',
  './assets/portraits/yan.svg', './assets/portraits/ji.svg', './assets/portraits/you.svg',
  './assets/portraits/zhi.svg', './assets/portraits/ying.svg', './assets/portraits/chi.svg',
  './assets/portraits/mu.svg', './assets/portraits/jing.svg', './assets/portraits/tai.svg',
  './assets/logo.svg',
];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE).catch(()=>{})));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
    const cs = await self.clients.matchAll({ includeUncontrolled: true });
    cs.forEach(c => c.postMessage({ type: 'sw-updated', version: VERSION }));
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin !== location.origin) return;
  const isDoc = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html');
  const isCode = url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('manifest.webmanifest');
  if(isDoc || isCode){
    e.respondWith((async () => {
      try{
        const fresh = await fetch(req);
        const cache = await caches.open(VERSION);
        cache.put(req, fresh.clone());
        return fresh;
      }catch(err){
        const cached = await caches.match(req);
        return cached || caches.match('./index.html');
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const cached = await caches.match(req);
    if(cached) return cached;
    try{
      const fresh = await fetch(req);
      const cache = await caches.open(VERSION);
      cache.put(req, fresh.clone());
      return fresh;
    }catch(err){
      return cached || Response.error();
    }
  })());
});
