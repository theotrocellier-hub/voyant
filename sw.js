// Réseau d'abord (toujours la dernière version), cache en secours pour marcher sans connexion dans un parking souterrain.
const CACHE = 'voyant-v18';
const FICHIERS = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/obd.js', 'js/codes.js', 'js/demo.js', 'js/marques.js', 'js/options.js',
  'js/calculateurs.js', 'js/anim3d.js', 'js/garage.js', 'js/valise.js', 'js/kline.js', 'js/essai.js', 'js/occasion.js', 'js/direct.js', 'js/j1939.js', 'data/codes-en.json', 'data/calculateurs.json', 'manifest.webmanifest', 'icons/icone.svg', 'icons/icone-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const copie = () => caches.match(e.request, { ignoreSearch: true });
  const reseau = fetch(e.request).then(r => {
    if (r.ok){ const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)).catch(() => {}); }
    return r;
  });
  reseau.catch(() => {});
  // réseau très faible (une barre, sous-sol) : au bout de 3,5 s on sert la copie gardée plutôt que de faire attendre
  const lent = new Promise(ok => setTimeout(ok, 3500)).then(copie).then(c => c || reseau);
  e.respondWith(Promise.race([reseau, lent]).catch(() => copie().then(c => c || Response.error())));
});
