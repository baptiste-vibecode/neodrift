// Les trois mondes des courses « hors map » : chacun est une petite région à part (1,6 km de côté),
// placée loin de la map libre, avec son relief, sa route unique (point à point, un seul passage),
// son ambiance (ciel, brume, couleurs) et son décor modélisé dans Blender
// (public/models/stages/<id>.glb, tools/blender/build_stages.py).
// Module pur (aucune dépendance au navigateur) : utilisé par le jeu, le bot et les scripts.
//
// Repère local de chaque monde : x vers l'est, z vers le sud, origine au centre de la région.
// Les points de route sont en coordonnées locales ; buildStageData() les place dans le monde.

import { fbm, smoothstep, lerp } from '../utils/math.js';

const HALF = 800;

/** Bordure de la région : montagnes infranchissables (comme la map libre). */
function edge(x, z, height) {
  const p = 8;
  const d = HALF - Math.pow(Math.abs(x) ** p + Math.abs(z) ** p, 1 / p);
  if (d >= 200) return 0;
  const k = 1 - Math.max(d, -60) / 200;
  return Math.pow(k, 1.9) * height;
}

function bump(x, z, b) {
  const d2 = (x - b.x) ** 2 + (z - b.z) ** 2;
  return b.h * Math.exp(-d2 / (2 * b.r * b.r));
}

// --- Monde de neige ------------------------------------------------------------------------------

const SNOW_PEAKS = [
  { x: -520, z: -260, h: 150, r: 150 },
  { x: 470, z: -470, h: 190, r: 170 },
  { x: -560, z: 330, h: 110, r: 130 },
  { x: 560, z: -40, h: 90, r: 110 },
  { x: -80, z: -720, h: 120, r: 160 },
];
export const SNOW_LAKE = { x: 330, z: 255, rx: 165, rz: 118 };

function snowRelief(x, z, seed) {
  // grande pente : haut au nord, vallée au sud
  let h = 14 + 190 * smoothstep(560, -700, z);
  h += fbm(x / 230, z / 230, seed, 4) * 30 + fbm(x / 60, z / 60, seed + 5, 3) * 3.5;
  for (const p of SNOW_PEAKS) h += bump(x, z, p) * (1 + 0.15 * fbm(x / 70, z / 70, seed + 9, 3));
  // lac gelé : cuvette parfaitement plate (glace)
  const q = ((x - SNOW_LAKE.x) / SNOW_LAKE.rx) ** 2 + ((z - SNOW_LAKE.z) / SNOW_LAKE.rz) ** 2;
  if (q < 1.6) h = lerp(h, 9, smoothstep(1.55, 0.95, q));
  return h + edge(x, z, 280);
}

// --- Monde d'automne -----------------------------------------------------------------------------

/** La rivière traverse le monde du nord au sud (abscisse du lit selon z). */
export const riverX = (z) => 80 + 50 * Math.sin(z / 170) + 14 * Math.sin(z / 61 + 1.3);

function autumnRelief(x, z, seed) {
  let h = 26 + fbm(x / 320, z / 320, seed, 4) * 26 + fbm(x / 95, z / 95, seed + 3, 3) * 6;
  // collines marquées à l'ouest (forêt) et à l'est (vignes)
  h += bump(x, z, { x: -330, z: -60, h: 26, r: 120 });
  h += bump(x, z, { x: 300, z: -150, h: 22, r: 140 });
  h += bump(x, z, { x: -420, z: 420, h: 40, r: 150 });
  h += bump(x, z, { x: 520, z: 420, h: 34, r: 140 });
  // vallée de la rivière
  const d = Math.abs(x - riverX(z));
  const v = 1 - smoothstep(9, 85, d);
  if (v > 0) h = lerp(h, 4 + (d < 9 ? 0 : 0.5), v);
  if (d < 9) h = lerp(1.2, 4, d / 9);
  return h + edge(x, z, 170);
}

// --- Monde surréaliste ---------------------------------------------------------------------------

/** Îles flottantes au-dessus d'une mer de nuages (ellipses). */
export const DREAM_ISLANDS = [
  { x: -515, z: -290, rx: 195, rz: 125, h: 24 }, // départ
  { x: -250, z: -30, rx: 170, rz: 190, h: 28 },
  { x: 45, z: -25, rx: 145, rz: 125, h: 26 },
  { x: 385, z: 75, rx: 140, rz: 170, h: 34 }, // épingle
  { x: 172, z: 330, rx: 128, rz: 138, h: 30 },
  { x: 410, z: 455, rx: 180, rz: 102, h: 36 }, // arrivée
  { x: -480, z: 380, rx: 160, rz: 150, h: 40 }, // îles de décor
  { x: -90, z: -470, rx: 170, rz: 120, h: 32 },
  { x: 500, z: -380, rx: 150, rz: 140, h: 44 },
  { x: -520, z: 60, rx: 80, rz: 70, h: 55 },
  { x: 230, z: -300, rx: 70, rz: 60, h: 18 },
];
export const DREAM_SEA = -12; // niveau de la mer de nuages

function dreamRelief(x, z, seed) {
  let best = 0;
  let top = 0;
  for (const is of DREAM_ISLANDS) {
    const wob = 1 + 0.08 * fbm(x / 60 + is.x, z / 60, seed + 2, 2);
    const q = Math.sqrt(((x - is.x) / is.rx) ** 2 + ((z - is.z) / is.rz) ** 2) / wob;
    const k = smoothstep(1.0, 0.86, q); // falaise franche
    if (k > best) {
      best = k;
      top = is.h + fbm(x / 110, z / 110, seed + 7, 3) * 7 + Math.max(0, fbm(x / 40, z / 40, seed + 4, 2)) * 5;
    }
  }
  const floor = -48 + fbm(x / 150, z / 150, seed + 1, 3) * 10;
  return lerp(floor, top, best);
}

// --- Définitions ---------------------------------------------------------------------------------

export const STAGES = {
  neige: {
    id: 'neige',
    name: 'Descente des Glaciers',
    center: { x: 4200, z: 0 },
    half: HALF,
    seed: 7101,
    relief: snowRelief,
    surface: 'snow', // surface par défaut hors route
    ice: SNOW_LAKE,
    road: {
      id: 'stage-neige',
      name: 'Route des glaciers',
      kind: 'snow',
      width: 10,
      maxGrade: 0.12,
      smooth: 44,
      points: [
        [-450, -585], [-320, -598], [-180, -590], [-40, -560], [70, -510],
        [140, -478], [170, -462], [181, -444], [175, -425], [155, -414], // épingle 1
        [40, -402], [-110, -388], [-200, -372],
        [-236, -362], [-254, -347], [-258, -329], [-246, -313], [-224, -305], // épingle 2
        [-110, -285], [-10, -255],
        [55, -212], [35, -168], [80, -126], [150, -106], // esses
        [235, -58], [282, 28], [262, 112], // grande courbe
        [196, 168], [118, 222], [96, 300], // bord du lac
        [138, 372], [96, 428], [8, 448], // chicane de la forêt
        [-110, 470], [-210, 520], [-300, 590],
      ],
    },
    track: { start: 34, gridBack: 9 },
    theme: {
      sky: { zenith: '#4d7fc4', upper: '#8db4e2', rose: '#c9ddf1', horizon: '#eef4fb', sun: '#fffaf0', haze: '#dfe9f4', ground: '#c9d3df' },
      backdrop: ['#9fb4cc', '#c3d2e3'],
      fog: '#dfe9f4',
      fogScale: 0.85,
      hemi: ['#e6f0ff', '#8a98ab', 1.15],
      sun: ['#fff6ea', 2.2],
      sunAzimuth: -40,
      sunElevation: 30,
      particles: 'snow',
    },
  },
  automne: {
    id: 'automne',
    name: 'Route des Érables',
    center: { x: 6400, z: 0 },
    half: HALF,
    seed: 7202,
    relief: autumnRelief,
    surface: 'grass',
    water: { level: 5.4, kind: 'river' },
    road: {
      id: 'stage-automne',
      name: 'Route des érables',
      kind: 'road',
      width: 10,
      maxGrade: 0.11,
      smooth: 48,
      points: [
        [-620, -430], [-530, -392], [-462, -318], [-478, -226], // descente en forêt
        [-410, -160], [-312, -168], [-226, -232], [-120, -262], // esses
        [-30, -246], [70, -236], [168, -206], // premier pont (pont couvert)
        [236, -146], [262, -72], // montée dans les vignes
        [264, -32], [252, -2], [224, 14], // épingle des vignes
        [140, 66], [40, 124], // second pont
        [-62, 168], [-172, 214], [-262, 286], // ligne droite de la ferme
        [-280, 330], [-270, 370], [-236, 396], // gauche serrée
        [-140, 430], [-30, 452],
      ],
    },
    track: { start: 34, gridBack: 9 },
    theme: {
      sky: { zenith: '#3f7fc0', upper: '#86b2dc', rose: '#f2d2a8', horizon: '#f7e3c6', sun: '#fff1d6', haze: '#efdcc0', ground: '#a88a5f' },
      backdrop: ['#b48a6a', '#cfb08f'],
      fog: '#efdcc0',
      fogScale: 1,
      hemi: ['#ffe9cc', '#6a5a3c', 1.05],
      sun: ['#ffd9a8', 2.5],
      sunAzimuth: -95,
      sunElevation: 22,
      particles: 'leaves',
    },
  },
  reve: {
    id: 'reve',
    name: 'Songe Céleste',
    center: { x: 8600, z: 0 },
    half: HALF,
    seed: 7303,
    relief: dreamRelief,
    surface: 'grass',
    water: { level: DREAM_SEA, kind: 'clouds' },
    road: {
      id: 'stage-reve',
      name: 'Route du songe',
      kind: 'dream',
      width: 11,
      maxGrade: 0.1,
      smooth: 60,
      points: [
        [-640, -300], [-520, -320], [-400, -270], [-330, -170], [-280, -60],
        [-200, 30], [-90, 52], [6, 4], [92, -70], [196, -96],
        [320, -54], [400, 30], [436, 110],
        [448, 140], [442, 166], [420, 180], [394, 176], // épingle du songe
        [300, 160], [204, 222], [126, 318], [180, 418], [318, 462], [470, 440],
      ],
    },
    track: { start: 36, gridBack: 9 },
    theme: {
      sky: { zenith: '#5a3fa8', upper: '#9a74d6', rose: '#f3a9d0', horizon: '#ffd9e8', sun: '#fff4fb', haze: '#e8c8e8', ground: '#d7b5df' },
      backdrop: ['#b58ad0', '#d4b2e4'],
      fog: '#e7c6e9',
      fogScale: 1.1,
      hemi: ['#ffe3fb', '#5e4b8c', 1.2],
      sun: ['#fff0fa', 2.3],
      sunAzimuth: 120,
      sunElevation: 34,
      particles: 'motes',
    },
  },
};

export const STAGE_IDS = Object.keys(STAGES);
