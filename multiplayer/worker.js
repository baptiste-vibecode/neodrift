// Worker du multijoueur de NeoDrift : héberge les salons (classe Room).
// En production, il n'a pas d'adresse publique : le site y accède par /api/multi
// (functions/api/multi/[[path]].js). En local : npm run multi (port 8790).

import { routeToRoom } from './route.js';

export { Room } from './room.js';

export default {
  fetch(request, env) {
    return routeToRoom(request, env.ROOMS);
  },
};
