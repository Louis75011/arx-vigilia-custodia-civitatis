/*
 * Service worker d'Arx Vigilia : Custodia Civitatis.
 * Coquille locale mise en cache à l'installation ; pour la page et tous les fichiers, le réseau d'abord
 * (une nouvelle version apparaît aussitôt), le cache seulement hors ligne. Pour forcer une mise à jour, changer VERSION.
 */
const VERSION = 'v1.0.0';
const CACHE = `arx-vigilia-${VERSION}`;
const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'js/socle.js',
  'js/donnees.js',
  'js/moteur.js',
  'js/entrees.js',
  'js/rendu.js',
  'js/interface.js',
  'js/jeu.js',
  'js/extras.js',
  'manifest.webmanifest',
  'icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('index.html', copy)); return res; })
        .catch(() => caches.match('index.html'))
    );
    return;
  }
  event.respondWith(
    fetch(req)
      .then((res) => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req))
  );
});
