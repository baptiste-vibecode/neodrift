// Disposition du décor (sans rendu) : maisons du village, station-service, garage, arbres,
// rochers, buissons et cônes. Calculée de façon déterministe (graine fixe) pour que la map
// soit identique pour tous. Utilisée par Props.js (affichage + collisions) et par les scripts.

import { WORLD } from '../config/settings.js';
import { createRng, fbm, smoothstep } from '../utils/math.js';
import { lakeFactor, SAND_PLAIN, PADS } from './heightmap.js';
import { COLLECTIBLE_SPOTS } from './collectibleSpots.js';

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
};

const HOUSE_COLORS = ['#F2A07B', '#F5D94A', '#EDE3D1', '#6BA368', '#F26B3A', '#C9A36B', '#D98C74', '#E9C46A', '#B8D0C8'];
const ROOF_COLORS = ['#7A3B2E', '#5A5A62', '#8C4A32', '#3F4A5A'];

/**
 * @param {object} data  données du relief (buildWorldData)
 * @param {number} decorDensity  densité des éléments purement décoratifs (buissons), selon la qualité
 */
export function buildPropLayout(data, decorDensity = 1) {
  const rng = createRng(WORLD.seed ^ 0x5eed);
  const buildings = [];
  const obstacles = []; // { x, z, r } pour les tests de placement

  const roadClear = (x, z, margin) => {
    const near = data.nearestRoad(x, z, 40);
    return !near || near.d > near.road.width / 2 + margin;
  };

  // --- Village ---------------------------------------------------------------------------------
  const blocks = [
    { x0: -285, x1: -195, z0: 255, z1: 325 },
    { x0: -185, x1: -95, z0: 255, z1: 325 },
    { x0: -285, x1: -195, z0: 335, z1: 405 },
    { x0: -185, x1: -95, z0: 335, z1: 405 },
    { x0: -368, x1: -295, z0: 335, z1: 405 },
    { x0: -85, x1: -36, z0: 255, z1: 325 },
    { x0: -85, x1: -36, z0: 335, z1: 405 },
    { x0: -280, x1: -200, z0: 218, z1: 245 }, // rangée au nord de la rue haute
    { x0: -180, x1: -98, z0: 218, z1: 245 },
    { x0: -280, x1: -200, z0: 415, z1: 442 },
    { x0: -180, x1: -98, z0: 415, z1: 442 },
  ];
  for (const b of blocks) {
    const SETBACK = 3.5; // trottoir entre la chaussée et les façades
    const depth = Math.min(11, (b.z1 - b.z0) / 2 - SETBACK - 0.5);
    // rangée côté nord (façade vers le nord) et rangée côté sud (façade vers le sud)
    for (const side of [-1, 1]) {
      if (b.z1 - b.z0 < 30 && side === 1 && b.z0 > 400) continue;
      if (b.z1 - b.z0 < 30 && side === -1 && b.z1 < 250) continue;
      let x = b.x0 + 2.5;
      while (x < b.x1 - 10) {
        const w = 9 + rng() * 5;
        if (x + w > b.x1 - 2.5) break;
        const d = Math.min(depth, 8 + rng() * 3);
        const zc = side < 0 ? b.z0 + d / 2 + SETBACK : b.z1 - d / 2 - SETBACK;
        const house = {
          type: 'house',
          x: x + w / 2,
          z: zc,
          w,
          d,
          h: 4.5 + rng() * 4,
          rot: 0,
          color: HOUSE_COLORS[Math.floor(rng() * HOUSE_COLORS.length)],
          roofColor: ROOF_COLORS[Math.floor(rng() * ROOF_COLORS.length)],
          roof: rng() < 0.65 ? 'gable' : 'flat',
        };
        const clearOfCoins = COLLECTIBLE_SPOTS.every(
          (c) => Math.abs(c.x - house.x) > w / 2 + 4 || Math.abs(c.z - house.z) > d / 2 + 4,
        );
        if (clearOfCoins) buildings.push(house);
        x += w + 2 + rng() * 4;
      }
    }
  }
  const g = LANDMARKS.garage;
  buildings.push({ type: 'garage', x: g.x, z: g.z, w: g.w, d: g.d, h: g.h, rot: 0, color: '#E9E4DA', roofColor: '#3F4A5A', roof: 'flat' });
  const st = LANDMARKS.station;
  buildings.push({ type: 'stationShop', x: st.shopX, z: st.shopZ, w: 13, d: 8, h: 4.2, rot: 0, color: '#EDE3D1', roofColor: '#F26B3A', roof: 'flat' });

  for (const b of buildings) {
    b.y = data.heightAt(b.x, b.z);
    obstacles.push({ x: b.x, z: b.z, r: Math.hypot(b.w, b.d) / 2, kind: 'building' });
  }

  // --- Cônes de la plaine de sable (dynamiques, renversables) ------------------------------------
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

  // --- Arbres -----------------------------------------------------------------------------------
  const trees = [];
  const rocks = [];
  const bushes = [];
  const coinClear = (x, z, r) => COLLECTIBLE_SPOTS.every((c) => Math.hypot(c.x - x, c.z - z) > r + 3);
  const padClear = (x, z, m) => PADS.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + m);
  const inVillage = (x, z) => x > -385 && x < -20 && z > 210 && z < 450;
  const inStation = (x, z) => Math.abs(x - st.x) < 30 && Math.abs(z - (st.z + 10)) < 26;
  const half = WORLD.size / 2 - 20;
  const step = 10;
  for (let gz = -half; gz <= half; gz += step) {
    for (let gx = -half; gx <= half; gx += step) {
      const x = gx + (rng() - 0.5) * step * 0.9;
      const z = gz + (rng() - 0.5) * step * 0.9;
      const r = rng();
      const h = data.heightAt(x, z);
      if (h < WORLD.waterLevel + 0.9 || lakeFactor(x, z) > 0.02) continue;
      if (Math.hypot(x - SAND_PLAIN.x, z - SAND_PLAIN.z) < SAND_PLAIN.r + 20) continue;
      if (inVillage(x, z) || inStation(x, z)) continue;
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
      if (r < p && roadClear(x, z, 5.5) && coinClear(x, z, 2) && padClear(x, z, 6)) {
        const pine = h > 22 || forest > 0.32 || rng() < 0.35;
        const s = 0.75 + rng() * 0.75;
        trees.push({ x, y: h, z, s, rot: rng() * Math.PI * 2, type: pine ? 'pine' : 'round', tint: rng() });
        obstacles.push({ x, z, r: 0.9 * s, kind: 'tree' });
        continue;
      }
      // Rochers : pentes, altitude et montagnes de bordure
      const rockP = slope > 22 || h > 64 ? 0.09 : 0.006;
      if (rng() < rockP && roadClear(x, z, 4) && coinClear(x, z, 3) && padClear(x, z, 4)) {
        const size = h > 120 ? 2 + rng() * 5 : 0.9 + rng() * 2.6;
        rocks.push({ x, y: h, z, s: size, rot: rng() * Math.PI * 2, tilt: rng() });
        obstacles.push({ x, z, r: size * 0.8, kind: 'rock' });
        continue;
      }
      // Buissons décoratifs (sans collision)
      if (surf === 'grass' && slope < 26 && rng() < 0.07 * decorDensity && roadClear(x, z, 2)) {
        bushes.push({ x, y: h, z, s: 0.6 + rng() * 0.8, rot: rng() * Math.PI * 2, tint: rng() });
      }
    }
  }

  return {
    buildings,
    trees,
    rocks,
    bushes,
    cones,
    obstacles,
    counts: { trees: trees.length, rocks: rocks.length, buildings: buildings.length, bushes: bushes.length, cones: cones.length },
  };
}
