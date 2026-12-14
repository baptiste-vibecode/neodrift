// Vérifie que le relief affiché (à chaque niveau de détail) ne passe pas au-dessus de la chaussée.
// Lance : node scripts/check-roads.mjs
import { buildWorldData, coarseHeight } from '../src/world/heightmap.js';
const LIFT = { highway: 0.05, col: 0.035, road: 0.025, street: 0.012 }; // = Roads.js

const data = buildWorldData();
const { S, cell, half, heights } = data;

/** Hauteur du maillage du relief affiché avec un pas de `step` cellules (même diagonale que le jeu). */
function meshHeight(x, z, step) {
  const c = cell * step;
  const fx = (x + half) / c;
  const fz = (z + half) / c;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const v = fz - iz;
  const H = (i, j) => coarseHeight(data, Math.min(S - 1, i * step), Math.min(S - 1, j * step), step);
  const h00 = H(ix, iz), h10 = H(ix + 1, iz), h01 = H(ix, iz + 1), h11 = H(ix + 1, iz + 1);
  if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

const steps = (process.argv[2] || '1,2,5,10').split(',').map(Number);
for (const step of steps) {
  let worst = 0, count = 0, total = 0;
  const where = [];
  for (const road of data.roads) {
    const n = road.xs.length;
    const lift = LIFT[road.def.kind] ?? 0.02;
    for (let i = 0; i < n; i++) {
      if (road.bridge[i]) continue;
      const j = road.closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      const k = road.closed ? (i - 1 + n) % n : Math.max(0, i - 1);
      let dx = road.xs[j] - road.xs[k], dz = road.zs[j] - road.zs[k];
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const hw = road.width / 2;
      for (const o of [-hw, -hw * 0.5, 0, hw * 0.5, hw]) {
        const x = road.xs[i] - dz * o, z = road.zs[i] + dx * o;
        const over = meshHeight(x, z, step) - (road.ys[i] + lift);
        total++;
        if (over > 0) {
          count++;
          if (over > worst) worst = over;
          if (where.length < 6 && over > 0.15) where.push(`${road.id}@(${x.toFixed(0)},${z.toFixed(0)}) +${over.toFixed(2)}`);
        }
      }
    }
  }
  console.log(`pas ${step * cell} m : ${count}/${total} points recouverts, pire ${worst.toFixed(2)} m  ${where.join('  ')}`);
}
