// Aiguillage vers un salon multijoueur : /…/room/<CODE> (connexion WebSocket).
// Partagé par le Worker du multijoueur (multiplayer/worker.js) et par la fonction Pages
// functions/api/multi/[[path]].js, qui relie le site au Worker en production.
// Fichier pur : aucune dépendance au navigateur ni à Cloudflare.

export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{4}$/; // sans I, O, 0 ni 1 (faciles à confondre)

function fail(status, message) {
  return new Response(JSON.stringify({ error: message }), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

/** Le site du jeu (production, aperçus, ou en local) : les autres pages ne peuvent pas ouvrir de salon. */
function allowedOrigin(origin) {
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname;
    return host === 'neodrift.pages.dev' || host.endsWith('.neodrift.pages.dev') || host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

/** Transmet la demande de connexion au salon (un Durable Object par code). */
export function routeToRoom(request, rooms) {
  if (!rooms) return fail(503, 'Multijoueur non configuré.');
  const url = new URL(request.url);
  const m = url.pathname.match(/\/room\/([^/]+)$/);
  const code = m ? m[1].toUpperCase() : '';
  if (!ROOM_CODE.test(code)) return fail(400, 'Code de salon invalide.');
  if (request.headers.get('Upgrade') !== 'websocket') return fail(426, 'Connexion WebSocket attendue.');
  if (!allowedOrigin(request.headers.get('Origin'))) return fail(403, 'Origine refusée.');
  return rooms.get(rooms.idFromName(code)).fetch(request);
}
