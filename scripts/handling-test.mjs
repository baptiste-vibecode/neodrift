// Banc d'essai de tenue de route, sans affichage : la vraie physique de la voiture sur un grand
// plateau plat, et quelques manœuvres types (slalom, coup de volant, freinage en courbe, drift).
// Mesure l'angle de glisse maximal, les têtes-à-queue et la durée des drifts.
// Usage : node scripts/handling-test.mjs [idVoiture] [niveau]
import RAPIER from '@dimforge/rapier3d-compat';
import { CarPhysics, GROUPS, groups } from '../src/vehicle/CarPhysics.js';
import { getCar, CARS } from '../src/config/cars.js';
import { UPGRADES } from '../src/config/upgrades.js';
import { PHYSICS } from '../src/config/settings.js';

await RAPIER.init();
const dt = PHYSICS.fixedStep;

function setup(carId, level) {
  const world = new RAPIER.World({ x: 0, y: PHYSICS.gravity, z: 0 });
  world.timestep = dt;
  const ground = world.createCollider(
    RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, -1, 0).setCollisionGroups(groups(GROUPS.ROAD, 0xffff)),
  );
  const car = getCar(carId);
  const stats = { ...car.stats };
  for (const u of UPGRADES) if (u.stat) stats[u.stat] += u.perLevel * level;
  const physics = new CarPhysics(RAPIER, world, car, stats, level, {
    roadColliders: new Set([ground.handle]),
    terrainHandle: -1,
    surfaceAt: () => 'road',
  });
  physics.place(0, physics.rideHeight + 0.05, 0, 0, -1);
  return { world, physics };
}

/** Roule jusqu'à la vitesse v (m/s) en ligne droite. */
function runUp(world, physics, v) {
  const input = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  for (let i = 0; i < 60 * 30 && physics.speed < v; i++) tick(world, physics, input);
}
function tick(world, physics, input) {
  physics.step(dt, input);
  world.step();
  physics.afterStep();
}

function maneuver(carId, level, name, script) {
  const { world, physics } = setup(carId, level);
  const res = { maxSlip: 0, spun: false, drift: 0, endSpeed: 0, flipped: false };
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  script.prep?.(world, physics);
  for (let t = 0; t < script.duration; t += dt) {
    Object.assign(input, { throttle: 0, brake: 0, steer: 0, handbrake: false }, script.input(t, physics));
    tick(world, physics, input);
    const s = Math.abs(physics.driftAngle || 0);
    if (physics.speed > 5) res.maxSlip = Math.max(res.maxSlip, s);
    if (physics.speed > 3 && s > 1.35) res.spun = true;
    if (physics.drifting) res.drift += dt;
  }
  res.endSpeed = physics.speed * 3.6;
  res.endSlip = Math.abs(physics.driftAngle || 0);
  return res;
}

const tests = {
  // slalom serré à 110 km/h, volant à fond : la voiture doit rester contrôlable (pas de tête-à-queue)
  slalom: { prep: (w, p) => runUp(w, p, 30), duration: 6, input: (t) => ({ throttle: 0.7, steer: Math.sin(t * Math.PI * 1.2) > 0 ? 1 : -1 }) },
  // coup de volant franc à haute vitesse, puis relâché
  stepSteer: { prep: (w, p) => runUp(w, p, 42), duration: 4, input: (t) => ({ throttle: 1, steer: t < 1.5 ? 1 : 0 }) },
  // freinage fort en courbe
  brakeTurn: { prep: (w, p) => runUp(w, p, 38), duration: 3, input: () => ({ brake: 1, steer: 0.7 }) },
  // lever de pied en courbe (transfert de charge)
  liftOff: { prep: (w, p) => runUp(w, p, 35), duration: 3, input: (t) => ({ throttle: t < 1 ? 1 : 0, steer: 0.8 }) },
  // drift au frein à main puis tenu aux gaz, volant vers l'intérieur
  drift: { prep: (w, p) => runUp(w, p, 26), duration: 5, input: (t) => ({ throttle: t < 0.4 ? 0.3 : 1, handbrake: t < 0.4, steer: t < 0.4 ? 1 : 0.5 }) },
  // drift puis contre-braquage : la voiture doit se redresser proprement
  driftExit: { prep: (w, p) => runUp(w, p, 26), duration: 5, input: (t) => ({ throttle: t < 0.4 ? 0.3 : 1, handbrake: t < 0.4, steer: t < 0.4 ? 1 : t < 2 ? 0.4 : -0.6 }) },
};

const ids = process.argv[2] ? [process.argv[2]] : CARS.map((c) => c.id);
const level = Number(process.argv[3] ?? 0);
for (const id of ids) {
  const row = [];
  for (const [name, sc] of Object.entries(tests)) {
    const r = maneuver(id, level, name, sc);
    row.push(`${name}: β${(r.maxSlip * 57.3).toFixed(0)}°${r.spun ? ' TOUPIE' : ''} d${r.drift.toFixed(1)}s end${(r.endSlip * 57.3).toFixed(0)}° ${r.endSpeed.toFixed(0)}km/h`);
  }
  console.log(`${id.padEnd(8)} ${row.join(' | ')}`);
}
