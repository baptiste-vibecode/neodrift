// Configuration de Vite : assemblage et optimisation des fichiers du jeu.
import { defineConfig } from 'vite';

export default defineConfig({
  // Chemins relatifs : le jeu marche aussi bien à la racine d'un domaine que dans un sous-dossier
  base: './',
  // version des fichiers 3D : change à chaque build, pour que le jeu installé (cache du service
  // worker) récupère tout de suite les nouveaux modèles au lieu de réafficher les anciens
  define: { __ASSET_VERSION__: JSON.stringify(Date.now().toString(36)) },
  server: {
    port: 5173,
    host: true,
    // En local, /api est renvoyé vers `npm run api` (Cloudflare Pages Functions + D1 locale).
    // Si ce serveur n'est pas lancé, le jeu passe simplement en mode hors ligne.
    proxy: {
      // salons multijoueur (WebSocket) : npm run multi. Avant « /api » : la première règle qui correspond gagne.
      '/api/multi': { target: 'ws://127.0.0.1:8790', ws: true, changeOrigin: true },
      '/api': {
        target: 'http://127.0.0.1:8788',
        changeOrigin: true,
        configure(proxy) {
          proxy.on('error', (_err, _req, res) => {
            if (res && !res.headersSent && typeof res.writeHead === 'function') {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'offline', message: 'Classement indisponible : le serveur local n’est pas lancé (npm run api).' }));
            }
          });
        },
      },
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    // Rapier embarque son moteur WebAssembly (≈ 2 Mo compressés en base64) : c'est attendu
    chunkSizeWarningLimit: 4500,
    sourcemap: false,
  },
});
