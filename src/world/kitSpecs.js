// Description des modèles du kit de décor (public/models/world/kit.glb, construit dans Blender par
// tools/blender/build_world.py) : emprise au sol, profondeur de façade et volumes de collision.
// Module pur (sans Three.js) : utilisé par la disposition du décor, l'affichage et les scripts.
//
// Repère de chaque modèle : origine au sol au centre de l'emprise, façade principale vers +Z.
// fp : emprise [xMin, xMax, zMin, zMax] (débords compris : perron, auvent, terrasse…)
// d : profondeur du corps de bâtiment (la façade est en z = d / 2)
// col : volumes de collision en repère local, y mesuré depuis le sol du modèle
//   ['box', cx, cy, cz, hx, hy, hz]  (demi-dimensions)   ['cyl', cx, cy, cz, rayon, demi-hauteur]
// small : petit mobilier, affiché seulement à courte distance
// sink : enfoncement dans le sol (modèles sans soubassement posés sur une pente)

/** Boîte de collision d'emprise w x d, du sol (-1 m) à la hauteur h. */
function B(w, d, h, cx = 0, cz = 0) {
  return ['box', cx, (h - 1) / 2, cz, w / 2, (h + 1) / 2, d / 2];
}
function C(r, h, cx = 0, cz = 0) {
  return ['cyl', cx, h / 2 - 0.5, cz, r, h / 2 + 0.5];
}

export const KIT_SPECS = {
  // --- Maisons et commerces -------------------------------------------------------------------
  house_a: { fp: [-5.45, 5.45, -4.9, 5.2], d: 8, col: [B(10, 8, 10)] },
  house_b: { fp: [-6.55, 6.55, -5.05, 7.2], d: 9, col: [B(12, 9, 7), B(6.6, 2.6, 3.4, 0, 5.8)] },
  house_c: { fp: [-4.81, 4.81, -4.81, 5.7], d: 9, col: [B(9, 9, 11)] },
  house_d: { fp: [-7.45, 7.31, -5.0, 7.7], d: 9, col: [B(9, 9, 6.4, -2.5, 0), B(5, 8, 3.3, 4.5, 0.5)] },
  shop_a: { fp: [-6.31, 6.31, -5.9, 7.22], d: 10, col: [B(12, 10, 8.2)] },
  shop_b: { fp: [-6.31, 6.31, -5.9, 10.0], d: 10, col: [B(12, 10, 8.2)] },
  apartment: { fp: [-8.31, 8.31, -5.81, 6.9], d: 11, col: [B(16, 11, 17)] },
  // --- Monuments ------------------------------------------------------------------------------
  church: { fp: [-6.0, 6.0, -17.0, 16.6], d: 20, col: [B(10, 20, 14, 0, -2), C(4.6, 11, 0, -12), B(5.4, 5.4, 31, 0, 10.6)] },
  townhall: { fp: [-11.35, 11.35, -6.35, 10.85], d: 12, col: [B(22, 12, 12), B(7.6, 1.2, 8.6, 0, 6.6)] },
  fountain: { fp: [-6.54, 6.54, -6.54, 6.54], d: 7.2, col: [C(3.6, 1.0), C(0.5, 4.0)] },
  garage: { fp: [-14.3, 13.9, -9.4, 9.9], d: 18, col: [B(26, 18, 9.6)] },
  station_canopy: {
    fp: [-9.1, 9.1, -5.6, 5.6],
    d: 11,
    col: [
      ['box', -7.8, 2.6, -4.3, 0.25, 2.6, 0.25], ['box', 7.8, 2.6, -4.3, 0.25, 2.6, 0.25],
      ['box', -7.8, 2.6, 4.3, 0.25, 2.6, 0.25], ['box', 7.8, 2.6, 4.3, 0.25, 2.6, 0.25],
      ['box', -3, 1.0, 0, 0.5, 1.0, 0.35], ['box', 3, 1.0, 0, 0.5, 1.0, 0.35],
    ],
  },
  station_shop: { fp: [-6.81, 6.81, -4.9, 5.02], d: 8, col: [B(13, 8, 4.8)] },
  totem: { fp: [-1.0, 1.0, -0.5, 0.5], d: 1, col: [B(0.6, 0.6, 7)] },
  // --- Campagne, montagne, lac ----------------------------------------------------------------
  farmhouse: { fp: [-7.45, 11.4, -5.0, 5.4], d: 9, col: [B(14, 9, 9.6), B(4, 7, 3.6, 9, 0)] },
  barn: { fp: [-6.69, 6.69, -10.3, 10.3], d: 18, col: [B(12, 18, 10.6)] },
  silo: { fp: [-3.4, 3.4, -3.4, 3.4], d: 6.8, col: [C(3.1, 15)] },
  water_tower: { fp: [-4.32, 4.32, -4.32, 4.32], d: 8, col: [C(0.3, 12, -3, -3), C(0.3, 12, 3, -3), C(0.3, 12, -3, 3), C(0.3, 12, 3, 3)] },
  chalet: { fp: [-6.9, 6.9, -6.25, 6.52], d: 10, col: [B(11, 10, 9)] },
  lakehouse: { fp: [-5.55, 5.55, -4.9, 7.95], d: 8, col: [B(10, 8, 6.5)] },
  pier: { fp: [-1.62, 1.62, -24.14, 0.14], d: 24, col: [['box', 0, 0, -12, 1.6, 0.125, 12]], water: true },
  boathouse: {
    fp: [-4.1, 4.1, -5.95, 5.95],
    d: 11,
    col: [['box', -3.5, 2.2, 0, 0.15, 2.0, 5.5], ['box', 3.5, 2.2, 0, 0.15, 2.0, 5.5], ['box', 0, 2.2, -5.5, 3.5, 2.0, 0.15]],
    water: true,
  },
  lighthouse: { fp: [-4.0, 4.0, -4.0, 4.0], d: 8, col: [C(3.2, 17)] },
  turbine: { fp: [-3.0, 3.0, -3.0, 3.4], d: 6, col: [C(1.4, 42)], sink: 0.6 },
  rotor: { fp: [-1, 1, -1, 1], d: 1, col: [] },
  // --- Zone industrielle ----------------------------------------------------------------------
  warehouse: { fp: [-16.45, 16.45, -10.5, 12.5], d: 20, col: [B(32, 20, 10.5), B(5.6, 2.4, 1.2, -10, 11.2), B(5.6, 2.4, 1.2, 0, 11.2), B(5.6, 2.4, 1.2, 10, 11.2)] },
  container: { fp: [-3.06, 3.14, -1.28, 1.28], d: 2.44, col: [['box', 0, 1.3, 0, 3.05, 1.3, 1.22]], sink: 0.05 },
  tank: { fp: [-5.0, 5.0, -1.63, 1.63], d: 3.3, col: [B(10, 3.3, 4)], sink: 0.05 },
  // --- Mobilier --------------------------------------------------------------------------------
  lamp: { fp: [-0.22, 0.22, -0.22, 0.22], d: 0.4, col: [C(0.15, 5.4)], small: true, sink: 0.05 },
  bench: { fp: [-0.9, 0.9, -0.33, 0.25], d: 0.6, col: [], small: true, sink: 0.02 },
  bin: { fp: [-0.3, 0.3, -0.32, 0.32], d: 0.6, col: [], small: true, sink: 0.02 },
  hydrant: { fp: [-0.21, 0.21, -0.2, 0.2], d: 0.4, col: [], small: true, sink: 0.02 },
  mailbox: { fp: [-0.22, 0.22, -0.18, 0.19], d: 0.4, col: [], small: true, sink: 0.05 },
  bus_stop: { fp: [-2.3, 2.7, -1.0, 1.0], d: 2, col: [B(4.4, 1.6, 3)], small: true, sink: 0.05 },
  fence: { fp: [-2.07, 2.07, -0.07, 0.07], d: 0.15, col: [['box', 0, 0.55, 0, 2.0, 0.6, 0.08]], small: true, sink: 0.1 },
  rail_fence: { fp: [-2.08, 2.08, -0.08, 0.08], d: 0.15, col: [['box', 0, 0.6, 0, 2.0, 0.65, 0.08]], small: true, sink: 0.1 },
  hedge: { fp: [-2.05, 2.05, -0.5, 0.5], d: 1, col: [B(4, 1, 1.3)], small: true, sink: 0.1 },
  stone_wall: { fp: [-2.0, 2.0, -0.35, 0.35], d: 0.7, col: [B(4, 0.7, 1)], small: true, sink: 0.1 },
  power_pole: { fp: [-1.3, 1.3, -0.16, 0.16], d: 0.3, col: [C(0.16, 9)], sink: 0.3 },
  pylon: { fp: [-6.0, 6.0, -3.15, 3.15], d: 6.3, col: [C(0.3, 10, -3, -3), C(0.3, 10, 3, -3), C(0.3, 10, -3, 3), C(0.3, 10, 3, 3)], sink: 0.4 },
  billboard: { fp: [-4.2, 4.2, -0.35, 1.0], d: 0.6, col: [C(0.2, 5, -2.5, -0.2), C(0.2, 5, 2.5, -0.2)], sink: 0.2 },
  picnic: { fp: [-1.0, 1.0, -0.95, 0.95], d: 1.9, col: [B(2, 2, 0.8)], small: true, sink: 0.05 },
  tires: { fp: [-0.42, 0.42, -0.42, 0.42], d: 0.84, col: [C(0.42, 1.35)], small: true, sink: 0.02 },
  barrels: { fp: [-0.31, 0.99, -0.31, 0.96], d: 1.2, col: [B(1.3, 1.3, 0.9, 0.35, 0.33)], small: true, sink: 0.02 },
  barrier: { fp: [-2.0, 2.0, -0.3, 0.3], d: 0.6, col: [B(4, 0.6, 0.8)], small: true, sink: 0.05 },
  grandstand: { fp: [-10.4, 10.4, -5.4, 1.05], d: 6.4, col: [B(20.8, 6.4, 7.4, 0, -2.2)], sink: 0.1 },
  tower: { fp: [-3.2, 3.2, -3.2, 3.2], d: 6.4, col: [B(3.2, 3.2, 14)], sink: 0.3 },
  flagpole: { fp: [-0.11, 0.11, -0.1, 0.1], d: 0.2, col: [C(0.1, 9)], small: true, sink: 0.1 },
  planter: { fp: [-1.0, 1.0, -0.4, 0.4], d: 0.8, col: [B(2, 0.8, 0.9)], small: true, sink: 0.05 },
  haybale: { fp: [-0.77, 0.77, -0.6, 0.6], d: 1.2, col: [['cyl', 0, 0.8, 0, 0.8, 0.6]], small: true, sink: 0.05 },
  signpost: { fp: [-1.65, 1.65, -0.05, 0.05], d: 0.1, col: [C(0.08, 2.8)], small: true, sink: 0.1 },
};

// Rayon du cercle englobant l'emprise (tests de placement rapides)
for (const spec of Object.values(KIT_SPECS)) {
  const [x0, x1, z0, z1] = spec.fp;
  spec.radius = Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1));
}

/** Coins de l'emprise d'un modèle placé (x, z, rotation), élargie de `margin`. */
export function footprintCorners(asset, x, z, rot, margin = 0) {
  const [x0, x1, z0, z1] = KIT_SPECS[asset].fp;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [
    [x0 - margin, z0 - margin],
    [x1 + margin, z0 - margin],
    [x1 + margin, z1 + margin],
    [x0 - margin, z1 + margin],
  ].map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c]);
}

/** Passe un point local (lx, lz) d'un modèle placé en coordonnées du monde. */
export function localToWorld(x, z, rot, lx, lz) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}

/**
 * Objets cassables (façon jeu de voiture en monde ouvert) : en dessous de `speed` (m/s) ils restent
 * des obstacles fixes ; au-delà, la voiture les arrache et ils deviennent des objets physiques
 * de masse `mass` (kg) qui volent puis tombent. Ils réapparaissent plus tard, hors de vue.
 */
export const BREAKABLE = {
  lamp: { mass: 80, speed: 3.5 },
  bench: { mass: 35, speed: 2.5 },
  bin: { mass: 10, speed: 1 },
  hydrant: { mass: 30, speed: 3 },
  mailbox: { mass: 12, speed: 1.5 },
  fence: { mass: 15, speed: 2 },
  rail_fence: { mass: 18, speed: 2 },
  barrier: { mass: 25, speed: 2 },
  tires: { mass: 30, speed: 2 },
  barrels: { mass: 25, speed: 1.5 },
  planter: { mass: 50, speed: 3 },
  haybale: { mass: 60, speed: 2.5 },
  signpost: { mass: 12, speed: 1.5 },
  flagpole: { mass: 25, speed: 3 },
  picnic: { mass: 45, speed: 2.5 },
};

/** Arbres cassables : tous les bouleaux et les jeunes arbres (petite taille). */
export const isBreakableTree = (t) => t.type === 'birch' || t.s < 0.85;
