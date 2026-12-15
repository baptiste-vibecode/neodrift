// Disposition du décor des mondes de course : forêts, rochers, villages, ferme, vignes, télésiège,
// panneaux de virage, piquets à neige, anneaux, îles flottantes…
// Module pur et déterministe (graine fixe) : le jeu et le bot de course obtiennent exactement
// le même décor, donc les mêmes obstacles.
//
// Résultat : { items: [{ m, x, y, z, rot, s, tilt? }], colliders: [...], cables: [[x,y,z]...] }

import { fbm, smoothstep } from '../utils/math.js';
import { STAGE_KIT } from './stageKit.js';
import { riverX } from './stageDefs.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map();

/** Décor d'un monde (calculé une fois). */
export function layoutStageDecor(data) {
  const id = data.stage.id;
  if (cache.has(id)) return cache.get(id);
  const L = new Layout(data);
  if (id === 'neige') snowLayout(L);
  else if (id === 'automne') autumnLayout(L);
  else dreamLayout(L);
  const out = { items: L.items, colliders: L.colliders, cables: L.cables };
  cache.set(id, out);
  return out;
}

class Layout {
  constructor(data) {
    this.data = data;
    this.def = data.stage;
    this.road = data.roads[0];
    this.hw = this.road.width / 2;
    this.items = [];
    this.colliders = [];
    this.cables = [];
    this.rand = rng(this.def.seed * 7 + 3);
    // occupation grossière (cases de 4 m) pour éviter les chevauchements
    this.taken = new Set();
    this._frames();
  }

  /** Repère de la route à chaque échantillon : direction, droite, courbure signée. */
  _frames() {
    const r = this.road;
    const n = r.xs.length;
    this.dir = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      const dx = r.xs[b] - r.xs[a];
      const dz = r.zs[b] - r.zs[a];
      const l = Math.hypot(dx, dz) || 1;
      this.dir.push([dx / l, dz / l]);
    }
    // courbure signée sur ±8 m (> 0 : virage à droite)
    this.curv = new Float32Array(n);
    for (let i = 4; i < n - 4; i++) {
      const [ax, az] = this.dir[i - 4];
      const [bx, bz] = this.dir[i + 4];
      const cross = ax * bz - az * bx;
      const ang = Math.atan2(cross, ax * bx + az * bz);
      this.curv[i] = ang / (r.s[i + 4] - r.s[i - 4]);
    }
  }

  /** Point à l'abscisse s, décalé de `off` mètres vers la droite de la route. */
  at(s, off = 0) {
    const r = this.road;
    const i = Math.max(0, Math.min(r.xs.length - 1, Math.round(s / 2)));
    const [dx, dz] = this.dir[i];
    // droite = (-dz, dx) (x vers l'est, z vers le sud)
    return { x: r.xs[i] - dz * off, z: r.zs[i] + dx * off, y: r.ys[i], dx, dz, i, heading: Math.atan2(dx, dz), bridge: r.bridge[i] };
  }

  roadDist(x, z) {
    const n = this.data.nearestRoad(x, z, 120);
    return n ? n.d : Infinity;
  }

  free(x, z, r = 2) {
    const k = r > 3 ? 2 : 1;
    const cx = Math.floor(x / 4);
    const cz = Math.floor(z / 4);
    for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) if (this.taken.has((cx + i) * 100000 + cz + j)) return false;
    return true;
  }

  occupy(x, z, r = 2) {
    const k = Math.ceil(r / 4);
    const cx = Math.floor(x / 4);
    const cz = Math.floor(z / 4);
    for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) this.taken.add((cx + i) * 100000 + cz + j);
  }

  /** Ajoute un modèle (y au sol par défaut) et ses volumes de collision s'il est près de la route. */
  add(m, x, z, rot = 0, s = 1, opts = {}) {
    const y = opts.y ?? this.data.heightAt(x, z) - (opts.sink ?? 0.05);
    const it = { m, x, y, z, rot, s };
    if (opts.tilt) it.tilt = opts.tilt;
    if (opts.spin) it.spin = opts.spin;
    if (opts.bob) it.bob = opts.bob;
    this.items.push(it);
    const spec = STAGE_KIT[m];
    if (spec?.col && (opts.collide || this.roadDist(x, z) < 70)) {
      const c = Math.cos(rot);
      const sn = Math.sin(rot);
      for (const v of spec.col) {
        const lx = v[1] * s;
        const lz = v[2] * s;
        const wx = x + lx * c + lz * sn;
        const wz = z - lx * sn + lz * c;
        if (v[0] === 'cyl') this.colliders.push({ type: 'cyl', x: wx, y: y + (v[4] * s) / 2 - 0.5, z: wz, r: v[3] * s, h: v[4] * s + 1 });
        else this.colliders.push({ type: 'box', x: wx, y: y + v[4] * s - 0.6, z: wz, hx: v[3] * s, hy: v[4] * s + 0.6, hz: v[5] * s, rot });
      }
    }
    return it;
  }

  /** Semis sur une grille irrégulière : `pick(x, z, info)` renvoie un modèle (ou null). */
  scatter(spacing, pick, seed = 1) {
    const rand = rng(this.def.seed + seed * 101);
    const { cx, cz, half } = this.data;
    for (let gz = -half + spacing / 2; gz < half; gz += spacing) {
      for (let gx = -half + spacing / 2; gx < half; gx += spacing) {
        const x = cx + gx + (rand() - 0.5) * spacing * 0.9;
        const z = cz + gz + (rand() - 0.5) * spacing * 0.9;
        const lx = x - cx;
        const lz = z - cz;
        const d = this.roadDist(x, z);
        if (d < this.hw + 3.5) continue;
        const h = this.data.heightAt(x, z);
        const surf = this.data.surfaceAt(x, z);
        const r = rand();
        const res = pick(x, z, { lx, lz, d, h, surf, r, rand });
        if (!res) continue;
        const [m, s = 0.85 + rand() * 0.45, opts = {}] = Array.isArray(res) ? res : [res];
        if (!this.free(x, z, 1.5)) continue;
        this.occupy(x, z, 1.5);
        this.add(m, x, z, rand() * Math.PI * 2, s, opts);
      }
    }
  }

  /** Panneaux à chevrons à l'extérieur des virages serrés (rayon < rMax). */
  chevrons(model, rMax = 60, every = 9) {
    const r = this.road;
    let last = -1e9;
    for (let i = 6; i < r.xs.length - 6; i++) {
      const k = this.curv[i];
      if (Math.abs(k) < 1 / rMax || r.s[i] - last < every) continue;
      last = r.s[i];
      // virage à droite (k > 0) : extérieur à gauche
      const side = k > 0 ? -1 : 1;
      const p = this.at(r.s[i], side * (this.hw + (r.bridge[i] ? 0.6 : 2.8)));
      // le panneau fait face aux voitures qui arrivent
      this.add(model, p.x, p.z, p.heading + Math.PI, 1, r.bridge[i] ? { y: p.y } : {});
    }
  }

  /** Objets de bord de route tous les `every` m (des deux côtés si `both`). */
  edge(model, every, off, { both = true, from = 0, to = Infinity, skipBridge = true, jitter = 0, chance = 1, rotate = Math.PI / 2 } = {}) {
    const r = this.road;
    const end = Math.min(to, r.s[r.xs.length - 1]);
    for (let s = from; s < end; s += every) {
      for (const side of both ? [-1, 1] : [1]) {
        if (this.rand() > chance) continue;
        const o = off + (this.rand() - 0.5) * jitter;
        const p = this.at(s, side * o);
        if (skipBridge && p.bridge) continue;
        this.add(model, p.x, p.z, p.heading + rotate + (side < 0 ? Math.PI : 0), 1, p.bridge ? { y: p.y } : {});
      }
    }
  }

  /** Bâtiment posé à `off` m de la route (façade tournée vers elle). */
  building(model, s, off, r = 8) {
    const p = this.at(s, off);
    if (this.roadDist(p.x, p.z) < this.hw + r * 0.8) return null;
    const face = Math.atan2(-(p.x - this.at(s).x), -(p.z - this.at(s).z)); // +Z du modèle vers la route
    this.occupy(p.x, p.z, r);
    return this.add(model, p.x, p.z, face, 1, { collide: true, sink: 0.3 });
  }
}

// --- Neige ---------------------------------------------------------------------------------------

function snowLayout(L) {
  const d = L.def;
  const { cx, cz } = L.data;
  const len = L.road.s[L.road.xs.length - 1];
  // chalets du village d'arrivée et cabane du départ
  const hut = L.building('n_hut', 18, -(L.hw + 9), 6);
  if (hut) L.add('n_snowman', hut.x + 6, hut.z + 3, 0.6, 1);
  let side = 1;
  for (let s = len - 330; s < len + 20; s += 52) {
    L.building('n_chalet', s, side * (L.hw + 15 + L.rand() * 8), 10);
    side = -side;
  }
  for (let s = len - 220; s < len; s += 70) {
    const p = L.at(s, (L.rand() > 0.5 ? 1 : -1) * (L.hw + 6));
    L.add('n_snowman', p.x, p.z, L.rand() * 6, 0.9 + L.rand() * 0.3);
  }
  // chalets isolés au bord du lac gelé
  for (const s of [1640, 1790]) L.building('n_chalet', s, -(L.hw + 22), 10);
  // lanternes sur le dernier kilomètre et au départ
  L.edge('n_lantern', 34, L.hw + 2.2, { from: len - 420 });
  L.edge('n_lantern', 30, L.hw + 2.2, { to: 120 });
  // piquets à neige orange le long de toute la route, congères
  L.edge('n_pole', 22, L.hw + 1.7, { from: 10 });
  L.edge('n_drift', 26, L.hw + 3.2, { jitter: 1.5, chance: 0.55 });
  L.chevrons('n_chevron', 70);
  // barrières à neige sur les crêtes exposées
  L.edge('n_fence', 6.4, L.hw + 6, { from: 140, to: 360, both: false });
  L.edge('n_fence', 6.4, L.hw + 6, { from: 1180, to: 1400, both: false });
  // télésiège : pylônes, câbles et sièges, au-dessus du flanc est
  const A = { x: cx + 150, z: cz - 240 };
  const B = { x: cx + 455, z: cz - 470 };
  const span = Math.hypot(B.x - A.x, B.z - A.z);
  const head = Math.atan2(B.x - A.x, B.z - A.z);
  const n = Math.round(span / 58);
  const tops = [];
  for (let k = 0; k <= n; k++) {
    const x = A.x + ((B.x - A.x) * k) / n;
    const z = A.z + ((B.z - A.z) * k) / n;
    const y = L.data.heightAt(x, z);
    L.add('n_pylon', x, z, head, 1, { collide: true, sink: 0.4 });
    L.occupy(x, z, 3);
    tops.push({ x, y: y + 10.3, z });
  }
  for (const s of [-1, 1]) {
    const ox = Math.cos(head) * 2.8 * s;
    const oz = -Math.sin(head) * 2.8 * s;
    const line = [];
    for (let k = 0; k < tops.length - 1; k++) {
      const a = tops[k];
      const b = tops[k + 1];
      for (let j = 0; j < 8; j++) {
        const t = j / 8;
        const sag = Math.sin(t * Math.PI) * 1.2;
        line.push([a.x + (b.x - a.x) * t + ox, a.y + (b.y - a.y) * t - sag, a.z + (b.z - a.z) * t + oz]);
      }
    }
    const last = tops[tops.length - 1];
    line.push([last.x + ox, last.y, last.z + oz]);
    L.cables.push(line);
    // sièges accrochés au câble
    for (let k = 3; k < line.length - 2; k += 3) {
      const [x, y, z] = line[k];
      L.add('n_chair', x, z, head, 1, { y: y + 0.05 });
    }
  }
  // pics de glace autour du lac gelé
  const lake = d.ice;
  for (let a = 0; a < Math.PI * 2; a += 0.11) {
    if (L.rand() > 0.55) continue;
    const q = 1.03 + L.rand() * 0.1;
    const x = cx + lake.x + Math.cos(a) * lake.rx * q;
    const z = cz + lake.z + Math.sin(a) * lake.rz * q;
    if (L.roadDist(x, z) < L.hw + 5) continue;
    L.add('n_ice', x, z, L.rand() * 6, 0.8 + L.rand() * 0.7);
  }
  // forêt de sapins, rochers sur les pentes raides
  L.scatter(7.5, (x, z, o) => {
    if (o.surf === 'ice') return null;
    if (o.surf === 'rock') return o.r < 0.022 ? [o.r < 0.009 ? 'n_rock_b' : 'n_rock_a', 0.7 + o.rand() * 0.8] : null;
    const f = fbm(o.lx / 170, o.lz / 170, d.seed + 50, 3) + 0.35 * fbm(o.lx / 45, o.lz / 45, d.seed + 51, 2);
    let p = smoothstep(-0.25, 0.3, f) * 0.74;
    p *= smoothstep(270, 205, o.h); // limite des arbres
    if (o.d < L.hw + 9) p *= 0.55;
    if (o.d > 420) p *= 0.5;
    if (o.r < p) return [o.r < p * 0.6 ? 'n_pine_a' : 'n_pine_b', 0.8 + o.rand() * 0.6];
    if (o.r > 0.992) return ['n_rock_a', 0.6 + o.rand() * 0.6];
    return null;
  }, 1);
}

// --- Automne -------------------------------------------------------------------------------------

function autumnLayout(L) {
  const d = L.def;
  const { cx, cz } = L.data;
  const len = L.road.s[L.road.xs.length - 1];
  const r = L.road;
  // pont couvert sur le premier passage de la rivière
  let i = 0;
  while (i < r.xs.length && !r.bridge[i]) i++;
  let j = i;
  while (j < r.xs.length && r.bridge[j]) j++;
  if (i < r.xs.length) {
    const p = L.at(r.s[(i + j) >> 1]);
    L.add('a_cover', p.x, p.z, p.heading, 1, { y: p.y + 0.02 });
    L.occupy(p.x, p.z, 14);
  }
  // ferme le long de la grande ligne droite
  const farmS = closestS(L, cx - 130, cz + 200);
  const barn = L.building('a_barn', farmS, L.hw + 26, 12);
  if (barn) {
    L.add('a_silo', barn.x + Math.cos(barn.rot) * 11, barn.z - Math.sin(barn.rot) * 11, 0, 1, { collide: true });
    L.occupy(barn.x + Math.cos(barn.rot) * 11, barn.z - Math.sin(barn.rot) * 11, 4);
  }
  L.building('a_farmhouse', farmS + 55, L.hw + 22, 10);
  L.edge('a_fence', 6.2, L.hw + 3.6, { from: farmS - 90, to: farmS + 120 });
  for (let k = 0; k < 28; k++) {
    const s = farmS - 60 + L.rand() * 200;
    const p = L.at(s, L.hw + 40 + L.rand() * 70);
    if (!L.free(p.x, p.z, 2)) continue;
    L.occupy(p.x, p.z, 2);
    L.add('a_haybale', p.x, p.z, L.rand() * 6, 1);
  }
  const stall = L.at(farmS + 25, L.hw + 6);
  L.add('a_crates', stall.x, stall.z, stall.heading, 1);
  L.add('a_pumpkins', stall.x + 2, stall.z + 1, 0.3, 1);
  const crow = L.at(farmS - 30, -(L.hw + 24));
  L.add('a_scarecrow', crow.x, crow.z, crow.heading, 1);
  for (let k = 0; k < 14; k++) {
    const p = L.at(farmS - 80 + k * 14, -(L.hw + 10 + L.rand() * 30));
    L.add('a_pumpkins', p.x, p.z, L.rand() * 6, 0.8 + L.rand() * 0.5);
  }
  // hameau d'arrivée
  let side = 1;
  for (let s = len - 210; s < len + 30; s += 48) {
    L.building('a_farmhouse', s, side * (L.hw + 16 + L.rand() * 6), 10);
    side = -side;
  }
  L.edge('a_lamp', 32, L.hw + 2.2, { from: len - 260 });
  // murets de pierres et clôtures dans la campagne
  L.edge('a_wall', 6.2, L.hw + 5, { from: 1500, to: 1700, both: false });
  L.edge('a_wall', 6.2, L.hw + 5, { from: 420, to: 560 });
  L.chevrons('a_chevron', 60);
  // feuilles mortes en bord de route
  L.edge('a_leaves', 9, L.hw + 2.4, { jitter: 2.5, chance: 0.45 });
  // vignes : rangs sur le coteau est
  for (let gz = -330; gz < -30; gz += 5) {
    for (let gx = 165; gx < 440; gx += 6.3) {
      const x = cx + gx;
      const z = cz + gz;
      if (Math.abs(gx - riverX(gz)) < 40) continue;
      if (L.roadDist(x, z) < L.hw + 4.5) continue;
      L.add('a_vines', x, z, 0, 1);
      L.occupy(x, z, 1);
    }
  }
  // forêts d'érables, chênes, bouleaux ; bosquets dans les champs
  L.scatter(7, (x, z, o) => {
    if (o.h < 6.2) return null; // rivière
    if (o.lx > 160 && o.lx < 445 && o.lz > -335 && o.lz < -25) return null; // vignes
    const f = fbm(o.lx / 190, o.lz / 190, d.seed + 60, 3) + 0.3 * fbm(o.lx / 50, o.lz / 50, d.seed + 61, 2);
    let p = smoothstep(-0.05, 0.4, f) * 0.6;
    if (o.lx < -250 && o.lz < 0) p = Math.max(p, 0.45); // grande forêt du nord-ouest
    const river = Math.abs(o.lx - riverX(o.lz));
    if (river < 45) p = Math.max(p, 0.3);
    if (o.d < L.hw + 8) p *= 0.6;
    if (o.d > 420) p *= 0.6;
    if (o.r < p) {
      const k = o.rand();
      const m = river < 45 && k < 0.5 ? 'a_birch' : k < 0.34 ? 'a_maple' : k < 0.6 ? 'a_oak' : k < 0.8 ? 'a_gold' : k < 0.92 ? 'a_birch' : 'a_pine';
      return [m, 0.85 + o.rand() * 0.5];
    }
    if (o.r > 0.985) return ['a_bush', 0.8 + o.rand() * 0.6];
    if (o.r > 0.978 && o.surf === 'rock') return ['a_rock', 0.8 + o.rand()];
    return null;
  }, 2);
}

function closestS(L, x, z) {
  const r = L.road;
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < r.xs.length; i++) {
    const dd = (r.xs[i] - x) ** 2 + (r.zs[i] - z) ** 2;
    if (dd < bd) {
      bd = dd;
      best = r.s[i];
    }
  }
  return best;
}

// --- Rêve ----------------------------------------------------------------------------------------

function dreamLayout(L) {
  const d = L.def;
  const r = L.road;
  const len = r.s[r.xs.length - 1];
  const sea = L.data.waterLevel;
  // anneaux au-dessus de la route (hors ponts)
  for (let s = 150; s < len - 60; s += 200) {
    let q = s;
    while (q < len - 40 && L.at(q).bridge) q += 10;
    const p = L.at(q);
    L.add('r_ring', p.x, p.z, p.heading, 1, { y: p.y - 0.1, collide: true });
    L.occupy(p.x, p.z, 10);
  }
  // lampadaires lumineux le long des ponts
  L.edge('r_lamp', 18, L.hw + 0.55, { skipBridge: false, from: 0 });
  for (let k = L.items.length - 1; k >= 0; k--) {
    const it = L.items[k];
    if (it.m !== 'r_lamp') continue;
    const n = L.data.nearestRoad(it.x, it.z, 20);
    if (!n?.bridge) L.items.splice(k, 1);
    else it.y = n.y;
  }
  L.chevrons('r_chevron', 60);
  // îles flottantes, orbes, cubes et obélisques au-dessus du vide et des îles
  const rand = L.rand;
  const { cx, cz, half } = L.data;
  for (let k = 0; k < 120; k++) {
    const x = cx + (rand() - 0.5) * half * 1.9;
    const z = cz + (rand() - 0.5) * half * 1.9;
    const dd = L.roadDist(x, z);
    if (dd < 26) continue;
    const ground = L.data.heightAt(x, z);
    const overVoid = ground < sea;
    const kind = rand();
    if (overVoid && kind < 0.45) {
      L.add(rand() < 0.6 ? 'r_island' : 'r_island_b', x, z, rand() * 6, 0.8 + rand() * 0.9, { y: 18 + rand() * 60, bob: 0.6 + rand() });
    } else if (kind < 0.7) {
      L.add('r_orb', x, z, 0, 0.7 + rand() * 1.4, { y: Math.max(ground, sea) + 14 + rand() * 40, spin: 0.3 + rand() * 0.5, bob: 1 + rand() });
    } else if (kind < 0.87) {
      L.add('r_cube', x, z, rand() * 6, 0.8 + rand() * 1.6, { y: Math.max(ground, sea) + 12 + rand() * 45, tilt: 0.6, spin: 0.2 + rand() * 0.4, bob: 0.8 + rand() });
    } else {
      L.add('r_obelisk', x, z, rand() * 6, 0.9 + rand() * 1.2, { y: Math.max(ground, sea) + 16 + rand() * 30, spin: 0.15 + rand() * 0.3, bob: 0.5 + rand() });
    }
  }
  // végétation onirique sur les îles
  L.scatter(8, (x, z, o) => {
    if (o.h < sea + 4) return null;
    if (o.surf === 'rock') return o.r < 0.05 ? ['r_rock', 0.7 + o.rand() * 1.2] : null;
    const f = fbm(o.lx / 140, o.lz / 140, d.seed + 70, 3);
    const p = 0.12 + smoothstep(-0.2, 0.5, f) * 0.3;
    if (o.r >= p) return null;
    const k = o.rand();
    if (o.d > 28 && k < 0.08) return ['r_mushroom', 0.8 + o.rand() * 0.6];
    if (o.d > 16 && k < 0.2) return ['r_mushroom_b', 0.8 + o.rand() * 0.6];
    if (k < 0.32) return ['r_mushroom_c', 0.8 + o.rand() * 0.7];
    if (k < 0.44) return [o.rand() < 0.5 ? 'r_crystal' : 'r_crystal_pink', 0.7 + o.rand() * 0.8];
    if (k < 0.58) return ['r_spiral', 0.8 + o.rand() * 0.5];
    if (k < 0.72) return ['r_lolly', 0.8 + o.rand() * 0.5];
    if (k < 0.88) return ['r_flower', 0.7 + o.rand() * 0.8];
    return ['r_coral', 0.8 + o.rand() * 0.6];
  }, 3);
}
