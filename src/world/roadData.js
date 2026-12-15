// Tracé des routes de la map libre (fixé à la main, identique pour tous les joueurs).
// Chaque route est une suite de points de contrôle (x, z) lissée en courbe Catmull-Rom.
// Ce module est pur : il est utilisé par le jeu, les scripts de vérification et le serveur.

/**
 * kind : 'highway' (voie rapide), 'road' (route), 'col' (route de montagne), 'street' (rue de village)
 * priority : ordre de calcul des altitudes (les routes suivantes se raccordent aux précédentes)
 * maxGrade : pente maximale autorisée (0,12 = 12 %)
 * smooth : longueur de lissage du profil en mètres
 */
export const ROAD_DEFS = [
  {
    id: 'voie',
    name: 'Voie rapide',
    kind: 'highway',
    width: 14,
    closed: true,
    maxGrade: 0.1,
    smooth: 90,
    points: [
      [-430, -250], [-150, -218], [180, -240], [560, -195], [800, 60], [790, 430],
      [470, 640], [60, 690], [-380, 650], [-720, 430], [-800, 60], [-690, -170],
    ],
  },
  {
    id: 'lac',
    name: 'Tour du lac',
    kind: 'road',
    width: 12,
    closed: true,
    maxGrade: 0.08,
    smooth: 70,
    points: lakeLoopPoints(),
  },
  {
    id: 'col',
    name: 'Route du col',
    kind: 'col',
    width: 10,
    closed: false,
    maxGrade: 0.13,
    smooth: 46,
    points: [
      // les épingles sont des arcs de 20 m de rayon (la chaussée ne se replie jamais sur elle-même)
      [20, -229], [14, -262], [-40, -290], [-190, -322],
      [-217, -332], [-231, -338], [-237, -352], [-231, -366], [-217, -372], // épingle 1
      [-60, -400], [145, -428],
      [176, -435], [190, -441], [196, -455], [190, -469], [176, -475], // épingle 2
      [0, -505], [-165, -530],
      [-200, -535], [-215, -541], [-221, -556], [-215, -571], [-200, -577], // épingle 3
      [-95, -592], [-20, -598],
    ],
  },
  {
    id: 'descente',
    name: 'Descente du col',
    kind: 'col',
    width: 10,
    closed: false,
    maxGrade: 0.21,
    smooth: 50,
    points: [
      [-20, -598], [60, -612], [150, -598], [240, -560], [330, -505], [450, -482],
      [560, -432], [640, -332], [672, -205], [688, -112],
    ],
  },
  {
    id: 'route-nord',
    name: 'Route du nord',
    kind: 'road',
    width: 10,
    closed: false,
    maxGrade: 0.1,
    smooth: 60,
    points: [[-190, 250], [-186, 120], [-172, -20], [-158, -120], [-150, -218]],
  },
  {
    id: 'route-sud',
    name: 'Route du sud',
    kind: 'road',
    width: 10,
    closed: false,
    maxGrade: 0.1,
    smooth: 60,
    points: [[-190, 410], [-194, 520], [-208, 664]],
  },
  {
    id: 'route-est',
    name: 'Route du lac',
    kind: 'road',
    width: 10,
    closed: false,
    maxGrade: 0.1,
    smooth: 60,
    points: [[-30, 330], [60, 318], [150, 282], [238, 206]],
  },
  {
    id: 'route-ouest',
    name: 'Route des sables',
    kind: 'road',
    width: 10,
    closed: false,
    maxGrade: 0.1,
    smooth: 60,
    points: [[-370, 330], [-460, 292], [-540, 205], [-640, 122], [-797, 90]],
  },
  // Rues du village (grille simple autour de la rue principale)
  { id: 'rue-principale', name: 'Rue principale', kind: 'street', width: 9, closed: false, maxGrade: 0.06, smooth: 20, points: [[-370, 330], [-30, 330]] },
  { id: 'rue-ouest', name: 'Rue du garage', kind: 'street', width: 8, closed: false, maxGrade: 0.06, smooth: 20, points: [[-290, 250], [-290, 410]] },
  { id: 'rue-centre', name: 'Rue de la fontaine', kind: 'street', width: 8, closed: false, maxGrade: 0.06, smooth: 20, points: [[-190, 250], [-190, 410]] },
  { id: 'rue-est', name: 'Rue de la station', kind: 'street', width: 8, closed: false, maxGrade: 0.06, smooth: 20, points: [[-90, 250], [-90, 410]] },
  { id: 'rue-haute', name: 'Rue haute', kind: 'street', width: 8, closed: false, maxGrade: 0.06, smooth: 20, points: [[-290, 250], [-90, 250]] },
  { id: 'rue-basse', name: 'Rue basse', kind: 'street', width: 8, closed: false, maxGrade: 0.06, smooth: 20, points: [[-290, 410], [-90, 410]] },
  // Zone industrielle, branchée sur la route du nord
  { id: 'rue-entrepots', name: 'Rue des entrepôts', kind: 'street', width: 8, closed: false, maxGrade: 0.06, smooth: 20, points: [[-163, -90], [-250, -90], [-338, -90]] },
];

/** Points du tour du lac : une ellipse légèrement irrégulière autour du lac. */
function lakeLoopPoints() {
  const pts = [];
  const n = 44;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // ondulations : enchaînements de courbes (esses) propices au drift
    const wobble = 1 + 0.05 * Math.sin(a * 3 + 0.6) + 0.045 * Math.sin(a * 5 + 1.7) + 0.04 * Math.sin(a * 8 + 0.4);
    pts.push([470 + Math.cos(a) * 235 * wobble, 180 + Math.sin(a) * 178 * wobble]);
  }
  return pts;
}

/** Échantillonne une courbe Catmull-Rom centripète tous les `step` mètres environ. */
export function catmullRom(points, closed, step) {
  const out = [];
  const n = points.length;
  if (n === 2) {
    // Ligne droite
    const [a, b] = points;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const count = Math.max(2, Math.ceil(len / step));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return out;
  }
  const get = (i) => {
    if (closed) return points[((i % n) + n) % n];
    if (i < 0) {
      // point fantôme prolongeant la première tangente
      const p0 = points[0];
      const p1 = points[1];
      return [2 * p0[0] - p1[0], 2 * p0[1] - p1[1]];
    }
    if (i >= n) {
      const p0 = points[n - 1];
      const p1 = points[n - 2];
      return [2 * p0[0] - p1[0], 2 * p0[1] - p1[1]];
    }
    return points[i];
  };
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const count = Math.max(2, Math.ceil(segLen / step));
    // Paramétrisation centripète (alpha = 0,5) : pas de boucles parasites dans les virages serrés
    const d01 = Math.pow(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), 0.5) || 1e-4;
    const d12 = Math.pow(segLen, 0.5) || 1e-4;
    const d23 = Math.pow(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]), 0.5) || 1e-4;
    const t0 = 0;
    const t1 = t0 + d01;
    const t2 = t1 + d12;
    const t3 = t2 + d23;
    for (let k = 0; k < count; k++) {
      const t = t1 + ((t2 - t1) * k) / count;
      const pt = [0, 0];
      for (let c = 0; c < 2; c++) {
        const a1 = ((t1 - t) / (t1 - t0)) * p0[c] + ((t - t0) / (t1 - t0)) * p1[c];
        const a2 = ((t2 - t) / (t2 - t1)) * p1[c] + ((t - t1) / (t2 - t1)) * p2[c];
        const a3 = ((t3 - t) / (t3 - t2)) * p2[c] + ((t - t2) / (t3 - t2)) * p3[c];
        const b1 = ((t2 - t) / (t2 - t0)) * a1 + ((t - t0) / (t2 - t0)) * a2;
        const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;
        pt[c] = ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
      }
      out.push(pt);
    }
  }
  if (!closed) out.push([points[n - 1][0], points[n - 1][1]]);
  return out;
}

/**
 * Construit les tracés échantillonnés (sans altitude) de toutes les routes.
 * Renvoie { id, def, xs, zs, s, length, closed, width } pour chaque route.
 */
export function buildRoadPaths(step = 2) {
  return ROAD_DEFS.map((def) => {
    const pts = catmullRom(def.points, def.closed, step);
    const n = pts.length;
    const xs = new Float64Array(n);
    const zs = new Float64Array(n);
    const s = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = pts[i][0];
      zs[i] = pts[i][1];
      if (i > 0) s[i] = s[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    }
    let length = s[n - 1];
    if (def.closed) length += Math.hypot(xs[0] - xs[n - 1], zs[0] - zs[n - 1]);
    return { id: def.id, def, xs, zs, s, length, closed: def.closed, width: def.width };
  });
}

/** Position (x, z) et direction sur un tracé à l'abscisse curviligne `dist` (mètres). */
export function pointAt(path, dist) {
  const n = path.xs.length;
  let d = dist;
  if (path.closed) d = ((d % path.length) + path.length) % path.length;
  else d = Math.max(0, Math.min(path.s[n - 1], d));
  // recherche dichotomique du segment
  let lo = 0;
  let hi = n - 1;
  if (path.closed && d >= path.s[n - 1]) {
    lo = n - 1;
  } else {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (path.s[mid] <= d) lo = mid;
      else hi = mid;
    }
  }
  const i0 = lo;
  const i1 = path.closed ? (lo + 1) % n : Math.min(lo + 1, n - 1);
  const s0 = path.s[i0];
  const s1 = i1 === 0 ? path.length : path.s[i1];
  const t = s1 > s0 ? (d - s0) / (s1 - s0) : 0;
  const x = path.xs[i0] + (path.xs[i1] - path.xs[i0]) * t;
  const z = path.zs[i0] + (path.zs[i1] - path.zs[i0]) * t;
  let dx = path.xs[i1] - path.xs[i0];
  let dz = path.zs[i1] - path.zs[i0];
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  const y = path.ys ? path.ys[i0] + (path.ys[i1] - path.ys[i0]) * t : 0;
  return { x, y, z, dx, dz, index: i0, t };
}
