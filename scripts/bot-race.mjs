// Bot de course sans affichage (Game Forge · threejs-qa-release : « bot playtest »).
// Charge la vraie map (relief, routes, glissières), la vraie physique de la voiture, et fait
// rouler un pilote automatique (suivi de trajectoire + vitesse adaptée aux virages) sur les
// deux courses. Sert à vérifier que les courses sont faisables, à mesurer des temps réalistes
// et à régler les médailles et le temps minimum accepté par le serveur.
// Usage : npm run bot   (ou : node scripts/bot-race.mjs [col|lac] [idVoiture] [niveauAméliorations])
// Diagnostic : BOT_DEBUG=1 affiche les portes, sorties de route et blocages ;
//              BOT_TRACE=<abscisse> affiche vitesse et vitesse visée autour de ce point du parcours.

import RAPIER from '@dimforge/rapier3d-compat';
import { buildWorldData } from '../src/world/heightmap.js';
import { pointAt } from '../src/world/roadData.js';
import { Terrain } from '../src/world/Terrain.js';
import { Roads } from '../src/world/Roads.js';
import { CarPhysics } from '../src/vehicle/CarPhysics.js';
import { getCar } from '../src/config/cars.js';
import { UPGRADES } from '../src/config/upgrades.js';
import { PHYSICS, QUALITY } from '../src/config/settings.js';
import { RACES, MAX_POSSIBLE_SPEED, medalFor } from '../src/config/races.js';
import { TRACKS, buildGates, buildRoute, validateSplits } from '../src/race/trackUtils.js';
import { formatTime } from '../src/utils/math.js';
import { getStageData } from '../src/stages/stageData.js';
import { createStageTerrainCollider, createStageObstacles } from '../src/stages/stagePhysics.js';
import { layoutStageDecor } from '../src/stages/stageLayout.js';

await RAPIER.init();
const data = buildWorldData();

function setup(carId, level, stage) {
  const world = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.fixedStep;
  let terrainHandle;
  let d = data;
  if (stage) {
    // monde hors map : son relief, sa route et les obstacles de son décor
    d = getStageData(stage);
    terrainHandle = createStageTerrainCollider(RAPIER, world, d).terrain.handle;
    createStageObstacles(RAPIER, world, layoutStageDecor(d).colliders);
  } else {
    const terrain = new Terrain(data, QUALITY.low);
    terrainHandle = terrain.createCollider(RAPIER, world).handle;
  }
  const roads = new Roads(d);
  const roadColliders = roads.createColliders(RAPIER, world);
  const car = getCar(carId);
  const stats = { ...car.stats };
  for (const u of UPGRADES) if (u.stat) stats[u.stat] += u.perLevel * level;
  const physics = new CarPhysics(RAPIER, world, car, stats, level, {
    roadColliders,
    terrainHandle,
    surfaceAt: (x, z) => d.surfaceAt(x, z),
  });
  return { world, physics, data: d };
}

function heading(road, s) {
  const p = pointAt(road, s);
  return Math.atan2(p.dx, p.dz);
}

function wrap(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function runRace(trackId, carId, level, aggression = 1) {
  runRace.warned = false;
  const track = TRACKS[trackId];
  const { world, physics, data: d } = setup(carId, level, track.stage);
  const road = buildRoute(track, d.roads);
  const gates = buildGates(track, road.length);
  const fallY = track.stage ? (d.waterLevel > -1e8 ? d.waterLevel : -30) : 1;
  const start = pointAt(road, track.start - track.gridBack);
  physics.place(start.x, start.y + physics.rideHeight + 0.15, start.z, start.dx, start.dz);
  const dt = PHYSICS.fixedStep;
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  let s = track.start - track.gridBack; // progression le long de la route
  let next = 0;
  let time = 0;
  const splits = [];
  let prev = { ...physics.currPos };
  let respawns = 0;
  let stuck = 0; // temps passé bloqué (s)
  let reverse = 0; // temps de marche arrière restant (s)
  const mu = physics.p.grip * 0.92 * aggression;
  const limit = 60 * 6; // 6 minutes au maximum
  for (let step = 0; step < limit * 60; step++) {
    const p = physics.currPos;
    // progression : point le plus proche autour de la dernière position connue
    // (fenêtre courte : la voiture parcourt au plus 1,2 m par pas ; une fenêtre large
    // sauterait d'une branche d'épingle à l'autre)
    let bestD = Infinity;
    let bestS = s;
    for (let k = -4; k <= 6; k += 0.5) {
      const q = pointAt(road, s + k);
      const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
      if (d < bestD) {
        bestD = d;
        bestS = s + k;
      }
    }
    s = bestS;
    if (process.env.BOT_DEBUG && Math.sqrt(bestD) > 10 && !runRace.warned) {
      runRace.warned = true;
      console.log(`    hors route à s=${s.toFixed(0)} (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) t=${(time / 1000).toFixed(1)} s, vitesse ${physics.speedKmh.toFixed(0)} km/h`);
    }
    // direction : point visé devant la voiture
    const v = physics.speed;
    // visée plus courte dans les épingles (sinon le bot coupe l'intérieur du virage)
    let kNear = 1e-3;
    for (let d = 0; d <= 12; d += 3) kNear = Math.max(kNear, Math.abs(wrap(heading(road, s + d + 6) - heading(road, s + d))) / 6);
    const look = pointAt(road, s + (kNear > 0.03 ? Math.min(7 + v * 0.55, 4 + 0.4 / kNear) : 7 + v * 0.55));
    const fwd = { x: 0, z: -1 };
    const q = physics.currQuat;
    // avant de la voiture = (0,0,-1) tourné par le quaternion
    fwd.x = -(2 * (q.x * q.z + q.w * q.y));
    fwd.z = -(1 - 2 * (q.x * q.x + q.y * q.y));
    const tx = look.x - p.x;
    const tz = look.z - p.z;
    const lateral = tx * -fwd.z + tz * fwd.x;
    const along = tx * fwd.x + tz * fwd.z;
    input.steer = Math.max(-1, Math.min(1, Math.atan2(lateral, along) * 2.2));
    // vitesse autorisée selon les virages à venir
    let target = physics.p.topSpeed;
    const horizon = 30 + (v * v) / 14;
    for (let d = 4; d < horizon; d += 4) {
      const k = Math.abs(wrap(heading(road, s + d + 6) - heading(road, s + d))) / 6;
      if (k < 1e-4) continue;
      const vCurve = Math.sqrt((mu * 9.81) / k);
      // freinage moins efficace en descente (pente moyenne jusqu'au virage)
      const grade = (pointAt(road, s + d).y - pointAt(road, s).y) / d;
      const decel = Math.max(3, 8 + 9.81 * grade);
      const vHere = Math.sqrt(vCurve * vCurve + 2 * decel * d);
      target = Math.min(target, vHere);
    }
    input.throttle = v < target - 0.5 ? 1 : v < target ? 0.4 : 0;
    input.brake = v > target + 1.5 ? Math.min(1, (v - target) / 6) : 0;
    if (process.env.BOT_TRACE && s > Number(process.env.BOT_TRACE) - 120 && s < Number(process.env.BOT_TRACE) + 30 && step % 15 === 0) {
      console.log(`    s=${s.toFixed(0)} v=${(v * 3.6).toFixed(0)} cible=${(target * 3.6).toFixed(0)} frein=${input.brake.toFixed(2)} gaz=${input.throttle} sol=${physics.groundedCount} y=${physics.currPos.y.toFixed(1)} drift=${physics.drifting} angle=${((physics.driftAngle * 180) / Math.PI).toFixed(0)}`);
    }
    // Coincé contre un obstacle : marche arrière en contre-braquant, comme un joueur
    stuck = v < 1.5 && reverse <= 0 ? stuck + dt : 0;
    if (stuck > 1.2 && process.env.BOT_DEBUG) {
      const here = pointAt(road, s);
      const off = (p.x - here.x) * -here.dz + (p.z - here.z) * here.dx;
      const near = [];
      const t = physics.body.translation();
      world.intersectionsWithShape(t, physics.body.rotation(), new RAPIER.Cuboid(1.4, 1.0, 2.8), (col) => {
        if (col.handle !== physics.collider.handle) near.push(col.shapeType());
        return true;
      });
      console.log(`    coincé s=${s.toFixed(0)} écart au centre ${off.toFixed(1)} m, surfaces ${physics.wheels.map((w) => w.surface).join('/')}, formes touchées ${near.join(',')}`);
    }
    if (stuck > 1.2) {
      reverse = 1.3;
      stuck = 0;
    }
    if (reverse > 0) {
      reverse -= dt;
      input.steer = -input.steer;
      input.throttle = 0;
      input.brake = 1;
    }

    const vBefore = physics.speed;
    physics.step(dt, input);
    world.step();
    physics.afterStep();
    if (process.env.BOT_DEBUG && vBefore - physics.speed > 5) {
      // choc brutal : ce que touche la voiture
      const hits = [];
      world.intersectionsWithShape(physics.body.translation(), physics.body.rotation(), new RAPIER.Cuboid(1.6, 1.2, 3), (col) => {
        if (col.handle !== physics.collider.handle) {
          const t = col.translation();
          hits.push(`${col.shapeType()}@(${t.x.toFixed(1)},${t.y.toFixed(1)},${t.z.toFixed(1)})`);
        }
        return true;
      });
      const c = physics.currPos;
      console.log(`    choc s=${s.toFixed(0)} ${(vBefore * 3.6).toFixed(0)}→${physics.speedKmh.toFixed(0)} km/h en (${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)}) : ${hits.join(' ')}`);
    }
    time += dt * 1000;
    // franchissement de la prochaine porte
    const g = gates[next];
    const gp = pointAt(road, g.s);
    const c = physics.currPos;
    const d0 = (prev.x - gp.x) * gp.dx + (prev.z - gp.z) * gp.dz;
    const d1 = (c.x - gp.x) * gp.dx + (c.z - gp.z) * gp.dz;
    if (d0 < 0 && d1 >= 0 && Math.hypot(c.x - gp.x, c.z - gp.z) < 12) {
      const t = Math.round(time - dt * 1000 + (dt * 1000 * d0) / (d0 - d1));
      splits.push(t);
      next++;
      if (process.env.BOT_DEBUG) console.log(`    porte ${next} : ${(t / 1000).toFixed(1)} s`);
      if (next >= gates.length) return { ok: true, timeMs: t, splits, gates, respawns };
    }
    prev = { ...c };
    // tombé ou bloqué longtemps : replacé au dernier point de passage, comme dans le jeu (compté)
    if (c.y < fallY || (step % 900 === 899 && physics.speed < 1.5)) {
      s = next > 0 ? gates[next - 1].s + 2 : track.start - track.gridBack;
      const r = pointAt(road, s);
      physics.place(r.x, r.y + physics.rideHeight + 0.2, r.z, r.dx, r.dz);
      prev = { ...physics.currPos };
      respawns++;
      if (process.env.BOT_DEBUG) console.log(`    replacé à s=${s.toFixed(0)} (${c.x.toFixed(0)}, ${c.z.toFixed(0)})`);
    }
  }
  return { ok: false, timeMs: time, splits, gates, respawns };
}

const args = process.argv.slice(2);
const trackIds = args[0] ? [args[0]] : ['col', 'lac'];
const configs = args[1]
  ? [[args[1], Number(args[2] || 0)]]
  : [
      ['pulse', 0],
      ['kaze', 0],
      ['nova', 0],
      ['nova', 3],
    ];

for (const trackId of trackIds) {
  console.log(`\n${RACES[trackId].name}`);
  for (const [carId, level] of configs) {
    const r = runRace(trackId, carId, level, Number(args[3] || 1)); // 4e argument : prudence du bot (adhérence visée)
    const check = r.ok ? validateSplits(r.gates, r.splits, r.timeMs, MAX_POSSIBLE_SPEED) : 'course non terminée';
    console.log(
      `  ${getCar(carId).name.padEnd(8)} amélioré ${level}/3 : ${r.ok ? formatTime(r.timeMs) : 'abandon'}` +
        `  médaille ${medalFor(trackId, r.timeMs) || 'aucune'}  replacements ${r.respawns}  contrôle serveur : ${check || 'valide'}`,
    );
  }
}
