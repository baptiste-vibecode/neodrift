// Outils purs sur les tracés de course (utilisés par le jeu ET par le serveur du classement).
// Un tracé de course peut enchaîner plusieurs routes (ex. : rue du village → voie rapide → col).

import { COL_TRACK } from './tracks/col.js';
import { LAC_TRACK } from './tracks/lac.js';
import { NEIGE_TRACK, AUTOMNE_TRACK, REVE_TRACK } from './tracks/stages.js';

export const TRACKS = { col: COL_TRACK, lac: LAC_TRACK, neige: NEIGE_TRACK, automne: AUTOMNE_TRACK, reve: REVE_TRACK };

function nearestIndex(road, [x, z]) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < road.xs.length; i++) {
    const d = (road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Construit le parcours d'une course en mettant bout à bout les routes de `track.segments`.
 * Le résultat a la même forme qu'une route (xs, zs, ys, s, length, closed) et s'utilise avec pointAt().
 * @param {object} track
 * @param {Array} roads  routes échantillonnées (avec ou sans altitudes `ys`)
 */
export function buildRoute(track, roads) {
  const xs = [];
  const zs = [];
  const ys = [];
  const widths = [];
  let hasY = true;
  for (const seg of track.segments) {
    const road = roads.find((r) => r.id === seg.road);
    if (!road.ys) hasY = false;
    const n = road.xs.length;
    const iA = seg.from ? nearestIndex(road, seg.from) : 0;
    const iB = seg.to ? nearestIndex(road, seg.to) : road.closed ? (iA - 1 + n) % n : n - 1;
    let step = iB >= iA ? 1 : -1;
    let count = Math.abs(iB - iA);
    if (road.closed) {
      const fwd = (iB - iA + n) % n;
      const back = (iA - iB + n) % n;
      if (seg.reverse ? back < fwd || fwd === 0 : fwd <= back || fwd === n - 1) {
        step = 1;
        count = fwd;
      } else {
        step = -1;
        count = back;
      }
    }
    for (let k = 0; k <= count; k++) {
      const i = (((iA + k * step) % n) + n) % n;
      const L = xs.length;
      if (L && Math.hypot(road.xs[i] - xs[L - 1], road.zs[i] - zs[L - 1]) < 0.8) continue;
      xs.push(road.xs[i]);
      zs.push(road.zs[i]);
      ys.push(road.ys ? road.ys[i] : 0);
      widths.push(road.width);
    }
  }
  const n = xs.length;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  let length = s[n - 1];
  if (track.closed) length += Math.hypot(xs[0] - xs[n - 1], zs[0] - zs[n - 1]);
  return {
    id: track.id,
    xs: Float64Array.from(xs),
    zs: Float64Array.from(zs),
    ys: hasY ? Float64Array.from(ys) : null,
    widths,
    s,
    length,
    closed: track.closed,
  };
}

/** Largeur de chaussée du parcours à l'abscisse `dist`. */
export function routeWidthAt(route, dist) {
  let lo = 0;
  let hi = route.s.length - 1;
  const d = route.closed ? ((dist % route.length) + route.length) % route.length : dist;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (route.s[mid] <= d) lo = mid;
    else hi = mid;
  }
  return route.widths[lo];
}

/**
 * Liste ordonnée des portes à franchir pendant toute la course.
 * Chaque porte : { s (abscisse sur le parcours), lap, kind: 'checkpoint' | 'lap' | 'finish', distance }
 * `distance` est la distance à parcourir depuis la ligne de départ jusqu'à cette porte.
 * @param {object} track
 * @param {number} routeLength  longueur du parcours (nécessaire pour un circuit)
 */
export function buildGates(track, routeLength) {
  const gates = [];
  if (!track.closed) {
    for (const s of track.checkpoints) gates.push({ s, lap: 1, kind: 'checkpoint', distance: s - track.start });
    gates.push({ s: track.finish, lap: 1, kind: 'finish', distance: track.finish - track.start });
    return gates;
  }
  const rel = (s) => (((s - track.start) % routeLength) + routeLength) % routeLength;
  for (let lap = 1; lap <= track.laps; lap++) {
    const base = (lap - 1) * routeLength;
    for (const s of track.checkpoints) gates.push({ s, lap, kind: 'checkpoint', distance: base + rel(s) });
    gates.push({ s: track.start, lap, kind: lap === track.laps ? 'finish' : 'lap', distance: lap * routeLength });
  }
  return gates;
}

/**
 * Vérifie la cohérence des temps de passage (anti-triche côté serveur et côté client) :
 * temps croissants, aucun tronçon plus rapide que la vitesse maximale possible,
 * dernier temps de passage = temps final.
 * @returns {string|null} la raison du refus, ou null si tout est cohérent
 */
export function validateSplits(gates, splits, timeMs, maxSpeed) {
  if (!Array.isArray(splits) || splits.length !== gates.length) return 'nombre de temps de passage incorrect';
  let prevT = 0;
  let prevD = 0;
  for (let i = 0; i < gates.length; i++) {
    const t = splits[i];
    if (!Number.isFinite(t) || t <= prevT) return 'temps de passage non croissants';
    const minMs = ((gates[i].distance - prevD) / maxSpeed) * 1000;
    if (t - prevT < minMs) return 'tronçon impossible à cette vitesse';
    prevT = t;
    prevD = gates[i].distance;
  }
  if (Math.abs(splits[splits.length - 1] - timeMs) > 2) return 'temps final incohérent';
  return null;
}
