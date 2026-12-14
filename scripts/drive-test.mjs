// Banc d'essai de la conduite sur sol plat (Game Forge · physics : « tuner avec des constantes nommées »).
// Lance : node scripts/drive-test.mjs [idVoiture]
// Affiche accélération, vitesse de pointe, freinage, tenue en virage et comportement en drift.

import RAPIER from '@dimforge/rapier3d-compat';
import { CarPhysics } from '../src/vehicle/CarPhysics.js';
import { getCar } from '../src/config/cars.js';
import { PHYSICS } from '../src/config/settings.js';

await RAPIER.init();
const carId = process.argv[2] || 'pulse';
const car = getCar(carId);

function makeWorld() {
  const world = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
  world.timestep = PHYSICS.fixedStep;
  const ground = world.createCollider(RAPIER.ColliderDesc.cuboid(5000, 0.5, 5000).setTranslation(0, -0.5, 0));
  const roads = new Set([ground.handle]);
  const physics = new CarPhysics(RAPIER, world, car, { ...car.stats }, 0, {
    roadColliders: roads,
    terrainHandle: -1,
    surfaceAt: () => 'road',
  });
  physics.place(0, physics.rideHeight + 0.05, 0, 0, -1);
  return { world, physics };
}

function run(script, seconds, log) {
  const { world, physics } = makeWorld();
  const dt = PHYSICS.fixedStep;
  let t = 0;
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const out = [];
  while (t < seconds) {
    script(t, input, physics);
    physics.step(dt, input);
    world.step();
    physics.afterStep();
    t += dt;
    if (log) log(t, physics, out);
  }
  return { physics, out, t };
}

const kmh = (p) => p.speedKmh.toFixed(1);
const deg = (r) => ((r * 180) / Math.PI).toFixed(1);

console.log(`Voiture : ${car.name} (${JSON.stringify(car.stats)})`);

// 1) Accélération et vitesse de pointe
{
  let t100 = null;
  const r = run((t, i) => (i.throttle = 1), 40, (t, p) => {
    if (t100 === null && p.speedKmh >= 100) t100 = t;
  });
  console.log(`0-100 km/h : ${t100 ? t100.toFixed(2) + ' s' : 'jamais'} ; vitesse après 40 s : ${kmh(r.physics)} km/h (pointe visée ${(r.physics.p.topSpeed * 3.6).toFixed(0)})`);
}

// 2) Freinage de 100 km/h à 0
{
  let start = null;
  let startZ = 0;
  let dist = null;
  run(
    (t, i, p) => {
      if (start === null && p.speedKmh >= 100) {
        start = t;
        startZ = p.currPos.z;
      }
      i.throttle = start === null ? 1 : 0;
      i.brake = start === null ? 0 : 1;
    },
    20,
    (t, p) => {
      if (start !== null && dist === null && p.speed < 0.3) dist = Math.abs(p.currPos.z - startZ);
    },
  );
  console.log(`Freinage 100→0 : ${dist ? dist.toFixed(1) + ' m' : '?'}`);
}

// 3) Virage tenu à 70 km/h
{
  let maxSlip = 0;
  let spun = false;
  run(
    (t, i, p) => {
      i.throttle = p.speedKmh < 70 ? 1 : 0.3;
      i.steer = t > 6 ? 1 : 0;
    },
    12,
    (t, p) => {
      if (t > 6) maxSlip = Math.max(maxSlip, Math.abs(p.driftAngle));
      if (Math.abs(p.driftAngle) > 1.6) spun = true;
    },
  );
  console.log(`Virage plein braquage à 70 km/h : glisse max ${deg(maxSlip)}°${spun ? ' (TOUPIE)' : ''}`);
}

// 4) Drift : frein à main + braquage, puis accélérateur et contre-braquage dosé
{
  const samples = [];
  let driftTime = 0;
  let spun = false;
  run(
    (t, i, p) => {
      if (t < 7) {
        i.throttle = p.speedKmh < 75 ? 1 : 0.4;
        i.steer = 0;
        i.handbrake = false;
      } else if (t < 7.45) {
        i.throttle = 0.6;
        i.steer = 1;
        i.handbrake = true;
      } else {
        i.handbrake = false;
        i.throttle = 0.85;
        // pilote simple : vise un angle de 30° en dosant le contre-braquage
        // (β > 0 : la voiture glisse vers sa droite ; contre-braquer = braquer à droite)
        const a = p.driftAngle;
        const err = 0.52 - Math.abs(a);
        i.steer = Math.sign(a || 1) * Math.max(-1, Math.min(1, -err * 3 + 0.25));
      }
    },
    13,
    (t, p) => {
      if (t > 7 && Math.round(t * 60) % 30 === 0) samples.push(`${t.toFixed(1)}s ${deg(p.driftAngle)}° ${kmh(p)}km/h${p.drifting ? ' D' : ''}`);
      if (p.drifting) driftTime += PHYSICS.fixedStep;
      if (Math.abs(p.driftAngle) > 1.7) spun = true;
    },
  );
  console.log(`Drift tenu : ${driftTime.toFixed(2)} s${spun ? ' (TOUPIE)' : ''}`);
  console.log('  ' + samples.join('\n  '));
}

// 5) Frein à main seul à 60 km/h (sans contre-braquage) : doit pivoter puis se stabiliser
{
  let maxA = 0;
  const r = run(
    (t, i, p) => {
      i.throttle = t < 6 ? (p.speedKmh < 60 ? 1 : 0.3) : 0;
      i.handbrake = t >= 6 && t < 7;
      i.steer = t >= 6 && t < 6.6 ? 1 : 0;
    },
    10,
    (t, p) => {
      if (t > 6) maxA = Math.max(maxA, Math.abs(p.driftAngle));
    },
  );
  console.log(`Coup de frein à main à 60 km/h : angle max ${deg(maxA)}°, vitesse finale ${kmh(r.physics)} km/h`);
}
process.exit(0);
