// Outils mathématiques partagés : générateur aléatoire à graine, bruit de valeur, interpolations.
// Aucune dépendance : utilisable dans le navigateur, dans Node (scripts de vérification) et côté serveur.

/** Générateur pseudo-aléatoire déterministe (mulberry32). Même graine → même suite. */
export function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hachage entier 2D → [0, 1). */
export function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Bruit de valeur 2D lissé, à graine. Renvoie une valeur dans [-1, 1]. */
export function valueNoise(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return (lerp(lerp(a, b, ux), lerp(c, d, ux), uz)) * 2 - 1;
}

/** Bruit fractal (somme d'octaves). */
export function fbm(x, z, seed, octaves = 4, lacunarity = 2, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq, seed + i * 101);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Angle ramené dans [-π, π]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Lissage exponentiel indépendant du nombre d'images par seconde. */
export function damp(current, target, rate, dt) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

/** Formatage d'un temps en millisecondes : 1:23.456 */
export function formatTime(ms) {
  if (ms == null || !Number.isFinite(ms)) return '-:--.---';
  const sign = ms < 0 ? '-' : '';
  const v = Math.abs(Math.round(ms));
  const m = Math.floor(v / 60000);
  const s = Math.floor((v % 60000) / 1000);
  const mil = v % 1000;
  return `${sign}${m}:${String(s).padStart(2, '0')}.${String(mil).padStart(3, '0')}`;
}

/** Formatage d'un écart : +0.412 ou -1.203 */
export function formatDelta(ms) {
  const sign = ms >= 0 ? '+' : '−';
  const v = Math.abs(ms) / 1000;
  return `${sign}${v.toFixed(3)}`;
}

/** Nombre avec espaces fines comme séparateur de milliers (format français). */
export function formatNumber(n) {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
