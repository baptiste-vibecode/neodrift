// Service worker de NeoDrift : le jeu s'installe sur l'écran d'accueil et se lance même avec un
// mauvais réseau. La page est demandée au réseau d'abord (pour recevoir les mises à jour), le reste
// (code, modèles 3D, sons, icônes) est servi depuis le cache puis rafraîchi en arrière-plan.
// Le classement et le multijoueur (/api) ne passent jamais par le cache.

const SHELL = 'neodrift-shell-v1';
const ASSETS = 'neodrift-assets-v1';
const MAX_ASSETS = 80;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(['./', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim() {
  const cache = await caches.open(ASSETS);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ASSETS; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // page : réseau d'abord, cache si hors ligne
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(SHELL).then((c) => c.put('./', res.clone()));
          return res;
        })
        .catch(() => caches.match('./', { cacheName: SHELL })),
    );
    return;
  }

  // fichiers du jeu : cache d'abord (les noms des fichiers de code changent à chaque version)
  event.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(ASSETS).then((c) => c.put(req, copy).then(trim));
          }
          return res;
        })
        .catch(() => hit);
      // fichiers à nom fixe (modèles, sons) : rafraîchis en arrière-plan
      if (hit && !url.pathname.includes('/assets/')) event.waitUntil(net.catch(() => {}));
      return hit || net;
    }),
  );
});
