// /api/multi/room/<CODE> : connexion WebSocket à un salon multijoueur.
// Le salon vit dans le Worker « neodrift-multi » (multiplayer/), relié par la liaison ROOMS
// déclarée dans wrangler.toml.

import { routeToRoom } from '../../../multiplayer/route.js';

export function onRequest({ request, env }) {
  return routeToRoom(request, env.ROOMS);
}
