// Forma — עבודה גם בלי אינטרנט
const CACHE = 'forma-v62';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.json', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/geo.js', 'js/kernel.js', 'js/scene.js', 'js/draw.js', 'js/ops.js', 'js/icons.js', 'js/store.js', 'js/version.js', 'js/constraints.js', 'js/solver.js', 'js/step.js', 'js/viz.js', 'js/materials.js',
  'lib/three.module.min.js', 'lib/manifold.js', 'lib/manifold.wasm', 'lib/addons/LineSegments2.js', 'lib/addons/LineSegmentsGeometry.js', 'lib/addons/LineMaterial.js', 'lib/addons/RoomEnvironment.js',
  'js/scan.js', 'js/sheet.js', 'fonts/metrics.json', 'fonts/formasans.ttf', 'fonts/formagothic.ttf', 'fonts/mogli-logo.jpg', 'lib/addons/loaders/GLTFLoader.js', 'lib/addons/loaders/OBJLoader.js', 'lib/addons/loaders/PLYLoader.js', 'lib/addons/utils/BufferGeometryUtils.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k.startsWith('forma')).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).pathname.endsWith('version.json')) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
