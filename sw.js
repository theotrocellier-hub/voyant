// Réseau d'abord (toujours la dernière version), cache en secours pour marcher sans connexion dans un parking souterrain.
const CACHE = 'voyant-v16';
const FICHIERS = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/obd.js', 'js/codes.js', 'js/demo.js', 'js/marques.js', 'js/options.js',
  'js/calculateurs.js', 'js/anim3d.js', 'js/garage.js', 'js/valise.js', 'js/kline.js', 'js/essai.js', 'js/occasion.js', 'js/direct.js', 'data/codes-en.json', 'data/calculateurs.json', 'manifest.webmanifest', 'icons/icone.svg', 'icons/icone-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok){ const copie = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copie)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
