const CACHE = 'hour-lab-1.8.3';
const files = ['./', './index.html', './style.css', './core.js', './app.js', './report.js', './report-view.js',
  './vendor/pdf-lib.min.js', './vendor/fontkit.umd.min.js', './vendor/NotoSansJP-Regular.ttf', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(files.map(path => new Request(new URL(path, self.registration.scope), {cache:'reload'})));
  // Use the new cache on the next navigation without reloading an open form.
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(key => key.startsWith('hour-lab-') && key !== CACHE).map(key => caches.delete(key))))));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !files.some(path => new URL(path, self.registration.scope).href === event.request.url)) return;
  event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request)).then(cached => cached || fetch(event.request)));
});
