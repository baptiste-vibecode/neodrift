// Données du relief (sans rendu) : altitude, routes creusées dans le terrain, lac, surfaces.
// Le relief est fixé à la main (zones, montagnes, collines) et détaillé par un bruit à graine fixe,
// donc identique à chaque lancement. Le même tableau de hauteurs sert à la physique (Rapier)
// et à l'affichage, pour que la voiture roule exactement sur ce que l'on voit.

import { WORLD } from '../config/settings.js';
import { fbm, smoothstep, lerp, clamp } from '../utils/math.js';
import { buildRoadPaths } from './roadData.js';

export const SURFACE = { GRASS: 0, SAND: 1, ROCK: 2, SNOW: 3, ICE: 4 };
export { INDEX_CELL, ROAD_FLAT_EXTRA, ROAD_BLEND };
export const SURFACE_NAMES = ['grass', 'sand', 'rock', 'snow', 'ice'];

const HALF = WORLD.size / 2;
const SEED = WORLD.seed;

/** Sommets et collines placés à la main. */
const PEAKS = [
  { x: -40, z: -800, h: 85, r: 120 }, // sommet au-dessus du belvédère
  { x: -300, z: -760, h: 70, r: 110 },
  { x: -430, z: -840, h: 110, r: 130 },
  { x: 320, z: -880, h: 120, r: 150 },
  { x: 720, z: -430, h: 36, r: 85 }, // plateau est
  { x: -560, z: 525, h: 30, r: 62 }, // colline sud-ouest
  { x: 120, z: 90, h: 12, r: 70 }, // butte entre village et lac
];

/**
 * Massif du col : une rampe qui monte vers le nord (z négatif), large d'est en ouest.
 * Les lacets du col zigzaguent sur cette pente et la descente suit son flanc est.
 */
const MOUNTAIN = { z0: -245, z1: -595, h: 112, cx: -30, wWest: 390, wEast: 560 };

/** Zones aplanies (village, plaine de sable, bords du lac). */
const FLAT_ZONES = [
  { type: 'rect', x0: -400, x1: 0, z0: 215, z1: 445, h: 8, blend: 70 }, // village
  { type: 'circle', x: -560, z: -40, r: 205, h: 5, blend: 85 }, // plaine de sable
  { type: 'circle', x: 470, z: 180, r: 300, h: 6, blend: 90 }, // cuvette du lac
];

/** Formes du lac (ellipses). Le lac principal et deux baies franchies par des ponts. */
export const LAKE_SHAPES = [
  { x: 470, z: 180, rx: 172, rz: 122 },
  { x: 280, z: 262, rx: 80, rz: 30 },
  { x: 622, z: 66, rx: 56, rz: 50 },
];

/** Plateformes aplanies à l'altitude d'une route voisine (belvédère, station-service, garage). */
export const PADS = [
  { id: 'belvedere', x: -24, z: -614, r: 26, road: 'col' },
  { id: 'station', x: 72, z: 346, r: 26, road: 'route-est' },
  { id: 'garage', x: -335, z: 300, r: 30, road: 'rue-principale' },
];

/** Plaine de sable : zone de drift. */
export const SAND_PLAIN = { x: -560, z: -40, r: 210 };

// --- Relief naturel (avant routes) -------------------------------------------------------------

/** Facteur « lac » dans [0, 1] : 1 au fond du lac, 0 hors de l'eau. */
export function lakeFactor(x, z) {
  let f = 0;
  for (const l of LAKE_SHAPES) {
    const q = ((x - l.x) / l.rx) ** 2 + ((z - l.z) / l.rz) ** 2;
    if (q < 1.2) f = Math.max(f, smoothstep(1.15, 0.5, q));
  }
  return f;
}

function edgeDistance(x, z) {
  // norme « carré arrondi » : la bordure épouse le carré de la map
  const p = 8;
  const d = Math.pow(Math.abs(x) ** p + Math.abs(z) ** p, 1 / p);
  return HALF - d;
}

/** Altitude naturelle (montagnes, collines, zones aplanies, lac), sans les routes. */
export function naturalHeight(x, z) {
  // Collines douces de base
  let h = 6 + fbm(x / 260, z / 260, SEED, 4) * 7 + fbm(x / 55, z / 55, SEED + 7, 3) * 1.4;

  // Massif du col
  const ramp = smoothstep(MOUNTAIN.z0, MOUNTAIN.z1, z);
  if (ramp > 0) {
    const w = x < MOUNTAIN.cx ? MOUNTAIN.wWest : MOUNTAIN.wEast;
    const fall = Math.exp(-(((x - MOUNTAIN.cx) / w) ** 4));
    h += MOUNTAIN.h * ramp * fall * (1 + 0.1 * fbm(x / 80, z / 80, SEED + 41, 3));
  }

  // Sommets et collines
  for (const p of PEAKS) {
    const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
    const g = Math.exp(-d2 / (2 * p.r * p.r));
    if (g > 0.002) {
      // arêtes : un peu de bruit proportionnel à la hauteur
      const ridge = 1 + 0.12 * fbm(x / 70, z / 70, SEED + 31, 3);
      h += p.h * g * ridge;
    }
  }

  // Zones aplanies
  for (const zone of FLAT_ZONES) {
    let d;
    if (zone.type === 'rect') {
      const dx = Math.max(zone.x0 - x, 0, x - zone.x1);
      const dz = Math.max(zone.z0 - z, 0, z - zone.z1);
      d = Math.hypot(dx, dz);
    } else {
      d = Math.max(0, Math.hypot(x - zone.x, z - zone.z) - zone.r);
    }
    const w = 1 - smoothstep(0, zone.blend, d);
    if (w > 0) h = lerp(h, zone.h + (zone.type === 'circle' ? fbm(x / 90, z / 90, SEED + 3, 2) * 0.8 : 0), w);
  }

  // Cuvette du lac
  const lf = lakeFactor(x, z);
  if (lf > 0) h = lerp(h, -3.5, lf);

  // Montagnes de bordure infranchissables
  const e = edgeDistance(x, z);
  if (e < 210) {
    const k = 1 - Math.max(e, -60) / 210;
    h += Math.pow(k, 1.9) * 240 * (0.85 + 0.3 * (fbm(x / 120, z / 120, SEED + 77, 3) * 0.5 + 0.5));
  }
  return h;
}

// --- Construction des données du monde ----------------------------------------------------------

/**
 * Construit toutes les données du relief. Peut être appelé dans Node (scripts) comme dans le jeu.
 * @param {(p:number)=>void} [onProgress] progression de 0 à 1
 */
export function buildWorldData(onProgress = () => {}) {
  const cell = WORLD.cellSize;
  const N = Math.round(WORLD.size / cell); // nombre de cellules par côté
  const S = N + 1; // nombre de sommets par côté

  // 1) Routes : tracés puis profils d'altitude
  const roads = buildRoadPaths(2);
  computeRoadProfiles(roads);
  onProgress(0.15);
  const index = buildRoadIndex(roads);

  // 2) Hauteurs naturelles puis routes creusées / remblayées
  const heights = new Float32Array(S * S); // index : iz * S + ix
  for (let iz = 0; iz < S; iz++) {
    const z = -HALF + iz * cell;
    for (let ix = 0; ix < S; ix++) {
      const x = -HALF + ix * cell;
      heights[iz * S + ix] = carvedHeight(x, z, naturalHeight(x, z), index, roads);
    }
    if (iz % 40 === 0) onProgress(0.15 + 0.6 * (iz / S));
  }

  const data = {
    N,
    S,
    cell,
    half: HALF,
    heights,
    roads,
    roadIndex: index,
    surfaces: null,
  };

  // 3) Surfaces (herbe, sable, roche, neige)
  data.surfaces = computeSurfaces(data);
  onProgress(1);

  data.heightAt = (x, z) => heightAt(data, x, z);
  data.normalAt = (x, z, out) => normalAt(data, x, z, out);
  data.surfaceAt = (x, z) => surfaceAt(data, x, z);
  data.nearestRoad = (x, z, maxDist) => nearestRoad(data, x, z, maxDist);
  return data;
}

/** Profil d'altitude de chaque route : lissé, pente bornée, raccordé aux routes déjà calculées. */
function computeRoadProfiles(roads) {
  const water = WORLD.waterLevel;
  const done = [];
  for (const road of roads) {
    const n = road.xs.length;
    const h = new Float64Array(n);
    const bridge = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = road.xs[i];
      const z = road.zs[i];
      h[i] = naturalHeight(x, z);
      if (naturalHeight(x, z) < water + 0.6 && lakeFactor(x, z) > 0.05) bridge[i] = 1;
    }
    // Les ponts sont prolongés de quelques mètres pour couvrir les berges
    const ext = 5;
    const b2 = bridge.slice();
    for (let i = 0; i < n; i++) {
      if (!bridge[i]) continue;
      for (let k = -ext; k <= ext; k++) {
        let j = i + k;
        if (road.closed) j = (j + n) % n;
        if (j >= 0 && j < n) b2[j] = 1;
      }
    }
    road.bridge = b2;
    for (let i = 0; i < n; i++) if (b2[i]) h[i] = Math.max(h[i], water + 2.4);

    // Lissage (moyenne glissante, 3 passes)
    const half = Math.max(1, Math.round(road.def.smooth / 2 / 2));
    smoothArray(h, half, road.closed, 3);

    // Raccord des extrémités aux routes déjà calculées (carrefours au même niveau),
    // puis pente maximale, puis raccord final exact sur une courte distance.
    const startPin = road.closed ? null : findPin(done, road.xs[0], road.zs[0]);
    const endPin = road.closed ? null : findPin(done, road.xs[n - 1], road.zs[n - 1]);
    applyPins(road, h, startPin, endPin, Math.min(160, road.s[n - 1] * 0.45));
    const g = road.def.maxGrade;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < n; i++) clampStep(h, i, i - 1, g * (road.s[i] - road.s[i - 1]));
      for (let i = n - 2; i >= 0; i--) clampStep(h, i, i + 1, g * (road.s[i + 1] - road.s[i]));
    }
    applyPins(road, h, startPin, endPin, Math.min(50, road.s[n - 1] * 0.3));
    for (let i = 0; i < n; i++) if (road.bridge[i]) h[i] = Math.max(h[i], water + 2.2);

    road.ys = Float32Array.from(h);
    done.push(road);
  }
}

/** Déforme le profil pour que ses extrémités rejoignent l'altitude des routes raccordées. */
function applyPins(road, h, startPin, endPin, L) {
  const n = h.length;
  const total = road.s[n - 1];
  const dStart = startPin != null ? startPin - h[0] : 0;
  const dEnd = endPin != null ? endPin - h[n - 1] : 0;
  if (!dStart && !dEnd) return;
  for (let i = 0; i < n; i++) {
    const s = road.s[i];
    if (dStart) h[i] += dStart * smoothstep(L, 0, s);
    if (dEnd) h[i] += dEnd * smoothstep(L, 0, total - s);
  }
}

export function clampStep(h, i, j, maxDiff) {
  if (h[i] > h[j] + maxDiff) h[i] = h[j] + maxDiff;
  if (h[i] < h[j] - maxDiff) h[i] = h[j] - maxDiff;
}

export function smoothArray(arr, half, closed, passes) {
  const n = arr.length;
  const tmp = new Float64Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let count = 0;
      for (let k = -half; k <= half; k++) {
        let j = i + k;
        if (closed) j = (j + n) % n;
        else if (j < 0 || j >= n) continue;
        sum += arr[j];
        count++;
      }
      tmp[i] = sum / count;
    }
    arr.set(tmp);
  }
}

function findPin(done, x, z) {
  let best = null;
  let bestD = 16;
  for (const r of done) {
    for (let i = 0; i < r.xs.length; i++) {
      const d = Math.hypot(r.xs[i] - x, r.zs[i] - z);
      if (d < bestD) {
        bestD = d;
        best = r.ys[i];
      }
    }
  }
  return best;
}

// --- Index spatial des segments de route -----------------------------------------------------

const INDEX_CELL = 32;
const ROAD_FLAT_EXTRA = 9; // zone plate au-delà du bord de la route (couvre une cellule du relief)
const ROAD_BLEND = 16; // raccord progressif vers le relief naturel

export function buildRoadIndex(roads) {
  const cells = new Map();
  const reach = ROAD_FLAT_EXTRA + ROAD_BLEND + 8;
  roads.forEach((road, r) => {
    const n = road.xs.length;
    const segCount = road.closed ? n : n - 1;
    const range = road.width / 2 + reach;
    for (let i = 0; i < segCount; i++) {
      const j = (i + 1) % n;
      const minX = Math.min(road.xs[i], road.xs[j]) - range;
      const maxX = Math.max(road.xs[i], road.xs[j]) + range;
      const minZ = Math.min(road.zs[i], road.zs[j]) - range;
      const maxZ = Math.max(road.zs[i], road.zs[j]) + range;
      for (let cx = Math.floor(minX / INDEX_CELL); cx <= Math.floor(maxX / INDEX_CELL); cx++) {
        for (let cz = Math.floor(minZ / INDEX_CELL); cz <= Math.floor(maxZ / INDEX_CELL); cz++) {
          const key = cx * 100000 + cz;
          let list = cells.get(key);
          if (!list) cells.set(key, (list = []));
          list.push(r, i);
        }
      }
    }
  });
  return { cells };
}

/** Distance d'un point au segment i→i+1 d'une route, avec l'altitude interpolée. */
export function segmentQuery(road, i, x, z, out) {
  const n = road.xs.length;
  const j = (i + 1) % n;
  const ax = road.xs[i];
  const az = road.zs[i];
  const bx = road.xs[j];
  const bz = road.zs[j];
  const vx = bx - ax;
  const vz = bz - az;
  const len2 = vx * vx + vz * vz || 1e-9;
  let t = ((x - ax) * vx + (z - az) * vz) / len2;
  t = clamp(t, 0, 1);
  const px = ax + vx * t;
  const pz = az + vz * t;
  out.d = Math.hypot(x - px, z - pz);
  out.h = road.ys[i] + (road.ys[j] - road.ys[i]) * t;
  out.t = t;
  out.bridge = road.bridge[i] && road.bridge[j];
  // côté (signe) par rapport à la direction de la route
  out.side = Math.sign(vx * (z - az) - vz * (x - ax));
  return out;
}

const _q = { d: 0, h: 0, t: 0, bridge: 0, side: 0 };

function carvedHeight(x, z, natural, index, roads) {
  const key = Math.floor(x / INDEX_CELL) * 100000 + Math.floor(z / INDEX_CELL);
  const list = index.cells.get(key);
  let h = natural;
  // Contributions de chaque route proche : la plus influente est appliquée en dernier
  const contrib = [];
  if (list) {
    const best = new Map();
    for (let k = 0; k < list.length; k += 2) {
      const r = list[k];
      segmentQuery(roads[r], list[k + 1], x, z, _q);
      const prev = best.get(r);
      if (!prev || _q.d < prev.d) best.set(r, { d: _q.d, h: _q.h, bridge: _q.bridge });
    }
    for (const [r, q] of best) {
      // Sous un pont, le relief reste celui du lac ; aux extrémités, on abaisse seulement la berge
      if (q.bridge && natural < q.h - 0.32) continue;
      const hw = roads[r].width / 2;
      const flat = hw + 1.5 + ROAD_FLAT_EXTRA;
      const w = 1 - smoothstep(flat, flat + ROAD_BLEND, q.d);
      if (w > 0) contrib.push({ w, h: q.h - 0.32, d: q.d });
    }
  }
  // Plateformes (belvédère, station-service, garage)
  for (const pad of PADS) {
    if (pad.h === undefined) {
      const road = roads.find((r) => r.id === pad.road);
      let best = Infinity;
      for (let i = 0; i < road.xs.length; i++) {
        const d = Math.hypot(road.xs[i] - pad.x, road.zs[i] - pad.z);
        if (d < best) {
          best = d;
          pad.h = road.ys[i];
        }
      }
    }
    const d = Math.max(0, Math.hypot(x - pad.x, z - pad.z) - pad.r);
    const w = 1 - smoothstep(0, ROAD_BLEND, d);
    if (w > 0) contrib.push({ w, h: pad.h - 0.32, d: d + 50 });
  }
  // La contribution la plus forte (puis la route la plus proche) est appliquée en dernier :
  // la chaussée sur laquelle on roule l'emporte toujours sur une route voisine.
  contrib.sort((a, b) => a.w - b.w || b.d - a.d);
  for (const c of contrib) h = lerp(h, c.h, c.w);
  return h;
}

// --- Requêtes à l'exécution ---------------------------------------------------------------------

/**
 * Altitude du relief en (x, z), avec la même triangulation que le heightfield de Rapier
 * (chaque cellule est coupée selon la diagonale (ix+1, iz) → (ix, iz+1), vérifié par check-map).
 */
export function heightAt(data, x, z) {
  const { S, cell, half, heights } = data;
  // (cx, cz) : centre de la zone (les mondes des courses hors map sont décalés)
  const fx = clamp((x - (data.cx || 0) + half) / cell, 0, S - 1.0001);
  const fz = clamp((z - (data.cz || 0) + half) / cell, 0, S - 1.0001);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const v = fz - iz;
  const h00 = heights[iz * S + ix];
  const h10 = heights[iz * S + ix + 1];
  const h01 = heights[(iz + 1) * S + ix];
  const h11 = heights[(iz + 1) * S + ix + 1];
  // Triangle (00, 10, 01) si u + v < 1, sinon (10, 01, 11)
  if (u + v < 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h11 - h01) * (u - 1) + (h11 - h10) * (v - 1);
}

/** Normale du relief (approximation par différences centrées). */
export function normalAt(data, x, z, out = { x: 0, y: 1, z: 0 }) {
  const e = data.cell;
  const hx = heightAt(data, x + e, z) - heightAt(data, x - e, z);
  const hz = heightAt(data, x, z + e) - heightAt(data, x, z - e);
  const nx = -hx;
  const ny = 2 * e;
  const nz = -hz;
  const l = Math.hypot(nx, ny, nz);
  out.x = nx / l;
  out.y = ny / l;
  out.z = nz / l;
  return out;
}

function computeSurfaces(data) {
  const { S, cell, half, heights } = data;
  const surfaces = new Uint8Array(S * S);
  const water = WORLD.waterLevel;
  for (let iz = 0; iz < S; iz++) {
    for (let ix = 0; ix < S; ix++) {
      const x = -half + ix * cell;
      const z = -half + iz * cell;
      const i = iz * S + ix;
      const h = heights[i];
      // pente locale
      const hl = heights[iz * S + Math.max(0, ix - 1)];
      const hr = heights[iz * S + Math.min(S - 1, ix + 1)];
      const hu = heights[Math.max(0, iz - 1) * S + ix];
      const hd = heights[Math.min(S - 1, iz + 1) * S + ix];
      const slope = Math.atan(Math.hypot(hr - hl, hd - hu) / (2 * cell)) * (180 / Math.PI);
      const n1 = fbm(x / 40, z / 40, SEED + 11, 2);
      const sandD = Math.hypot(x - SAND_PLAIN.x, z - SAND_PLAIN.z);
      const nearLake = Math.hypot((x - 470) / 330, (z - 180) / 280) < 1;
      let s = SURFACE.GRASS;
      if (sandD < SAND_PLAIN.r + n1 * 22) s = SURFACE.SAND;
      if (nearLake && h < water + 2.6 + n1 * 0.8) s = SURFACE.SAND; // plages et fond du lac
      if (h > 66 + n1 * 14 || slope > 36) s = SURFACE.ROCK;
      if (h > 152 + n1 * 12) s = SURFACE.SNOW; // seuls les vrais sommets sont enneigés
      surfaces[i] = s;
    }
  }
  return surfaces;
}

export function surfaceAt(data, x, z) {
  const { S, cell, half, surfaces } = data;
  const ix = clamp(Math.round((x - (data.cx || 0) + half) / cell), 0, S - 1);
  const iz = clamp(Math.round((z - (data.cz || 0) + half) / cell), 0, S - 1);
  return SURFACE_NAMES[surfaces[iz * S + ix]];
}

/**
 * Hauteur d'un sommet du relief simplifié (niveaux de détail lointains, un sommet toutes les
 * `step` cellules). Près d'une route, on prend le point le plus bas des alentours : un grand
 * triangle ne peut alors jamais passer au-dessus de la chaussée (sinon l'herbe « recouvre » la route
 * au loin). Ailleurs, la hauteur reste celle du relief.
 */
export function coarseHeight(data, ix, iz, step) {
  const { S, cell, half, heights } = data;
  const h = heights[iz * S + ix];
  if (step < 3) return h;
  const x = (data.cx || 0) - half + ix * cell;
  const z = (data.cz || 0) - half + iz * cell;
  if (!nearestRoad(data, x, z, step * cell * 1.5 + 12)) return h;
  let m = h;
  for (let j = Math.max(0, iz - step); j <= Math.min(S - 1, iz + step); j++) {
    for (let i = Math.max(0, ix - step); i <= Math.min(S - 1, ix + step); i++) {
      const v = heights[j * S + i];
      if (v < m) m = v;
    }
  }
  return m;
}

/**
 * Point de route le plus proche. Renvoie { road, index, d, x, y, z, dx, dz } ou null.
 * Utilisé pour replacer la voiture et savoir si un point est sur la chaussée.
 */
export function nearestRoad(data, x, z, maxDist = Infinity) {
  const { roads, roadIndex } = data;
  let best = null;
  let bestD = maxDist;
  const consider = (r, i) => {
    segmentQuery(roads[r], i, x, z, _q);
    if (_q.d < bestD) {
      bestD = _q.d;
      const road = roads[r];
      const n = road.xs.length;
      const j = (i + 1) % n;
      let dx = road.xs[j] - road.xs[i];
      let dz = road.zs[j] - road.zs[i];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      best = {
        road,
        index: i,
        d: _q.d,
        x: road.xs[i] + (road.xs[j] - road.xs[i]) * _q.t,
        z: road.zs[i] + (road.zs[j] - road.zs[i]) * _q.t,
        y: _q.h,
        dx,
        dz,
        bridge: _q.bridge,
      };
    }
  };
  const key = Math.floor(x / INDEX_CELL) * 100000 + Math.floor(z / INDEX_CELL);
  const list = roadIndex.cells.get(key);
  if (list) for (let k = 0; k < list.length; k += 2) consider(list[k], list[k + 1]);
  if (!best && maxDist === Infinity) {
    // recherche complète (rare : la voiture est loin de toute route)
    roads.forEach((road, r) => {
      const segCount = road.closed ? road.xs.length : road.xs.length - 1;
      for (let i = 0; i < segCount; i += 1) consider(r, i);
    });
  }
  return best;
}
