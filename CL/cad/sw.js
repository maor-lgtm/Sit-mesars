// Service worker: עבודה גם בלי אינטרנט
const CACHE = 'padcad-v30';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.json', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/util.js', 'js/model.js', 'js/sketch.js', 'js/solver.js', 'js/sketcher.js', 'js/view.js', 'js/i18n.js', 'js/icons.js', 'js/lib-lines.js', 'js/dimgeom.js', 'js/export.js', 'js/swmacro.js', 'js/importers.js', 'js/direct.js', 'js/version.js',
  'lib/three.module.min.js', 'lib/manifold.js', 'lib/manifold.wasm', 'lib/addons/LineSegments2.js', 'lib/addons/LineSegmentsGeometry.js', 'lib/addons/LineMaterial.js', 'lib/addons/BufferGeometryUtils.js', 'lib/addons/RoomEnvironment.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k.startsWith('padcad')).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).pathname.endsWith('version.json')) return; // תמיד מהרשת
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
