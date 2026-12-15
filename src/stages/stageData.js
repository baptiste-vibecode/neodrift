// Données d'un monde de course (relief, route, surfaces), sans rendu : même forme que les données
// de la map libre (buildWorldData), pour réutiliser routes, minicarte, physique et requêtes.
// Module pur : appelé par le jeu, le bot de course et les scripts de vérification.

import { catmullRom } from '../world/roadData.js';
import {
  SURFACE,
  buildRoadIndex,
  smoothArray,
  clampStep,
  segmentQuery,
  heightAt,
  normalAt,
  surfaceAt,
  nearestRoad,
  ROAD_FLAT_EXTRA,
  ROAD_BLEND,
} from '../world/heightmap.js';
import { fbm, smoothstep, lerp } from '../utils/math.js';
import { STAGES, riverX } from './stageDefs.js';

const CELL = 5;
const cache = new Map();

/** Données d'un monde (calculées une fois puis gardées). */
export function getStageData(id) {
  if (!cache.has(id)) cache.set(id, buildStageData(STAGES[id]));
  return cache.get(id);
}

/** Route du monde seule (sans relief) : suffisant pour les portes de course côté serveur. */
export function stageRoadPath(def) {
  const { cx, cz } = { cx: def.center.x, cz: def.center.z };
  const pts = catmullRom(def.road.points, false, 2);
  const n = pts.length;
  const xs = new Float64Array(n);
  const zs = new Float64Array(n);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = pts[i][0] + cx;
    zs[i] = pts[i][1] + cz;
    if (i > 0) s[i] = s[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
  return { id: def.road.id, def: def.road, xs, zs, s, length: s[n - 1], closed: false, width: def.road.width };
}

export function buildStageData(def) {
  const cx = def.center.x;
  const cz = def.center.z;
  const half = def.half;
  const N = Math.round((half * 2) / CELL);
  const S = N + 1;
  const natural = (x, z) => def.relief(x - cx, z - cz, def.seed);
  const water = def.water ? def.water.level : -1e9;

  // 1) Route : tracé puis profil d'altitude (ponts au-dessus de l'eau ou du vide)
  const road = stageRoadPath(def);
  const n = road.xs.length;
  const h = new Float64Array(n);
  const bridge = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    h[i] = natural(road.xs[i], road.zs[i]);
    if (h[i] < water + 1.2) bridge[i] = 1;
  }
  // ponts prolongés sur les berges
  const b2 = bridge.slice();
  for (let i = 0; i < n; i++) if (bridge[i]) for (let k = -6; k <= 6; k++) if (i + k >= 0 && i + k < n) b2[i + k] = 1;
  road.bridge = b2;
  // sous un pont, l'altitude est interpolée entre les deux berges
  for (let i = 0; i < n; i++) {
    if (!b2[i]) continue;
    let j = i;
    while (j < n && b2[j]) j++;
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, j);
    const ha = Math.max(h[a], water + 2.6);
    const hb = Math.max(h[b], water + 2.6);
    for (let k = i; k < j; k++) {
      const t = (road.s[k] - road.s[a]) / (road.s[b] - road.s[a] || 1);
      // légère voûte : le pont monte un peu au milieu
      h[k] = lerp(ha, hb, t) + Math.sin(t * Math.PI) * Math.min(4, (road.s[b] - road.s[a]) * 0.02);
    }
    i = j;
  }
  smoothArray(h, Math.max(1, Math.round(def.road.smooth / 4)), false, 3);
  const g = def.road.maxGrade;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < n; i++) clampStep(h, i, i - 1, g * (road.s[i] - road.s[i - 1]));
    for (let i = n - 2; i >= 0; i--) clampStep(h, i, i + 1, g * (road.s[i + 1] - road.s[i]));
  }
  for (let i = 0; i < n; i++) if (b2[i]) h[i] = Math.max(h[i], water + 2.2);
  roundCrests(h, road.s);
  road.ys = Float32Array.from(h);
  const roads = [road];
  const index = buildRoadIndex(roads);

  // 2) Relief creusé autour de la route
  const heights = new Float32Array(S * S);
  const nat = new Float32Array(S * S);
  const q = { d: 0, h: 0, t: 0, bridge: 0, side: 0 };
  const hw = road.width / 2;
  const flat = hw + 1.5 + ROAD_FLAT_EXTRA;
  for (let iz = 0; iz < S; iz++) {
    const z = cz - half + iz * CELL;
    for (let ix = 0; ix < S; ix++) {
      const x = cx - half + ix * CELL;
      const hn = natural(x, z);
      nat[iz * S + ix] = hn;
      let hh = hn;
      const list = index.cells.get(Math.floor(x / 32) * 100000 + Math.floor(z / 32));
      if (list) {
        let best = null;
        for (let k = 0; k < list.length; k += 2) {
          segmentQuery(roads[list[k]], list[k + 1], x, z, q);
          if (!best || q.d < best.d) best = { d: q.d, h: q.h, bridge: q.bridge };
        }
        // sous un pont, le relief reste celui de l'eau ou du vide
        if (best && !(best.bridge && hn < best.h - 0.32)) {
          const w = 1 - smoothstep(flat, flat + ROAD_BLEND, best.d);
          if (w > 0) hh = lerp(hn, best.h - 0.32, w);
        }
      }
      heights[iz * S + ix] = hh;
    }
  }

  const data = { N, S, cell: CELL, half, cx, cz, heights, natural: nat, roads, roadIndex: index, surfaces: null, stage: def, waterLevel: water };
  data.surfaces = computeSurfaces(data, def);
  data.heightAt = (x, z) => heightAt(data, x, z);
  data.normalAt = (x, z, out) => normalAt(data, x, z, out);
  data.surfaceAt = (x, z) => surfaceAt(data, x, z);
  data.nearestRoad = (x, z, maxDist) => nearestRoad(data, x, z, maxDist);
  return data;
}

/**
 * Arrondit le profil de la route :
 * - sommets de bosse : courbure verticale sous CREST_CURVATURE (1/m), la voiture ne décolle pas
 *   avant ≈ 180 km/h (v² · κ < g) ; une bosse franchie à fond avant un virage ne doit pas
 *   l'envoyer en l'air, à l'aveugle ;
 * - creux (bas d'une descente, milieu d'un pont) : courbure sous SAG_CURVATURE, sinon la
 *   compression écrase la suspension et la caisse tape la chaussée.
 */
const CREST_CURVATURE = 0.003;
const SAG_CURVATURE = 0.002;
function roundCrests(h, s) {
  const n = h.length;
  for (let iter = 0; iter < 400; iter++) {
    let changed = false;
    for (let i = 1; i < n - 1; i++) {
      const d0 = s[i] - s[i - 1];
      const d1 = s[i + 1] - s[i];
      const slopeIn = (h[i] - h[i - 1]) / d0;
      const slopeOut = (h[i + 1] - h[i]) / d1;
      const k = (slopeOut - slopeIn) / ((d0 + d1) / 2); // < 0 : sommet
      const mid = (h[i - 1] * d1 + h[i + 1] * d0) / (d0 + d1);
      if (k < -CREST_CURVATURE) {
        // abaisse le sommet jusqu'à la courbure maximale
        const target = mid + (CREST_CURVATURE * d0 * d1) / 2;
        if (target < h[i] - 1e-4) {
          h[i] = target;
          changed = true;
        }
      } else if (k > SAG_CURVATURE) {
        // remonte le fond du creux
        const target = mid - (SAG_CURVATURE * d0 * d1) / 2;
        if (target > h[i] + 1e-4) {
          h[i] = target;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
}

function computeSurfaces(data, def) {
  const { S, cell, half, heights, cx, cz } = data;
  const out = new Uint8Array(S * S);
  const base = SURFACE[def.surface.toUpperCase()];
  for (let iz = 0; iz < S; iz++) {
    for (let ix = 0; ix < S; ix++) {
      const i = iz * S + ix;
      const lx = -half + ix * cell;
      const lz = -half + iz * cell;
      const hh = heights[i];
      const hl = heights[iz * S + Math.max(0, ix - 1)];
      const hr = heights[iz * S + Math.min(S - 1, ix + 1)];
      const hu = heights[Math.max(0, iz - 1) * S + ix];
      const hd = heights[Math.min(S - 1, iz + 1) * S + ix];
      const slope = Math.atan(Math.hypot(hr - hl, hd - hu) / (2 * cell)) * (180 / Math.PI);
      const n1 = fbm(lx / 40, lz / 40, def.seed + 11, 2);
      let s = base;
      if (def.id === 'neige') {
        if (slope > 33 + n1 * 6) s = SURFACE.ROCK;
        const L = def.ice;
        if (((lx - L.x) / L.rx) ** 2 + ((lz - L.z) / L.rz) ** 2 < 0.97 && hh < 9.4) s = SURFACE.ICE;
      } else if (def.id === 'automne') {
        if (slope > 30 + n1 * 6) s = SURFACE.ROCK;
        if (Math.abs(lx - riverX(lz)) < 16 + n1 * 5 && hh < 7) s = SURFACE.SAND; // grève de la rivière
      } else {
        if (slope > 40) s = SURFACE.ROCK;
        else if (n1 > 0.32) s = SURFACE.SAND; // clairières pêche
      }
      out[i] = s;
    }
  }
  void cx;
  void cz;
  return out;
}
