// Disposition du décor (sans rendu), calculée de façon déterministe (graine fixe) pour que la map
// soit identique pour tous. Utilisée par Props.js (affichage + collisions), la carte et les scripts.
//
// - structures : modèles du kit Blender posés sur la map (bâtiments, mobilier, éoliennes…)
// - trees / rocks / bushes : végétation instanciée (niveaux de détail selon la distance)
// - cones : cônes renversables de la plaine de sable
// - obstacles : cercles d'encombrement (tests de placement, vérification des NeoCoins)
//
// Zones : village (rues commerçantes, place de l'église, mairie, jardins), station-service, garage,
// deux fermes avec leurs champs, hameau des sables, maisons du lac (pontons, hangars, phare),
// chalets du col, parc éolien du plateau est, zone industrielle, plaine de sable (tribune, tour),
// panneaux le long de la voie rapide, poteaux et pylônes électriques, maisons isolées.

import { RAMPS, rampCorridor, inRampCorridor } from './rampData.js';
import { WORLD } from '../config/settings.js';
import { createRng, fbm, smoothstep } from '../utils/math.js';
import { lakeFactor, SAND_PLAIN, PADS } from './heightmap.js';
import { COLLECTIBLE_SPOTS } from './collectibleSpots.js';
import { KIT_SPECS, footprintCorners, localToWorld } from './kitSpecs.js';

/** Zones de drift de la plaine de sable (multiplicateur ×2). */
export const DRIFT_ZONES = [
  { id: 'z1', x: -600, z: -60, r: 32 },
  { id: 'z2', x: -490, z: 25, r: 28 },
  { id: 'z3', x: -660, z: 45, r: 24 },
];

/** Bâtiments remarquables. */
export const LANDMARKS = {
  garage: { x: -335, z: 279, w: 26, d: 18, h: 9, rot: 0 },
  garagePad: { x: -335, z: 305, r: 8 }, // entrer ici (lentement) ouvre le garage
  station: { x: 72, z: 346, canopyW: 18, canopyD: 11, shopX: 72, shopZ: 368 },
  church: { x: -112, z: 355.6, rot: Math.PI },
  townhall: { x: -140, z: 313, rot: 0 },
  fountain: { x: -152, z: 368 },
  lighthouse: { x: 318, z: 300 },
};

/**
 * Champs cultivés (peints sur le relief par Terrain.js) : rectangles orientés.
 * kind : 'wheat' (blé mûr), 'plow' (labours), 'green' (jeunes pousses), 'rape' (colza en fleur)
 */
export const FIELDS = [
  // ferme du sud, à l'ouest de la route du sud
  { x0: -345, x1: -275, z0: 470, z1: 520, kind: 'wheat', dir: 'x' },
  { x0: -345, x1: -300, z0: 592, z1: 632, kind: 'plow', dir: 'z' },
  { x0: -295, x1: -228, z0: 604, z1: 640, kind: 'rape', dir: 'x' },
  // à l'est de la route du sud
  { x0: -175, x1: -120, z0: 470, z1: 505, kind: 'green', dir: 'z' },
  { x0: -175, x1: -112, z0: 545, z1: 600, kind: 'wheat', dir: 'z' },
  { x0: -88, x1: -40, z0: 545, z1: 630, kind: 'plow', dir: 'x' },
  // ferme de l'est
  { x0: 150, x1: 215, z0: 480, z1: 540, kind: 'wheat', dir: 'x' },
  { x0: 280, x1: 330, z0: 585, z1: 625, kind: 'green', dir: 'x' },
  { x0: 150, x1: 210, z0: 570, z1: 620, kind: 'rape', dir: 'z' },
  { x0: 395, x1: 430, z0: 470, z1: 530, kind: 'plow', dir: 'z' },
];

/** Sols revêtus peints sur le relief (place, cour industrielle, abords de la station et du garage). */
export const PAVED = [
  { type: 'circle', x: -152, z: 368, r: 17, color: '#BDB4A4' },
  { type: 'rect', x0: -126, x1: -98, z0: 334, z1: 344, color: '#BDB4A4' },
  { type: 'rect', x0: -336, x1: -182, z0: -150, z1: -40, color: '#8E8C88' },
  { type: 'rect', x0: 50, x1: 96, z0: 334, z1: 378, color: '#9A9790' },
  { type: 'rect', x0: -352, x1: -318, z0: 286, z1: 318, color: '#9A9790' },
  { type: 'circle', x: -560, z: -190, r: 18, color: '#B59A6E' },
];

export function inField(x, z, margin = 0) {
  for (const f of FIELDS) {
    if (x > f.x0 - margin && x < f.x1 + margin && z > f.z0 - margin && z < f.z1 + margin) return f;
  }
  return null;
}

const HOUSE_COLORS = ['#F2A07B', '#F5D94A', '#EDE3D1', '#9FC79A', '#F26B3A', '#D9B98A', '#D98C74', '#E9C46A', '#B8D0C8', '#F4EEE2', '#E8B4A0'];
const ROOF_COLORS = ['#7A3B2E', '#5A5A62', '#8C4A32', '#3F4A5A', '#9A5238'];
const SHUTTER_COLORS = ['#6BA368', '#3F6E8C', '#B8403A', '#E9C46A', '#5A3E2A', '#F1ECE2', '#7FA7C9'];
const AWNING_COLORS = ['#F26B3A', '#3F6E8C', '#6BA368', '#B8403A', '#2A2C33', '#E9B93A'];
const CONTAINER_COLORS = ['#B8403A', '#3F6E8C', '#E9B93A', '#6BA368', '#F26B3A', '#7A7A80', '#2F5DA8'];
const WOOD_COLORS = ['#A9744A', '#8A6040', '#B88454'];

// --- Index spatial des emprises (boîtes orientées) ------------------------------------------------

class RectIndex {
  constructor(cell = 64) {
    this.cell = cell;
    this.cells = new Map();
  }

  _key(ix, iz) {
    return ix * 100003 + iz;
  }

  add(rect) {
    const xs = rect.pts.map((p) => p[0]);
    const zs = rect.pts.map((p) => p[1]);
    rect.minX = Math.min(...xs);
    rect.maxX = Math.max(...xs);
    rect.minZ = Math.min(...zs);
    rect.maxZ = Math.max(...zs);
    for (let ix = Math.floor(rect.minX / this.cell); ix <= Math.floor(rect.maxX / this.cell); ix++) {
      for (let iz = Math.floor(rect.minZ / this.cell); iz <= Math.floor(rect.maxZ / this.cell); iz++) {
        const k = this._key(ix, iz);
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(rect);
      }
    }
  }

  _near(minX, maxX, minZ, maxZ) {
    const out = new Set();
    for (let ix = Math.floor(minX / this.cell); ix <= Math.floor(maxX / this.cell); ix++) {
      for (let iz = Math.floor(minZ / this.cell); iz <= Math.floor(maxZ / this.cell); iz++) {
        const list = this.cells.get(this._key(ix, iz));
        if (list) for (const r of list) out.add(r);
      }
    }
    return out;
  }

  /** Un cercle (x, z, r) touche-t-il une emprise ? */
  hitsCircle(x, z, r) {
    for (const rect of this._near(x - r, x + r, z - r, z + r)) {
      if (x + r < rect.minX || x - r > rect.maxX || z + r < rect.minZ || z - r > rect.maxZ) continue;
      if (circleInPoly(x, z, r, rect.pts)) return true;
    }
    return false;
  }

  /** Une emprise (4 coins) chevauche-t-elle une emprise existante ? */
  hitsPoly(pts) {
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    for (const rect of this._near(Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs))) {
      if (polysOverlap(pts, rect.pts)) return true;
    }
    return false;
  }
}

function polysOverlap(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const nx = q[1] - p[1];
      const nz = p[0] - q[0];
      let aMin = Infinity;
      let aMax = -Infinity;
      let bMin = Infinity;
      let bMax = -Infinity;
      for (const v of a) {
        const d = v[0] * nx + v[1] * nz;
        aMin = Math.min(aMin, d);
        aMax = Math.max(aMax, d);
      }
      for (const v of b) {
        const d = v[0] * nx + v[1] * nz;
        bMin = Math.min(bMin, d);
        bMax = Math.max(bMax, d);
      }
      if (aMax < bMin || bMax < aMin) return false;
    }
  }
  return true;
}

function circleInPoly(x, z, r, pts) {
  // le centre est-il dans le polygone convexe ?
  let inside = true;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    if ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]) < 0) {
      inside = false;
      break;
    }
  }
  if (inside) return true;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const ex = q[0] - p[0];
    const ez = q[1] - p[1];
    const t = Math.max(0, Math.min(1, ((x - p[0]) * ex + (z - p[1]) * ez) / (ex * ex + ez * ez)));
    if (Math.hypot(p[0] + ex * t - x, p[1] + ez * t - z) < r) return true;
  }
  return false;
}

// --- Disposition ---------------------------------------------------------------------------------

/**
 * @param {object} data  données du relief (buildWorldData)
 * @param {number} decorDensity  densité des éléments purement décoratifs (buissons), selon la qualité
 */
export function buildPropLayout(data, decorDensity = 1) {
  const rng = createRng(WORLD.seed ^ 0x5eed);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const structures = [];
  const obstacles = []; // { x, z, r, kind } pour les tests de placement
  const rects = new RectIndex();
  const roadById = new Map(data.roads.map((r) => [r.id, r]));

  // Rampes de saut : la rampe et ses couloirs d'élan et de réception restent dégagés
  for (const r of RAMPS) {
    const pts = rampCorridor(r);
    rects.add({ pts, asset: 'ramp' });
    const [dx, dz] = r.dir;
    const l = Math.hypot(dx, dz);
    for (let s = 0; s <= r.length; s += r.width) obstacles.push({ x: r.x + (dx / l) * s, z: r.z + (dz / l) * s, r: r.width / 2 + 1, kind: 'ramp' });
  }

  // --- Outils de placement -----------------------------------------------------------------------

  const coinClear = (x, z, r) => COLLECTIBLE_SPOTS.every((c) => Math.hypot(c.x - x, c.z - z) > r + 3);
  const padClear = (x, z, m) => PADS.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + m);
  const roadClear = (x, z, margin) => {
    const near = data.nearestRoad(x, z, 40);
    return !near || near.d > near.road.width / 2 + margin;
  };
  const inSand = (x, z, m = 0) => Math.hypot(x - SAND_PLAIN.x, z - SAND_PLAIN.z) < SAND_PLAIN.r + m;
  const inVillage = (x, z) => x > -385 && x < -20 && z > 210 && z < 450;
  const st = LANDMARKS.station;
  const inStation = (x, z) => Math.abs(x - st.x) < 30 && Math.abs(z - (st.z + 10)) < 26;

  /** Hauteur de pose : la plus basse des coins (le soubassement descend dans le sol). */
  const baseHeight = (asset, x, z, rot) => {
    const pts = footprintCorners(asset, x, z, rot);
    let h = data.heightAt(x, z);
    for (const [px, pz] of pts) h = Math.min(h, data.heightAt(px, pz));
    return h - (KIT_SPECS[asset].sink ?? 0);
  };

  /**
   * L'emplacement est-il libre ? Routes, NeoCoins, plateformes, lac, emprises déjà posées, pente.
   * opts : road (marge à la chaussée), slope (dénivelé max sur l'emprise), allowWater, ignorePads
   */
  const fits = (asset, x, z, rot, opts = {}) => {
    const spec = KIT_SPECS[asset];
    const roadM = opts.road ?? 2;
    const pts = footprintCorners(asset, x, z, rot, 0.4);
    const samples = [[x, z], ...pts];
    for (let i = 0; i < 4; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % 4];
      samples.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    }
    let hMin = Infinity;
    let hMax = -Infinity;
    for (const [px, pz] of samples) {
      if (!roadClear(px, pz, roadM)) return false;
      if (!opts.allowWater && (lakeFactor(px, pz) > 0.02 || data.heightAt(px, pz) < WORLD.waterLevel + 0.6)) return false;
      if (Math.abs(px) > WORLD.size / 2 - 60 || Math.abs(pz) > WORLD.size / 2 - 60) return false;
      const h = data.heightAt(px, pz);
      hMin = Math.min(hMin, h);
      hMax = Math.max(hMax, h);
    }
    if (hMax - hMin > (opts.slope ?? 3)) return false;
    if (!coinClear(x, z, spec.radius)) return false;
    if (!opts.ignorePads && !padClear(x, z, spec.radius * 0.6)) return false;
    if (rects.hitsPoly(footprintCorners(asset, x, z, rot, opts.gap ?? 0.5))) return false;
    return true;
  };

  /** Pose un modèle (sans contrôle : à appeler après fits(), ou pour les emplacements fixés à la main). */
  const place = (asset, x, z, rot = 0, extra = {}) => {
    const spec = KIT_SPECS[asset];
    const y = extra.y ?? baseHeight(asset, x, z, rot);
    const s = { asset, x, z, rot, y, ...extra };
    structures.push(s);
    rects.add({ pts: footprintCorners(asset, x, z, rot), asset });
    obstacles.push({ x, z, r: spec.radius, kind: spec.small ? 'small' : 'building' });
    return s;
  };

  const tryPlace = (asset, x, z, rot, opts, extra) => (fits(asset, x, z, rot, opts) ? place(asset, x, z, rot, extra) : null);

  /** Couleurs d'une maison. */
  const houseLook = () => ({
    colors: { wall: pick(HOUSE_COLORS), roof: pick(ROOF_COLORS), shutter: pick(SHUTTER_COLORS), awning: pick(AWNING_COLORS) },
    lit: [rng() < 0.45, rng() < 0.3],
    sign: Math.floor(rng() * 1000),
  });

  /** Angle qui tourne la façade (+Z locale) vers la direction (fx, fz). */
  const facing = (fx, fz) => Math.atan2(fx, fz);

  // --- Village -----------------------------------------------------------------------------------

  const L = LANDMARKS;
  place('garage', L.garage.x, L.garage.z, 0, { colors: {}, lit: [true, true] });
  place('townhall', L.townhall.x, L.townhall.z, L.townhall.rot, { colors: { wall: '#EFE6D6', roof: '#4A5568' }, lit: [true, false] });
  place('church', L.church.x, L.church.z, L.church.rot, { colors: { roof: '#7A3B2E' }, lit: [false, true] });
  place('fountain', L.fountain.x, L.fountain.z, 0);

  const STYLES = {
    main: [['shop_a', 3], ['shop_b', 3], ['house_c', 3], ['house_a', 1]],
    mainEast: [['apartment', 3], ['shop_b', 1], ['house_c', 1]],
    res: [['house_a', 4], ['house_b', 3], ['house_d', 2], ['house_c', 1]],
  };
  const weighted = (list) => {
    const total = list.reduce((s, [, w]) => s + w, 0);
    let r = rng() * total;
    for (const [a, w] of list) {
      r -= w;
      if (r <= 0) return a;
    }
    return list[0][0];
  };

  /**
   * Rangée de bâtiments le long d'une rue est-ouest. side = -1 : au nord de la rue (façade au sud),
   * side = +1 : au sud de la rue (façade au nord). maxDepth : profondeur disponible.
   */
  const row = (x0, x1, roadZ, half, side, style, maxDepth = 30) => {
    const rot = side < 0 ? 0 : Math.PI;
    let x = x0;
    let guard = 0;
    while (x < x1 - 8 && guard++ < 40) {
      let asset = weighted(STYLES[style]);
      let spec = KIT_SPECS[asset];
      let w = spec.fp[1] - spec.fp[0];
      if (x + w > x1) {
        asset = 'house_c';
        spec = KIT_SPECS[asset];
        w = spec.fp[1] - spec.fp[0];
        if (x + w > x1) break;
      }
      const extra = spec.fp[3] - spec.d / 2; // débord devant la façade
      const setback = Math.max(3.5, extra + 2.0);
      const depth = spec.d / 2 + spec.fp[3] - spec.fp[2] - spec.d / 2;
      if (setback + depth > maxDepth) {
        x += 3;
        continue;
      }
      const facadeZ = roadZ + side * (half + setback);
      const cz = facadeZ + side * (spec.d / 2);
      const cx = x - spec.fp[0];
      if (fits(asset, cx, cz, rot, { road: 1, slope: 6, gap: 0.6 })) {
        place(asset, cx, cz, rot, houseLook());
        x += w + 1.6 + rng() * 3.5;
      } else {
        x += 2;
      }
    }
  };

  // rue haute (z = 250)
  row(-282, -197, 250, 4, -1, 'res', 25);
  row(-181, -97, 250, 4, -1, 'res', 25);
  row(-284, -196, 250, 4, 1, 'res', 30);
  row(-184, -96, 250, 4, 1, 'res', 30);
  row(-84, -37, 250, 4, 1, 'res', 30);
  // rue principale (z = 330)
  row(-284, -196, 330, 4.5, -1, 'main', 30);
  row(-184, -156, 330, 4.5, -1, 'main', 30);
  row(-125, -96, 330, 4.5, -1, 'main', 30);
  row(-84, -37, 330, 4.5, -1, 'mainEast', 30);
  row(-367, -296, 330, 4.5, 1, 'main', 30);
  row(-284, -196, 330, 4.5, 1, 'main', 30);
  row(-84, -37, 330, 4.5, 1, 'mainEast', 30);
  // rue basse (z = 410)
  row(-367, -296, 410, 4, -1, 'res', 30);
  row(-284, -196, 410, 4, -1, 'res', 30);
  row(-184, -126, 410, 4, -1, 'res', 30);
  row(-84, -37, 410, 4, -1, 'res', 30);
  row(-281, -199, 410, 4, 1, 'res', 28);
  row(-181, -97, 410, 4, 1, 'res', 28);

  // Jardins : haies, clôtures et murets au fond des parcelles, arbres dans les cours
  const gardenTrees = [];
  const BLOCKS = [
    { x0: -285, x1: -195, z0: 255, z1: 325 },
    { x0: -185, x1: -95, z0: 255, z1: 325 },
    { x0: -285, x1: -195, z0: 335, z1: 405 },
    { x0: -368, x1: -295, z0: 335, z1: 405 },
    { x0: -85, x1: -36, z0: 255, z1: 325 },
    { x0: -85, x1: -36, z0: 335, z1: 405 },
  ];
  for (const b of BLOCKS) {
    const zm = (b.z0 + b.z1) / 2;
    let x = b.x0 + 4;
    let kind = pick(['hedge', 'fence', 'stone_wall']);
    let n = 0;
    while (x < b.x1 - 4) {
      if (n++ % 5 === 0) kind = pick(['hedge', 'fence', 'stone_wall', 'hedge']);
      tryPlace(kind, x, zm, 0, { road: 1, slope: 3, gap: 0.05 }, { colors: { wood: pick(WOOD_COLORS) } });
      x += 4.05;
    }
    for (let k = 0; k < 9; k++) {
      const tx = b.x0 + 5 + rng() * (b.x1 - b.x0 - 10);
      const tz = zm + (rng() < 0.5 ? -1 : 1) * (3 + rng() * 9);
      if (rects.hitsCircle(tx, tz, 2.6) || !coinClear(tx, tz, 2) || !roadClear(tx, tz, 4)) continue;
      gardenTrees.push({ x: tx, z: tz, type: pick(['oak', 'birch', 'oak', 'poplar']) });
    }
  }

  // Place de l'église : arbres, bancs, jardinières, lampadaires
  const F = L.fountain;
  for (const [dx, dz] of [[-24, -14], [-24, 14], [14, 20], [-6, 26]]) {
    gardenTrees.push({ x: F.x + dx, z: F.z + dz, type: 'oak' });
  }
  for (const [dx, dz, r] of [[-14, 0, Math.PI / 2], [12, 0, -Math.PI / 2]]) {
    tryPlace('planter', F.x + dx, F.z + dz, r, { road: 1, slope: 3 });
  }
  for (const [dx, dz] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) {
    tryPlace('lamp', F.x + dx, F.z + dz, Math.atan2(dz, -dx), { road: 1, slope: 3 });
  }
  tryPlace('flagpole', L.townhall.x - 14, L.townhall.z + 8.5, 0, { road: 1, slope: 3, gap: 0.2 });
  tryPlace('flagpole', L.townhall.x + 14, L.townhall.z + 8.5, 0, { road: 1, slope: 3, gap: 0.2 });

  // Mobilier le long des rues du village (lampadaires, bancs, poubelles, jardinières, bornes)
  const villageStreets = ['rue-principale', 'rue-ouest', 'rue-centre', 'rue-est', 'rue-haute', 'rue-basse'];
  const nearOtherRoad = (x, z, road, d) => {
    const near = data.nearestRoad(x, z, d + 8);
    return near && near.road !== road && near.d < near.road.width / 2 + d;
  };
  const furnish = (road, spacing, offset, items, start = 8) => {
    let side = 1;
    for (let i = Math.round(start / 2); i < road.xs.length - 2; i += Math.round(spacing / 2)) {
      const j = Math.min(road.xs.length - 1, i + 1);
      let dx = road.xs[j] - road.xs[i];
      let dz = road.zs[j] - road.zs[i];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      side = -side;
      const nx = -dz * side;
      const nz = dx * side;
      const x = road.xs[i] + nx * (road.width / 2 + offset);
      const z = road.zs[i] + nz * (road.width / 2 + offset);
      if (nearOtherRoad(x, z, road, 7)) continue;
      const item = typeof items === 'function' ? items(i) : items;
      if (!item) continue;
      // les lampadaires tendent leur crosse vers la chaussée ; le reste fait face à la rue
      const rot = item === 'lamp' ? Math.atan2(nz, -nx) : facing(-nx, -nz);
      tryPlace(item, x, z, rot, { road: 0.3, slope: 2, gap: 0.3, ignorePads: true });
    }
  };
  let k = 0;
  for (const id of villageStreets) {
    const road = roadById.get(id);
    if (!road) continue;
    furnish(road, 24, 1.4, 'lamp');
    furnish(road, 17, 1.1, () => ['bench', 'bin', 'planter', 'hydrant', null, 'bin', 'mailbox'][k++ % 7], 14);
  }
  // abribus de la rue principale
  for (const [x, side] of [[-243, -1], [-213, 1], [-60, -1]]) {
    const z = 330 + side * (4.5 + 1.25);
    tryPlace('bus_stop', x, z, side < 0 ? 0 : Math.PI, { road: 0.1, slope: 2, gap: 0.2 });
  }
  // lampadaires de la route de la station et de la route du lac
  for (const id of ['route-est']) furnish(roadById.get(id), 30, 1.6, 'lamp', 6);

  // --- Station-service et garage ----------------------------------------------------------------
  place('station_canopy', st.x, st.z, 0, { lit: [true, true], y: data.heightAt(st.x, st.z) });
  place('station_shop', st.shopX, st.shopZ, Math.PI, { colors: {}, lit: [true, true], y: data.heightAt(st.shopX, st.shopZ) - 0.3 });
  place('totem', st.x + 14, st.z - 9, 0, { y: data.heightAt(st.x + 14, st.z - 9) });
  for (const [dx, dz, a] of [[-12, -7, 'bin'], [11, 6, 'tires'], [-11, 22, 'barrels'], [14, 18, 'tires'], [-13, -2, 'lamp'], [13, -2, 'lamp']]) {
    tryPlace(a, st.x + dx, st.z + dz, a === 'lamp' ? (dx < 0 ? 0 : Math.PI) : rng() * 6, { road: 0.5, slope: 2, ignorePads: true });
  }
  const g = LANDMARKS.garage;
  for (const [dx, dz, a, r] of [[-20, 4, 'tires', 0], [-20, 8, 'barrels', 0.5], [17, -6, 'container', Math.PI / 2], [17, 4, 'tires', 0], [-19, -7, 'barrels', 2], [8, 14, 'flagpole', 0], [-8, 14, 'flagpole', 0]]) {
    tryPlace(a, g.x + dx, g.z + dz, r, { road: 0.5, slope: 2, ignorePads: true }, a === 'container' ? { colors: { wall: '#F26B3A' } } : {});
  }

  // --- Champs, fermes et hameaux ----------------------------------------------------------------
  const farm = (x, z, rot, withSilo = true) => {
    const look = { colors: { roof: pick(['#9A5238', '#7A3B2E', '#5A5A62']), shutter: pick(SHUTTER_COLORS) }, lit: [rng() < 0.6, false] };
    tryPlace('farmhouse', x, z, rot, { road: 3, slope: 5 }, look);
    const [bx, bz] = localToWorld(x, z, rot, -24, -6);
    tryPlace('barn', bx, bz, rot + Math.PI / 2, { road: 3, slope: 5 }, { colors: { barn: pick(['#A8413A', '#8E3B32', '#B5523C']) } });
    if (withSilo) {
      const [sx, sz] = localToWorld(x, z, rot, -24, -24);
      tryPlace('silo', sx, sz, 0, { road: 3, slope: 5 });
      const [s2x, s2z] = localToWorld(x, z, rot, -16, -24);
      tryPlace('silo', s2x, s2z, 0, { road: 3, slope: 5 });
    }
    const [wx, wz] = localToWorld(x, z, rot, 14, -14);
    tryPlace('water_tower', wx, wz, 0, { road: 3, slope: 5 });
    for (let i = 0; i < 4; i++) {
      const [px, pz] = localToWorld(x, z, rot, -6 + i * 3.2, 9.5);
      tryPlace('haybale', px, pz, rot + Math.PI / 2, { road: 2, slope: 3, gap: 0.1 });
    }
  };
  farm(-262, 548, Math.PI / 2);
  farm(352, 548, 0);

  // Clôtures de pré autour des champs, balles de foin dans les champs mûrs
  for (const f of FIELDS) {
    const edges = [
      [f.x0, f.z0, f.x1, f.z0],
      [f.x1, f.z0, f.x1, f.z1],
      [f.x1, f.z1, f.x0, f.z1],
      [f.x0, f.z1, f.x0, f.z0],
    ];
    for (const [ax, az, bx, bz] of edges) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.floor(len / 4.1);
      const rot = Math.atan2(-(bz - az), bx - ax);
      for (let i = 0; i < n; i++) {
        if (i % 9 === 4) continue; // barrières ouvertes
        const t = (i + 0.5) / n;
        tryPlace('rail_fence', ax + (bx - ax) * t, az + (bz - az) * t, rot, { road: 1.5, slope: 2, gap: 0.02 });
      }
    }
    if (f.kind === 'wheat') {
      for (let i = 0; i < 10; i++) {
        const x = f.x0 + 4 + rng() * (f.x1 - f.x0 - 8);
        const z = f.z0 + 4 + rng() * (f.z1 - f.z0 - 8);
        tryPlace('haybale', x, z, rng() * 6, { road: 2, slope: 3 });
      }
    }
  }

  /** Maisons le long d'une route, entre deux abscisses curvilignes (m), des deux côtés. */
  const roadside = (id, s0, s1, spacing, prob, assets, opts = {}) => {
    const road = roadById.get(id);
    if (!road) return;
    let s = 0;
    let next = s0;
    let side = 1;
    for (let i = 1; i < road.xs.length; i++) {
      s += Math.hypot(road.xs[i] - road.xs[i - 1], road.zs[i] - road.zs[i - 1]);
      if (s < next) continue;
      if (s > s1) break;
      next = s + spacing * (0.8 + rng() * 0.4);
      side = opts.side ?? -side;
      if (rng() > prob) continue;
      let dx = road.xs[Math.min(i + 1, road.xs.length - 1)] - road.xs[i - 1];
      let dz = road.zs[Math.min(i + 1, road.xs.length - 1)] - road.zs[i - 1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const nx = -dz * side;
      const nz = dx * side;
      const asset = pick(assets);
      const spec = KIT_SPECS[asset];
      const off = road.width / 2 + (spec.fp[3] - spec.d / 2) + spec.d / 2 + (opts.setback ?? 6);
      const x = road.xs[i] + nx * off;
      const z = road.zs[i] + nz * off;
      const look = asset === 'chalet' ? { colors: { roof: pick(['#5A5A62', '#3F4A5A', '#7A3B2E']), shutter: pick(SHUTTER_COLORS) }, lit: [rng() < 0.6, rng() < 0.4] } : houseLook();
      tryPlace(asset, x, z, facing(-nx, -nz), { road: 3, slope: opts.slope ?? 4 }, look);
      if (opts.mailbox) {
        tryPlace('mailbox', road.xs[i] + nx * (road.width / 2 + 1.5) + dx * 4, road.zs[i] + nz * (road.width / 2 + 1.5) + dz * 4, facing(-nx, -nz), { road: 0.5, slope: 2 });
      }
    }
  };
  const roadLength = (id) => {
    const r = roadById.get(id);
    let s = 0;
    for (let i = 1; i < r.xs.length; i++) s += Math.hypot(r.xs[i] - r.xs[i - 1], r.zs[i] - r.zs[i - 1]);
    return s;
  };
  // hameau des sables (route des sables) et sorties du village
  roadside('route-ouest', 70, 260, 24, 0.85, ['house_a', 'house_b', 'house_d', 'farmhouse'], { mailbox: true });
  roadside('route-nord', 40, 170, 30, 0.6, ['house_b', 'house_d', 'house_a'], { mailbox: true });
  roadside('route-sud', 50, 120, 26, 0.7, ['house_a', 'house_b', 'house_d'], { mailbox: true });
  roadside('route-est', 120, 200, 30, 0.6, ['house_b', 'house_d'], { mailbox: true });
  // maisons isolées le long des grandes routes
  roadside('voie', 0, roadLength('voie'), 230, 0.55, ['farmhouse', 'house_b', 'house_d'], { setback: 14, mailbox: true });
  roadside('lac', 0, roadLength('lac'), 160, 0.35, ['house_b', 'lakehouse'], { setback: 8, side: -1 });

  // --- Lac : maisons, pontons, hangars à bateaux, phare, plage ---------------------------------
  const shoreToward = (x, z, dx, dz, max = 60) => {
    for (let d = 0; d < max; d += 0.5) {
      const px = x + dx * d;
      const pz = z + dz * d;
      if (data.heightAt(px, pz) < WORLD.waterLevel + 0.35) return d;
    }
    return null;
  };
  // rive nord : on cherche des emplacements libres entre la route et l'eau, face au lac (sud)
  const lakeSpots = [];
  for (let hx = 320; hx <= 630 && lakeSpots.length < 6; hx += 6) {
    if (lakeSpots.some((p) => Math.abs(p - hx) < 34)) continue;
    for (let hz = 46; hz >= 20; hz -= 3) {
      if (!fits('lakehouse', hx, hz, 0, { road: 4, slope: 2.5 })) continue;
      const d = shoreToward(hx + 2.5, hz + 9, 0, 1, 30);
      if (d == null || d > 22) continue;
      lakeSpots.push(hx);
      lakeSpots[`z${hx}`] = hz;
      break;
    }
  }
  for (const hx of lakeSpots) {
    const hz = lakeSpots[`z${hx}`];
    const house = place('lakehouse', hx, hz, 0, { colors: { roof: pick(ROOF_COLORS), white: pick(['#F3EFE6', '#DCE6EA', '#F2E3C8']) }, lit: [rng() < 0.6, rng() < 0.5] });
    if (!house) continue;
    const d = shoreToward(hx + 2.5, hz + 9, 0, 1);
    if (d == null) continue;
    const pz = hz + 9 + d - 1.0;
    place('pier', hx + 2.5, pz, Math.PI, { y: WORLD.waterLevel + 0.55 });
    if (rng() < 0.6) {
      const bx = hx - 4.5;
      const bz = pz + 4.5;
      if (lakeFactor(bx, bz + 4) > 0.02) place('boathouse', bx, bz, Math.PI, { y: WORLD.waterLevel - 0.1 });
    }
  }
  place('lighthouse', L.lighthouse.x, L.lighthouse.z, 0);
  for (let i = 0; i < 5; i++) {
    tryPlace('picnic', 395 + i * 11 + rng() * 3, 300 + rng() * 6, rng() * 3, { road: 2, slope: 2 });
  }

  // --- Montagne : chalets là où le sol est assez plat -----------------------------------------
  let chalets = 0;
  for (let t = 0; t < 900 && chalets < 10; t++) {
    const x = -260 + rng() * 520;
    const z = -640 + rng() * 380;
    const near = data.nearestRoad(x, z, 45);
    if (!near || near.road.def.kind !== 'col' || near.d < 12) continue;
    const rot = facing(near.x - x, near.z - z);
    const look = { colors: { roof: pick(['#5A5A62', '#3F4A5A', '#7A3B2E']), shutter: pick(SHUTTER_COLORS), wood: pick(WOOD_COLORS) }, lit: [rng() < 0.6, rng() < 0.4] };
    if (tryPlace('chalet', x, z, rot, { road: 5, slope: 4.5, gap: 4 }, look)) {
      chalets++;
      const [wx, wz] = localToWorld(x, z, rot, -9, 0);
      tryPlace('picnic', wx, wz, rot, { road: 2, slope: 2.5 });
    }
  }

  // --- Plateau est : parc éolien -----------------------------------------------------------------
  const turbines = [];
  for (const [x, z] of [[650, -470], [680, -510], [712, -478], [760, -505], [792, -455], [760, -395], [700, -380], [655, -415], [805, -520]]) {
    const yaw = -0.6 + (rng() - 0.5) * 0.3; // face au vent dominant (sud-ouest)
    const t = tryPlace('turbine', x, z, yaw, { road: 6, slope: 12 });
    if (t) {
      t.spin = rng() * Math.PI * 2;
      t.speed = 0.5 + rng() * 0.25;
      turbines.push(t);
    }
  }

  // --- Zone industrielle (rue des entrepôts) --------------------------------------------------
  for (const [x, z, rot] of [[-212, -112, 0], [-262, -112, 0], [-305, -112, 0], [-232, -68, Math.PI]]) {
    tryPlace('warehouse', x, z, rot, { road: 1, slope: 5 }, { colors: { wall: pick(['#C9CED6', '#E3DED3', '#9FB3C8', '#D8D2C4']) }, lit: [rng() < 0.7, true] });
  }
  // parc à conteneurs (empilés sur deux niveaux)
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 4; j++) {
      const x = -320 + j * 7.2;
      const z = -76 + i * 3.1;
      const base = tryPlace('container', x, z, 0, { road: 1, slope: 2, gap: 0.05 }, { colors: { wall: pick(CONTAINER_COLORS) } });
      if (base && rng() < 0.55) {
        structures.push({ asset: 'container', x, z, rot: rng() < 0.5 ? 0 : Math.PI, y: base.y + 2.62, colors: { wall: pick(CONTAINER_COLORS) } });
      }
    }
  }
  for (const [x, z] of [[-272, -58], [-272, -64], [-195, -60]]) tryPlace('tank', x, z, 0, { road: 1, slope: 3 });
  tryPlace('water_tower', -345, -118, 0, { road: 2, slope: 5 });
  furnish(roadById.get('rue-entrepots'), 30, 1.4, 'lamp', 10);

  // --- Plaine de sable : tribune, tour de contrôle, séparateurs, pneus, drapeaux ---------------
  tryPlace('grandstand', -560, -190, 0, { road: 4, slope: 3 });
  tryPlace('grandstand', -470, -170, -0.35, { road: 4, slope: 3 });
  tryPlace('tower', -430, -120, -0.9, { road: 4, slope: 3 });
  for (let x = -672; x <= -478; x += 4.05) tryPlace('barrier', x, -170, 0, { road: 3, slope: 2, gap: 0.02 });
  for (const zone of DRIFT_ZONES) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const r = zone.r + 6;
      tryPlace(i % 2 ? 'tires' : 'barrels', zone.x + Math.cos(a) * r, zone.z + Math.sin(a) * r, rng() * 6, { road: 3, slope: 2 });
    }
    tryPlace('flagpole', zone.x + zone.r + 8, zone.z, 0, { road: 3, slope: 2 }, { colors: { accent: '#F26B3A' } });
  }

  // --- Voie rapide : panneaux publicitaires --------------------------------------------------
  const billboards = [];
  {
    const road = roadById.get('voie');
    let s = 0;
    let next = 120;
    let side = 1;
    for (let i = 1; i < road.xs.length; i++) {
      s += Math.hypot(road.xs[i] - road.xs[i - 1], road.zs[i] - road.zs[i - 1]);
      if (s < next) continue;
      next = s + 260;
      side = -side;
      const dx = road.xs[i] - road.xs[i - 1];
      const dz = road.zs[i] - road.zs[i - 1];
      const l = Math.hypot(dx, dz) || 1;
      const nx = (-dz / l) * side;
      const nz = (dx / l) * side;
      const x = road.xs[i] + nx * (road.width / 2 + 9);
      const z = road.zs[i] + nz * (road.width / 2 + 9);
      // panneau tourné vers les voitures qui arrivent (en biais par rapport à la route)
      const rot = facing(-nx * 0.6 - (dx / l) * 0.8 * side, -nz * 0.6 - (dz / l) * 0.8 * side);
      const b = tryPlace('billboard', x, z, rot, { road: 4, slope: 4 });
      if (b) {
        b.ad = billboards.length;
        billboards.push(b);
      }
    }
  }

  // --- Réseau électrique : poteaux bois le long des routes, pylônes en ligne droite ---------
  const powerLines = [];
  const poleLine = (id, s0, s1, spacing, offset) => {
    const road = roadById.get(id);
    if (!road) return;
    const line = [];
    let s = 0;
    let next = s0;
    for (let i = 1; i < road.xs.length; i++) {
      s += Math.hypot(road.xs[i] - road.xs[i - 1], road.zs[i] - road.zs[i - 1]);
      if (s < next) continue;
      if (s > s1) break;
      next = s + spacing;
      const dx = road.xs[i] - road.xs[i - 1];
      const dz = road.zs[i] - road.zs[i - 1];
      const l = Math.hypot(dx, dz) || 1;
      const x = road.xs[i] + (-dz / l) * (road.width / 2 + offset);
      const z = road.zs[i] + (dx / l) * (road.width / 2 + offset);
      const p = tryPlace('power_pole', x, z, Math.atan2(-dz, dx) + Math.PI / 2, { road: 2, slope: 6, gap: 0.2 });
      if (p) line.push(p);
      else if (line.length > 1) {
        powerLines.push({ kind: 'pole', items: line.splice(0) });
      } else line.length = 0;
    }
    if (line.length > 1) powerLines.push({ kind: 'pole', items: line });
  };
  poleLine('route-nord', 30, 520, 38, 4);
  poleLine('route-sud', 20, 270, 38, 4);
  poleLine('route-ouest', 20, 470, 38, 4.5);
  poleLine('route-est', 20, 290, 40, -4.5);
  {
    const line = [];
    const a = [705, -350];
    const b = [-40, 175];
    const n = 13;
    const rot = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    for (let i = 0; i <= n; i++) {
      const x = a[0] + ((b[0] - a[0]) * i) / n;
      const z = a[1] + ((b[1] - a[1]) * i) / n;
      const p = tryPlace('pylon', x, z, rot + Math.PI / 2, { road: 5, slope: 14, ignorePads: true });
      if (p) line.push(p);
    }
    powerLines.push({ kind: 'pylon', items: line });
  }

  for (const s of structures) if (s.y === undefined) s.y = baseHeight(s.asset, s.x, s.z, s.rot);

  // --- Cônes de la plaine de sable (dynamiques, renversables) ----------------------------------
  const cones = [];
  for (let x = -680; x <= -470; x += 15) cones.push({ x, z: -160 + (Math.round((x + 680) / 15) % 2) * 6 });
  for (const zone of DRIFT_ZONES) {
    const count = Math.round((Math.PI * 2 * zone.r) / 13);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      cones.push({ x: zone.x + Math.cos(a) * zone.r, z: zone.z + Math.sin(a) * zone.r });
    }
  }
  for (const c of cones) c.y = data.heightAt(c.x, c.z);

  // --- Arbres, rochers, buissons -----------------------------------------------------------------
  const trees = [];
  const rocks = [];
  const bushes = [];
  for (const t of gardenTrees) {
    const s = 0.85 + rng() * 0.4;
    trees.push({ x: t.x, y: data.heightAt(t.x, t.z), z: t.z, s, rot: rng() * Math.PI * 2, type: t.type, tint: rng() });
    obstacles.push({ x: t.x, z: t.z, r: 0.9 * s, kind: 'tree' });
  }
  // Alignements de peupliers le long des routes de campagne
  for (const [id, s0, s1] of [['route-sud', 130, 270], ['route-est', 40, 120], ['route-nord', 200, 330], ['route-ouest', 280, 470]]) {
    const road = roadById.get(id);
    let s = 0;
    let next = s0;
    for (let i = 1; i < road.xs.length; i++) {
      s += Math.hypot(road.xs[i] - road.xs[i - 1], road.zs[i] - road.zs[i - 1]);
      if (s < next) continue;
      if (s > s1) break;
      next = s + 13;
      const dx = road.xs[i] - road.xs[i - 1];
      const dz = road.zs[i] - road.zs[i - 1];
      const l = Math.hypot(dx, dz) || 1;
      for (const side of [-1, 1]) {
        const x = road.xs[i] + (-dz / l) * side * (road.width / 2 + 7.5);
        const z = road.zs[i] + (dx / l) * side * (road.width / 2 + 7.5);
        if (rects.hitsCircle(x, z, 2) || !coinClear(x, z, 2) || !roadClear(x, z, 5) || inField(x, z, 1)) continue;
        const sc = 0.9 + rng() * 0.25;
        trees.push({ x, y: data.heightAt(x, z), z, s: sc, rot: rng() * 6.28, type: 'poplar', tint: rng() });
        obstacles.push({ x, z, r: 0.7 * sc, kind: 'tree' });
      }
    }
  }

  const half = WORLD.size / 2 - 20;
  const step = 10;
  for (let gz = -half; gz <= half; gz += step) {
    for (let gx = -half; gx <= half; gx += step) {
      const x = gx + (rng() - 0.5) * step * 0.9;
      const z = gz + (rng() - 0.5) * step * 0.9;
      const r = rng();
      const h = data.heightAt(x, z);
      if (h < WORLD.waterLevel + 0.9 || lakeFactor(x, z) > 0.02) continue;
      if (inSand(x, z, 20)) continue;
      if (inVillage(x, z) || inStation(x, z) || inField(x, z, 2)) continue;
      const n = data.normalAt(x, z);
      const slope = (Math.acos(n.y) * 180) / Math.PI;
      const surf = data.surfaceAt(x, z);
      const forest = fbm(x / 170, z / 170, WORLD.seed + 5, 3);
      const mountain = smoothstep(18, 60, h);
      // Densité : forêts en taches, plus denses sur les pentes de montagne
      let p = 0.035 + 0.45 * smoothstep(0.05, 0.45, forest) + 0.25 * mountain;
      if (h > 118) p = 0; // limite des arbres
      if (surf === 'sand' || surf === 'snow') p = 0;
      if (slope > 34) p = 0;
      if (r < p && roadClear(x, z, 5.5) && coinClear(x, z, 2) && padClear(x, z, 6) && !rects.hitsCircle(x, z, 2.5)) {
        const pine = h > 22 || forest > 0.32 || rng() < 0.3;
        let type = pine ? 'pine' : 'oak';
        if (!pine && rng() < 0.3) type = 'birch';
        else if (pine && h < 30 && rng() < 0.12) type = 'birch';
        const s = 0.75 + rng() * 0.75;
        trees.push({ x, y: h, z, s, rot: rng() * Math.PI * 2, type, tint: rng() });
        obstacles.push({ x, z, r: 0.9 * s, kind: 'tree' });
        continue;
      }
      // Rochers : pentes, altitude et montagnes de bordure
      const rockP = slope > 22 || h > 64 ? 0.09 : 0.006;
      if (rng() < rockP && roadClear(x, z, 4) && coinClear(x, z, 3) && padClear(x, z, 4) && !rects.hitsCircle(x, z, 3)) {
        const size = h > 120 ? 2 + rng() * 5 : 0.9 + rng() * 2.6;
        rocks.push({ x, y: h, z, s: size, rot: rng() * Math.PI * 2, tilt: rng(), type: Math.floor(rng() * 3) });
        obstacles.push({ x, z, r: size * 0.8, kind: 'rock' });
        continue;
      }
      // Buissons décoratifs (sans collision)
      if (surf === 'grass' && slope < 26 && rng() < 0.07 * decorDensity && roadClear(x, z, 2) && !rects.hitsCircle(x, z, 1)) {
        bushes.push({ x, y: h, z, s: 0.6 + rng() * 0.8, rot: rng() * Math.PI * 2, tint: rng() });
      }
    }
  }

  // Ancienne interface : liste des bâtiments (pour les outils qui en ont besoin)
  const buildings = structures.filter((s) => !KIT_SPECS[s.asset].small);
  const count = (a) => structures.filter((s) => s.asset === a).length;
  // rien ne pousse dans les couloirs des rampes
  for (const list of [trees, rocks, bushes]) {
    for (let k = list.length - 1; k >= 0; k--) if (inRampCorridor(list[k].x, list[k].z, 2.5)) list.splice(k, 1);
  }

  return {
    structures,
    buildings,
    turbines,
    billboards,
    powerLines,
    trees,
    rocks,
    bushes,
    cones,
    obstacles,
    counts: {
      structures: structures.length,
      buildings: buildings.length,
      houses: ['house_a', 'house_b', 'house_c', 'house_d', 'shop_a', 'shop_b', 'apartment', 'farmhouse', 'chalet', 'lakehouse'].reduce((s, a) => s + count(a), 0),
      chalets: count('chalet'),
      turbines: turbines.length,
      trees: trees.length,
      rocks: rocks.length,
      bushes: bushes.length,
      cones: cones.length,
    },
  };
}
