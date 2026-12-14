// Rampes de saut : emplacements et profil (module sans dépendance, lu aussi par les scripts Node).

/**
 * x, z : milieu du bord d'entrée ; dir : direction du saut ; length, width (m) ; angle : angle au bord (°).
 * runway / landing : couloirs gardés libres (m) avant la rampe et après le bord.
 * boost : plaque d'accélération (distance avant l'entrée, longueur, vitesse visée en m/s).
 */
export const RAMPS = [
  { id: 'lac', label: 'Saut du lac', x: 600, z: 302, dir: [0, -1], length: 36, width: 11, angle: 32, runway: 150, landing: 400, boost: { from: 18, length: 13, speed: 60 }, mega: true },
  { id: 'sable-est', label: 'Tremplin', x: -500, z: -110, dir: [-1, 0], length: 14, width: 6.5, angle: 26, runway: 60, landing: 75 },
  { id: 'sable-ouest', label: 'Tremplin', x: -650, z: -140, dir: [1, 0.3], length: 14, width: 6.5, angle: 26, runway: 60, landing: 75 },
  { id: 'ferme', label: 'Tremplin de la ferme', x: -360, z: 610, dir: [1, 0], length: 16, width: 7, angle: 28, runway: 60, landing: 75 },
  { id: 'entrepots', label: 'Tremplin', x: -200, z: -200, dir: [-1, 0], length: 16, width: 7, angle: 28, runway: 60, landing: 75 },
];

export const SEGMENTS = 24;
const A0 = (3 * Math.PI) / 180;

/** Profil du tablier : points { s (abscisse), y (hauteur relative), a (angle) }. */
export function rampProfile(r) {
  const a1 = (r.angle * Math.PI) / 180;
  const pts = [{ s: 0, y: 0, a: A0 }];
  const ds = r.length / SEGMENTS;
  let y = 0;
  for (let i = 1; i <= SEGMENTS; i++) {
    const a = A0 + (a1 - A0) * ((i - 0.5) / SEGMENTS);
    y += Math.tan(a) * ds;
    pts.push({ s: i * ds, y, a: A0 + (a1 - A0) * (i / SEGMENTS) });
  }
  return pts;
}

/** Coins (monde, plan xz) de la zone à garder libre : rampe + couloirs. */
export function rampCorridor(r, margin = 2) {
  const [dx, dz] = norm(r.dir);
  const px = -dz;
  const pz = dx;
  const s0 = -r.runway;
  const s1 = r.length + (r.landing ?? 0);
  const w = r.width / 2 + margin;
  return [
    [r.x + dx * s0 + px * w, r.z + dz * s0 + pz * w],
    [r.x + dx * s1 + px * w, r.z + dz * s1 + pz * w],
    [r.x + dx * s1 - px * w, r.z + dz * s1 - pz * w],
    [r.x + dx * s0 - px * w, r.z + dz * s0 - pz * w],
  ];
}

function norm([x, z]) {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

/** Le point (x, z) est-il dans le couloir d'une rampe (élan, rampe, réception) ? */
export function inRampCorridor(x, z, margin = 2) {
  for (const r of RAMPS) {
    const [dx, dz] = norm(r.dir);
    const rx = x - r.x;
    const rz = z - r.z;
    const s = rx * dx + rz * dz;
    const lat = Math.abs(rx * -dz + rz * dx);
    if (s > -r.runway && s < r.length + (r.landing ?? 0) && lat < r.width / 2 + margin) return true;
  }
  return false;
}
