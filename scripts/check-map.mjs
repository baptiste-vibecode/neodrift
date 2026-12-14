// Vérification de la map (Game Forge · procedural-gen : « valider avant de livrer »).
// Lance : npm run check:map
// - temps de génération, longueur et pente des routes, ponts
// - cohérence entre heightAt() (jeu) et le heightfield de Rapier (physique)
// - NeoCoins cachés : pas dans l'eau, pas sur une pente infranchissable, pas dans un obstacle

import RAPIER from '@dimforge/rapier3d-compat';
import { buildWorldData, heightAt, lakeFactor } from '../src/world/heightmap.js';
import { WORLD, PHYSICS } from '../src/config/settings.js';
import { COLLECTIBLE_SPOTS } from '../src/world/collectibleSpots.js';
import { buildPropLayout } from '../src/world/propLayout.js';

const t0 = performance.now();
const data = buildWorldData();
const t1 = performance.now();
console.log(`Génération du relief : ${(t1 - t0).toFixed(0)} ms (${data.S}×${data.S} sommets)`);

let ok = true;
const fail = (msg) => {
  ok = false;
  console.log(`  ✗ ${msg}`);
};

console.log('\nRoutes :');
for (const road of data.roads) {
  const n = road.xs.length;
  let maxGrade = 0;
  let minH = Infinity;
  let maxH = -Infinity;
  let bridges = 0;
  for (let i = 1; i < n; i++) {
    const ds = road.s[i] - road.s[i - 1];
    const g = Math.abs(road.ys[i] - road.ys[i - 1]) / ds;
    if (g > maxGrade) maxGrade = g;
  }
  for (let i = 0; i < n; i++) {
    minH = Math.min(minH, road.ys[i]);
    maxH = Math.max(maxH, road.ys[i]);
    if (road.bridge[i]) bridges++;
  }
  console.log(
    `  ${road.id.padEnd(15)} ${road.length.toFixed(0).padStart(5)} m  alt ${minH.toFixed(1)}→${maxH.toFixed(1)}  pente max ${(maxGrade * 100).toFixed(1)} %  pont ${bridges * 2} m`,
  );
  if (maxGrade > road.def.maxGrade * 1.6 + 0.02) fail(`${road.id} : pente trop forte`);
}

// Le relief ne doit jamais dépasser la chaussée (sauf sous les ponts, où il est plus bas)
let poke = 0;
for (const road of data.roads) {
  for (let i = 0; i < road.xs.length; i += 3) {
    const n = road.xs.length;
    const j = (i + 1) % n;
    let dx = road.xs[j] - road.xs[i];
    let dz = road.zs[j] - road.zs[i];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    for (const off of [-0.45, 0, 0.45]) {
      const x = road.xs[i] - dz * off * road.width;
      const z = road.zs[i] + dx * off * road.width;
      const th = heightAt(data, x, z);
      const rh = road.ys[i];
      if (th > rh + 0.05) poke++;
    }
  }
}
console.log(`\nPoints de relief au-dessus de la chaussée : ${poke}`);

// Comparaison avec Rapier
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
const { S, N, heights } = data;
const hf = new Float32Array(S * S);
for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) hf[iz + ix * S] = heights[iz * S + ix];
world.createCollider(RAPIER.ColliderDesc.heightfield(N, N, hf, { x: WORLD.size, y: 1, z: WORLD.size }));
world.step();
let maxErr = 0;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let k = 0; k < 4000; k++) {
  const x = (rnd() - 0.5) * 1900;
  const z = (rnd() - 0.5) * 1900;
  const ray = new RAPIER.Ray({ x, y: 600, z }, { x: 0, y: -1, z: 0 });
  const hit = world.castRay(ray, 1200, true);
  if (!hit) continue;
  const err = Math.abs(600 - hit.timeOfImpact - heightAt(data, x, z));
  maxErr = Math.max(maxErr, err);
}
console.log(`Écart max heightAt / Rapier : ${maxErr.toFixed(4)} m`);
if (maxErr > 0.01) fail('heightAt ne suit pas la triangulation de Rapier');

// NeoCoins cachés
console.log(`\nNeoCoins cachés : ${COLLECTIBLE_SPOTS.length}`);
if (COLLECTIBLE_SPOTS.length !== 30) fail('il faut exactement 30 NeoCoins');
const layout = buildPropLayout(data, 1);
for (const c of COLLECTIBLE_SPOTS) {
  const h = heightAt(data, c.x, c.z);
  const n = data.normalAt(c.x, c.z);
  const slope = (Math.acos(n.y) * 180) / Math.PI;
  const wet = lakeFactor(c.x, c.z) > 0.2 && h < WORLD.waterLevel;
  let blocked = false;
  for (const o of layout.obstacles) {
    if (Math.hypot(o.x - c.x, o.z - c.z) < o.r + 2.5) blocked = true;
  }
  const flags = [];
  if (wet) flags.push('dans l’eau');
  if (slope > 30) flags.push(`pente ${slope.toFixed(0)}°`);
  if (blocked) flags.push('dans un obstacle');
  const road = data.nearestRoad(c.x, c.z);
  console.log(
    `  ${c.id.padEnd(4)} (${c.x}, ${c.z}) alt ${h.toFixed(1)} pente ${slope.toFixed(0)}° route à ${road.d.toFixed(0)} m ${flags.join(', ')}`,
  );
  if (flags.length) fail(`NeoCoin ${c.id} mal placé`);
}
console.log(`\nObstacles : ${layout.obstacles.length} (arbres ${layout.counts.trees}, rochers ${layout.counts.rocks})`);
console.log(ok ? '\nMap valide.' : '\nMap invalide.');
process.exit(ok ? 0 : 1);
