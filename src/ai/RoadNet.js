// Réseau routier vu par l'IA : voies de circulation (on roule à droite) et embranchements.
// Les routes viennent du tracé de la map (xs, zs, ys, s par route). Deux routes sont reliées là où
// l'extrémité de l'une touche l'autre (carrefours en T, raccords bout à bout).

import { pointAt } from '../world/roadData.js';

/** Vitesse de croisière par type de route (m/s). */
const CRUISE = { highway: 25, road: 18, col: 13, street: 10.5 };

export class RoadNet {
  constructor(roads) {
    this.roads = roads.map((r, i) => ({ ...r, i, kind: r.def.kind, cruise: CRUISE[r.def.kind] ?? 15, lane: r.width * 0.26 }));
    this.links = [];
    for (const a of this.roads) {
      if (a.closed) continue;
      for (const end of ['start', 'end']) {
        const sa = end === 'start' ? 0 : a.s[a.s.length - 1];
        const p = pointAt(a, sa);
        for (const b of this.roads) {
          if (b === a) continue;
          const j = nearestIndex(b, p.x, p.z);
          const d = Math.hypot(b.xs[j] - p.x, b.zs[j] - p.z);
          if (d < (a.width + b.width) / 2 + 12) this.links.push({ a: a.i, end, sa, b: b.i, sb: b.s[j] });
        }
      }
    }
    // tirages pondérés par la longueur (pour faire apparaître la circulation partout)
    this.totalLength = this.roads.reduce((t, r) => t + r.length, 0);
  }

  end(road) {
    return road.closed ? road.length : road.s[road.s.length - 1];
  }

  /** Point d'une route (abscisse ramenée dans la route). */
  at(road, s) {
    return pointAt(road, s);
  }

  /** Point de la voie de droite pour un sens de circulation (dir = ±1). */
  lanePoint(road, dir, s, out = {}) {
    const p = pointAt(road, s);
    const tx = p.dx * dir;
    const tz = p.dz * dir;
    out.x = p.x - tz * road.lane;
    out.z = p.z + tx * road.lane;
    out.y = p.y;
    out.dx = tx;
    out.dz = tz;
    return out;
  }

  /** Abscisse du point de la route le plus proche de (x, z), cherché autour de sGuess. */
  project(road, x, z, sGuess, window = 24) {
    const n = road.xs.length;
    const i0 = indexAt(road, sGuess);
    const span = Math.ceil(window / 2); // points tous les ~2 m
    let best = i0;
    let bd = Infinity;
    for (let k = -span; k <= span; k++) {
      let i = i0 + k;
      if (road.closed) i = ((i % n) + n) % n;
      else if (i < 0 || i >= n) continue;
      const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    // affine sur le segment suivant
    const j = road.closed ? (best + 1) % n : Math.min(best + 1, n - 1);
    const sx = road.xs[j] - road.xs[best];
    const sz = road.zs[j] - road.zs[best];
    const l2 = sx * sx + sz * sz || 1;
    const t = Math.max(0, Math.min(1, ((x - road.xs[best]) * sx + (z - road.zs[best]) * sz) / l2));
    let s = road.s[best] + t * Math.sqrt(l2);
    // garde la continuité autour du point de départ d'une boucle
    if (road.closed) {
      const L = road.length;
      while (s - sGuess > L / 2) s -= L;
      while (sGuess - s > L / 2) s += L;
    }
    return { s, dist: Math.sqrt(bd) };
  }

  /**
   * Choix possibles en arrivant au bout d'une route ouverte, ou en passant devant un embranchement.
   * Renvoie des { road, dir, s } (point d'entrée sur la nouvelle route).
   */
  exitsAtEnd(road, dir) {
    const end = dir > 0 ? 'end' : 'start';
    const out = [];
    for (const l of this.links) {
      if (l.a !== road.i || l.end !== end) continue;
      const b = this.roads[l.b];
      const len = this.end(b);
      if (b.closed || l.sb < len - 12) out.push({ road: b, dir: 1, s: l.sb });
      if (b.closed || l.sb > 12) out.push({ road: b, dir: -1, s: l.sb });
    }
    return out;
  }

  /** Embranchements situés sur une route entre s0 et s1 (dans le sens de circulation). */
  branchesBetween(road, dir, s0, s1) {
    const out = [];
    const L = road.closed ? road.length : Infinity;
    for (const l of this.links) {
      if (l.b !== road.i) continue;
      let sb = l.sb;
      // sur une boucle, ramène l'embranchement juste devant
      if (road.closed) {
        while (dir > 0 && sb < s0) sb += L;
        while (dir < 0 && sb > s0) sb -= L;
      }
      const ahead = dir > 0 ? sb > s0 && sb <= s1 : sb < s0 && sb >= s1;
      if (!ahead) continue;
      const a = this.roads[l.a];
      out.push({ at: sb, road: a, dir: l.end === 'start' ? 1 : -1, s: l.sa, link: l });
    }
    return out;
  }

  /** Point au hasard sur une voie, tiré proportionnellement à la longueur des routes. */
  randomLane(rand = Math.random) {
    let k = rand() * this.totalLength;
    for (const r of this.roads) {
      if (k < r.length) {
        const dir = rand() < 0.5 ? 1 : -1;
        return { road: r, dir, s: Math.max(15, Math.min(this.end(r) - 15, k)) };
      }
      k -= r.length;
    }
    const r = this.roads[0];
    return { road: r, dir: 1, s: 0 };
  }
}

function indexAt(road, s) {
  const n = road.xs.length;
  let d = s;
  if (road.closed) d = ((d % road.length) + road.length) % road.length;
  let lo = 0;
  let hi = n - 1;
  if (d >= road.s[n - 1]) return n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (road.s[mid] <= d) lo = mid;
    else hi = mid;
  }
  return lo;
}

function nearestIndex(road, x, z) {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < road.xs.length; i++) {
    const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
