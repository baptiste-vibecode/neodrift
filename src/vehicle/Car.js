// Modèles 3D des voitures, construits dans le code (low-poly, ombrage plat).
// Silhouette d'abord : une caisse extrudée depuis un profil latéral propre à chaque voiture,
// un habitacle vitré, puis les détails fonctionnels (phares, feux, calandre, rétroviseurs,
// aileron, prise d'air, galerie de toit…). Les cosmétiques changent peinture, jantes et traces.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { findCosmetic } from '../config/cosmetics.js';

/**
 * Profils latéraux (u : 0 = avant, 1 = arrière ; v : 0 = bas de caisse, 1 = haut de caisse).
 * `cabin` : profil de l'habitacle vitré (v relatif à la hauteur totale).
 */
const SHAPES = {
  pulse: {
    lower: [[0, 0.1], [0, 0.42], [0.04, 0.5], [0.3, 0.56], [0.94, 0.58], [1, 0.52], [1, 0.1]],
    cabin: [[0.3, 0.56], [0.47, 0.96], [0.86, 0.97], [0.96, 0.6]],
    cabinWidth: 0.84,
    extras: ['mirrors'],
  },
  vandal: {
    lower: [[0, 0.12], [0, 0.46], [0.03, 0.55], [0.42, 0.6], [0.88, 0.6], [1, 0.62], [1, 0.12]],
    cabin: [[0.42, 0.6], [0.55, 0.95], [0.78, 0.95], [0.9, 0.62]],
    cabinWidth: 0.8,
    extras: ['mirrors', 'scoop', 'stripes', 'ducktail'],
  },
  titan: {
    lower: [[0, 0.16], [0, 0.5], [0.05, 0.58], [0.28, 0.6], [1, 0.6], [1, 0.16]],
    cabin: [[0.28, 0.6], [0.38, 0.97], [0.98, 0.97], [0.99, 0.6]],
    cabinWidth: 0.9,
    extras: ['mirrors', 'rack', 'bullbar', 'spare', 'flares'],
  },
  kaze: {
    lower: [[0, 0.12], [0, 0.4], [0.05, 0.47], [0.38, 0.52], [0.92, 0.55], [1, 0.58], [1, 0.12]],
    cabin: [[0.38, 0.52], [0.52, 0.9], [0.74, 0.9], [0.92, 0.57]],
    cabinWidth: 0.8,
    extras: ['mirrors', 'wing', 'popups', 'skirts'],
  },
  nova: {
    lower: [[0, 0.12], [0, 0.32], [0.08, 0.4], [0.4, 0.48], [0.82, 0.55], [1, 0.6], [1, 0.12]],
    cabin: [[0.33, 0.47], [0.5, 0.9], [0.68, 0.9], [0.86, 0.56]],
    cabinWidth: 0.74,
    extras: ['mirrors', 'bigwing', 'intakes', 'skirts', 'diffuser'],
  },
};

// Carrosseries modélisées dans Blender (public/models/cars/<id>.glb), chargées une fois au démarrage.
// Chaque modèle est découpé en morceaux par rôle de matériau (paint, glass, trim, chrome, light_head,
// light_tail, plate, accent) ; le jeu applique ses propres matériaux (peinture choisie, feux animés).
const templates = {};

/** Charge les carrosseries ; une voiture dont le modèle manque garde sa version construite dans le code. */
export async function loadCarModels(ids) {
  // modèles compressés (Draco) : décodeur WebAssembly copié dans public/draco
  const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`).setDecoderConfig({ type: 'wasm' });
  const loader = new GLTFLoader().setDRACOLoader(draco);
  await Promise.all(
    ids.map(async (id) => {
      try {
        const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/cars/${id}.glb?v=${__ASSET_VERSION__}`);
        gltf.scene.updateMatrixWorld(true);
        const parts = [];
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const geometry = o.geometry.clone();
          geometry.applyMatrix4(o.matrixWorld);
          geometry.computeBoundingSphere();
          parts.push({ role: o.material?.name || 'trim', geometry });
        });
        templates[id] = parts;
      } catch (err) {
        console.warn(`Modèle ${id} indisponible, version de secours utilisée.`, err);
      }
    }),
  );
  draco.dispose(); // libère le décodeur (ses travailleurs) une fois tout chargé
}

// Matériaux partagés (créés une fois)
let shared = null;
function sharedMaterials() {
  if (shared) return shared;
  shared = {
    glass: new THREE.MeshStandardMaterial({ color: '#1c2230', roughness: 0.15, metalness: 0.4, flatShading: true }),
    trim: new THREE.MeshStandardMaterial({ color: '#16161a', roughness: 0.6, metalness: 0.2, flatShading: true }),
    tire: new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.95, metalness: 0, flatShading: true }),
    head: new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#fff1cf', emissiveIntensity: 1.5, roughness: 0.3 }),
    plate: new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.6 }),
    chromeTrim: new THREE.MeshStandardMaterial({ color: '#d9dce3', roughness: 0.2, metalness: 1 }),
    // versions lisses pour les carrosseries Blender (normales lissées par angle à l'export)
    glassSmooth: new THREE.MeshPhysicalMaterial({ color: '#141a26', roughness: 0.05, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.4 }),
    trimSmooth: new THREE.MeshStandardMaterial({ color: '#141417', roughness: 0.55, metalness: 0.2 }),
    stripe: new THREE.MeshPhysicalMaterial({ color: '#f2efe8', roughness: 0.35, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 }),
    accent: new THREE.MeshPhysicalMaterial({ color: '#F26B3A', roughness: 0.3, metalness: 0.1, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
    // rôles ajoutés par les modèles Blender détaillés
    carbon: new THREE.MeshPhysicalMaterial({ color: '#1a1b1f', roughness: 0.35, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }),
    lamp: new THREE.MeshPhysicalMaterial({ color: '#0d1118', roughness: 0.08, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.02 }),
    amber: new THREE.MeshStandardMaterial({ color: '#7a3a05', emissive: '#ff9a1f', emissiveIntensity: 1.2, roughness: 0.35 }),
    tireSmooth: new THREE.MeshStandardMaterial({ color: '#17171a', roughness: 0.92, metalness: 0 }),
    brakeDisc: new THREE.MeshStandardMaterial({ color: '#6d6f75', roughness: 0.45, metalness: 0.9 }),
    caliper: new THREE.MeshStandardMaterial({ color: '#d8432a', roughness: 0.4, metalness: 0.3 }),
    shadow: null,
  };
  // Ombre de contact (utilisée quand les ombres temps réel sont désactivées)
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  shared.shadowTex = new THREE.CanvasTexture(c);
  shared.shadow = new THREE.MeshBasicMaterial({ map: shared.shadowTex, transparent: true, depthWrite: false });
  return shared;
}

/**
 * Matériau de peinture selon la finition choisie. `smooth` : carrosserie Blender (ombrage lisse,
 * vernis qui reflète le ciel) ; sinon ombrage plat de la version de secours.
 */
export function createPaintMaterial(paintId, smooth = false) {
  const paint = findCosmetic('paints', paintId) || findCosmetic('paints', 'p-orange');
  const base = { color: paint.color, flatShading: !smooth };
  const Mat = smooth ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const coat = smooth ? { clearcoat: 1, clearcoatRoughness: 0.08 } : {};
  switch (paint.finish) {
    case 'matte':
      return new THREE.MeshStandardMaterial({ ...base, roughness: 0.9, metalness: 0.05 });
    case 'chrome':
      return new Mat({ ...base, roughness: 0.1, metalness: 1, envMapIntensity: 1.3 });
    case 'neon': {
      const m = new Mat({ ...base, ...coat, roughness: 0.4, metalness: 0.3, emissive: paint.glow, emissiveIntensity: 0.35 });
      m.userData.neon = true;
      return m;
    }
    default:
      return new Mat({ ...base, ...coat, roughness: 0.42, metalness: 0.2 });
  }
}

/** Extrude un profil latéral sur la largeur de la voiture (axe X). */
function extrudeProfile(points, length, height, width, bevel) {
  const shape = new THREE.Shape();
  points.forEach(([u, v], i) => {
    const x = (u - 0.5) * length; // le long de la voiture (avant = -)
    const y = v * height;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 1,
    curveSegments: 1,
  });
  // forme dans le plan (x = longueur, y = hauteur), extrusion selon z → on tourne pour que
  // la longueur soit sur -Z/+Z et la largeur sur X
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // x (longueur) → z : l'avant (u = 0) se retrouve vers -Z
  return geo;
}

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

// Géométries de roue partagées par (rayon, largeur, jante) : construites une fois, jamais libérées
const wheelGeoCache = new Map();

/** Géométries d'une roue (axe X, face extérieure vers +X). */
function wheelGeometries(radius, width, spokes) {
  const key = `${radius.toFixed(3)}|${width.toFixed(3)}|${spokes}`;
  if (wheelGeoCache.has(key)) return wheelGeoCache.get(key);
  const r = radius;
  const w = width;
  const lathe = (pts, seg) => {
    const g = new THREE.LatheGeometry(pts.map(([rad, y]) => new THREE.Vector2(rad, y)), seg);
    g.rotateZ(-Math.PI / 2); // axe de révolution Y → X
    return g;
  };
  // Pneu : flancs arrondis, bande de roulement légèrement bombée
  const tire = lathe(
    [
      [0.7 * r, -w / 2],
      [0.9 * r, -w / 2],
      [0.975 * r, -0.44 * w],
      [r, -0.3 * w],
      [r, 0.3 * w],
      [0.975 * r, 0.44 * w],
      [0.9 * r, w / 2],
      [0.7 * r, w / 2],
    ],
    28,
  );
  // Jante : fût, rebord poli, voile en retrait
  const parts = [
    lathe(
      [
        [0.69 * r, -0.42 * w],
        [0.69 * r, 0.36 * w],
        [0.73 * r, 0.42 * w],
        [0.7 * r, 0.47 * w],
        [0.66 * r, 0.44 * w],
        [0.66 * r, 0.2 * w],
      ],
      28,
    ),
  ];
  const face = 0.24 * w; // plan des branches, en retrait du rebord
  const hub = new THREE.CylinderGeometry(0.17 * r, 0.2 * r, 0.12 * w, 12);
  hub.rotateZ(-Math.PI / 2);
  hub.translate(face + 0.04 * w, 0, 0);
  parts.push(hub);
  if (spokes === 0) {
    // jante pleine (« aéro ») légèrement bombée
    parts.push(lathe([[0.66 * r, face - 0.02 * w], [0.45 * r, face + 0.03 * w], [0.18 * r, face + 0.05 * w], [0, face + 0.05 * w]], 28));
  } else {
    const thin = spokes > 6;
    for (let i = 0; i < spokes; i++) {
      const len = 0.52 * r;
      const sp = new THREE.BoxGeometry(0.07 * w, len, (thin ? 0.075 : 0.13) * r);
      sp.translate(face, 0.15 * r + len / 2, 0);
      sp.rotateX((i / spokes) * Math.PI * 2);
      parts.push(sp);
    }
  }
  for (const g of parts) for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
  const rim = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  // Fond de jante sombre (cache l'intérieur) et disque de frein
  const back = new THREE.CylinderGeometry(0.66 * r, 0.66 * r, 0.02, 24);
  back.rotateZ(-Math.PI / 2);
  back.translate(-0.3 * w, 0, 0);
  const disc = new THREE.CylinderGeometry(0.55 * r, 0.55 * r, 0.03, 24);
  disc.rotateZ(-Math.PI / 2);
  disc.translate(0.02 * w, 0, 0);
  const caliper = new THREE.BoxGeometry(0.09, 0.3 * r, 0.24 * r);
  caliper.translate(0.06 * w, 0.48 * r, 0);
  caliper.rotateX(-0.6);
  const geos = { tire, rim, back, disc, caliper };
  wheelGeoCache.set(key, geos);
  return geos;
}

/** Roue : pneu, jante (forme selon le cosmétique), frein. */
function buildWheel(radius, width, rimId, mats) {
  const rim = findCosmetic('rims', rimId) || findCosmetic('rims', 'r-classic');
  const g = wheelGeometries(radius, width, rim.spokes);
  const group = new THREE.Group();
  const spin = new THREE.Group(); // tourne avec la vitesse
  group.add(spin);
  const rimMat = new THREE.MeshStandardMaterial({ color: rim.color, roughness: 0.28, metalness: 0.85 });
  const add = (parent, geo, mat, name) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.userData.sharedGeometry = true;
    parent.add(m);
    return m;
  };
  add(spin, g.tire, mats.tireSmooth, 'tire');
  add(spin, g.rim, rimMat, 'rim');
  add(spin, g.back, mats.trimSmooth, 'rimBack');
  add(spin, g.disc, mats.brakeDisc, 'disc');
  add(group, g.caliper, mats.caliper, 'caliper'); // l'étrier ne tourne pas
  group.userData.rimMaterial = rimMat;
  return { group, spin };
}

/**
 * Construit une voiture.
 * @param {object} carDef  définition (config/cars.js)
 * @param {object} look  { paint, rims } identifiants de cosmétiques
 * @param {object} [opts]  { ghost: true } pour le fantôme transparent
 */
export function buildCarModel(carDef, look = {}, opts = {}) {
  const mats = sharedMaterials();
  const shape = SHAPES[carDef.id] || SHAPES.pulse;
  const b = carDef.body;
  const root = new THREE.Group();
  root.name = `car-${carDef.id}`;
  const bodyGroup = new THREE.Group(); // la caisse (penche avec la suspension)
  root.add(bodyGroup);

  const template = templates[carDef.id];
  const paint = createPaintMaterial(look.paint || carDef.defaultPaint, !!template);
  const L = b.length;
  const H = b.height;
  const W = b.width;
  // Le bas de caisse arrive un peu au-dessus du centre des roues : les pneus sont à moitié
  // cachés dans les passages de roue (centre des roues au repos ≈ -0,24 m sous l'origine)
  const yBase = -0.244 - 0.1 * H + b.wheelRadius * 0.22;

  const tailMat = new THREE.MeshStandardMaterial({ color: '#5a0d10', emissive: '#ff2a2a', emissiveIntensity: 1.8, roughness: 0.4 });
  let headlights = [];
  if (template) {
    // Carrosserie modélisée dans Blender (tools/blender/build_cars.py) : un maillage par matériau
    const roles = { paint, glass: mats.glassSmooth, trim: mats.trimSmooth, chrome: mats.chromeTrim, light_head: mats.head, light_tail: tailMat, plate: mats.plate, accent: mats.accent, stripe: mats.stripe, carbon: mats.carbon, lamp: mats.lamp, amber: mats.amber };
    for (const part of template) {
      const mesh = new THREE.Mesh(part.geometry, roles[part.role] || mats.trimSmooth);
      mesh.name = part.role;
      mesh.userData.sharedGeometry = true;
      mesh.userData.keep = true; // déjà un seul maillage par matériau
      bodyGroup.add(mesh);
    }
  } else {
    // Repli (modèle non chargé) : carrosserie construite dans le code
    // Caisse basse
    const lower = new THREE.Mesh(extrudeProfile(shape.lower, L, H, W, 0.06), paint);
    lower.position.y = yBase;
    lower.name = 'bodyLower';
    bodyGroup.add(lower);
    // Habitacle vitré
    const cabinPts = [...shape.cabin.map(([u, v]) => [u, v])];
    cabinPts.push([cabinPts[cabinPts.length - 1][0] - 0.02, cabinPts[0][1]]);
    const cabin = new THREE.Mesh(extrudeProfile(cabinPts, L, H, W * shape.cabinWidth, 0.04), mats.glass);
    cabin.position.y = yBase;
    cabin.name = 'cabinGlass';
    bodyGroup.add(cabin);
    // Toit couleur carrosserie
    const roofFront = shape.cabin[1];
    const roofRear = shape.cabin[2];
    const roofLen = (roofRear[0] - roofFront[0]) * L;
    const roof = box(W * shape.cabinWidth * 0.96, 0.05, roofLen * 0.98, paint, 0, yBase + roofFront[1] * H + 0.02, ((roofFront[0] + roofRear[0]) / 2 - 0.5) * L);
    roof.name = 'roof';
    bodyGroup.add(roof);

    // Montants de pare-brise (couleur carrosserie) pour casser la bulle vitrée
    const pillarGeo = new THREE.BoxGeometry(0.06, 0.06, 1);
    for (const side of [-1, 1]) {
      const a = shape.cabin[0];
      const c = shape.cabin[1];
      const p0 = new THREE.Vector3(side * W * shape.cabinWidth * 0.49, yBase + a[1] * H, (a[0] - 0.5) * L);
      const p1 = new THREE.Vector3(side * W * shape.cabinWidth * 0.47, yBase + c[1] * H, (c[0] - 0.5) * L);
      const pillar = new THREE.Mesh(pillarGeo, paint);
      pillar.position.copy(p0).add(p1).multiplyScalar(0.5);
      pillar.scale.z = p0.distanceTo(p1);
      pillar.lookAt(p1.clone().add(root.position));
      bodyGroup.add(pillar);
    }

    // Phares (avant = -Z) et feux arrière
    const frontZ = -L / 2 - 0.01;
    const rearZ = L / 2 + 0.01;
    const lightY = yBase + shape.lower[1][1] * H * 0.88;
    headlights = [];
    for (const side of [-1, 1]) {
      const hl = box(W * 0.2, 0.1, 0.06, mats.head, side * W * 0.32, lightY, frontZ);
      hl.name = 'headlight';
      headlights.push(hl);
      bodyGroup.add(hl);
    }
    const rearV = shape.lower[shape.lower.length - 2][1];
    const tailY = yBase + rearV * H * 0.82;
    for (const side of [-1, 1]) {
      const tl = box(W * 0.26, 0.09, 0.05, tailMat, side * W * 0.3, tailY, rearZ);
      tl.name = 'taillight';
      bodyGroup.add(tl);
    }
    // Calandre, plaques, bas de caisse sombre
    bodyGroup.add(box(W * 0.36, 0.12, 0.04, mats.trim, 0, lightY - 0.12, frontZ));
    bodyGroup.add(box(0.36, 0.1, 0.02, mats.plate, 0, yBase + 0.12 * H + 0.1, rearZ + 0.01));
    bodyGroup.add(box(W * 0.98, 0.1, L * 0.96, mats.trim, 0, yBase + 0.06, 0));

    // Détails propres à chaque modèle
    const ex = new Set(shape.extras);
    if (ex.has('mirrors')) {
      const c0 = shape.cabin[0];
      for (const side of [-1, 1]) {
        bodyGroup.add(box(0.16, 0.09, 0.12, paint, side * (W * 0.5 + 0.06), yBase + c0[1] * H + 0.12, (c0[0] - 0.5) * L + 0.12));
      }
    }
    if (ex.has('scoop')) bodyGroup.add(box(W * 0.3, 0.1, L * 0.18, mats.trim, 0, yBase + 0.59 * H + 0.04, -L * 0.25));
    if (ex.has('stripes')) {
      const stripeMat = new THREE.MeshStandardMaterial({ color: '#F26B3A', roughness: 0.4, flatShading: true });
      for (const side of [-1, 1]) bodyGroup.add(box(0.14, 0.012, L * 0.4, stripeMat, side * 0.16, yBase + 0.6 * H + 0.006, -L * 0.28));
      for (const side of [-1, 1]) bodyGroup.add(box(0.14, 0.012, L * 0.1, stripeMat, side * 0.16, yBase + 0.62 * H + 0.006, L * 0.44));
    }
    if (ex.has('ducktail')) bodyGroup.add(box(W * 0.9, 0.06, 0.2, paint, 0, yBase + 0.64 * H, L * 0.46));
    if (ex.has('wing')) {
      bodyGroup.add(box(W * 0.92, 0.04, 0.26, paint, 0, yBase + 0.74 * H, L * 0.45));
      for (const side of [-1, 1]) bodyGroup.add(box(0.05, 0.16, 0.14, mats.trim, side * W * 0.34, yBase + 0.65 * H, L * 0.45));
    }
    if (ex.has('bigwing')) {
      bodyGroup.add(box(W * 1.0, 0.05, 0.34, mats.trim, 0, yBase + 0.86 * H, L * 0.44));
      for (const side of [-1, 1]) bodyGroup.add(box(0.05, 0.3, 0.2, mats.trim, side * W * 0.3, yBase + 0.72 * H, L * 0.44));
    }
    if (ex.has('popups')) {
      for (const side of [-1, 1]) bodyGroup.add(box(W * 0.2, 0.05, 0.22, paint, side * W * 0.32, yBase + 0.48 * H, -L * 0.42));
    }
    if (ex.has('intakes')) {
      for (const side of [-1, 1]) bodyGroup.add(box(0.04, 0.16, 0.5, mats.trim, side * W * 0.5, yBase + 0.3 * H, L * 0.12));
    }
    if (ex.has('skirts')) {
      for (const side of [-1, 1]) bodyGroup.add(box(0.05, 0.08, L * 0.5, mats.trim, side * W * 0.5, yBase + 0.08, 0));
    }
    if (ex.has('diffuser')) bodyGroup.add(box(W * 0.7, 0.1, 0.18, mats.trim, 0, yBase + 0.08, L * 0.48));
    if (ex.has('rack')) {
      const top = yBase + 0.97 * H + 0.08;
      for (const side of [-1, 1]) bodyGroup.add(box(0.05, 0.05, L * 0.5, mats.trim, side * W * 0.38, top, L * 0.12));
      for (const k of [-0.1, 0.12, 0.34]) bodyGroup.add(box(W * 0.78, 0.04, 0.05, mats.trim, 0, top, L * k));
    }
    if (ex.has('bullbar')) {
      bodyGroup.add(box(W * 0.8, 0.07, 0.07, mats.trim, 0, yBase + 0.38 * H, frontZ - 0.12));
      bodyGroup.add(box(W * 0.8, 0.07, 0.07, mats.trim, 0, yBase + 0.18 * H, frontZ - 0.12));
    }
    if (ex.has('spare')) {
      const spare = new THREE.Mesh(new THREE.CylinderGeometry(b.wheelRadius * 0.9, b.wheelRadius * 0.9, 0.22, 10), mats.tire);
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, yBase + 0.5 * H, rearZ + 0.12);
      bodyGroup.add(spare);
    }
    if (ex.has('flares')) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bodyGroup.add(box(0.12, 0.12, b.wheelRadius * 2.6, mats.trim, sx * W * 0.5, yBase + 0.45 * H * 0.6 + b.wheelRadius * 0.5, (sz * b.wheelBase) / 2));
    }

  }

  // Roues
  const wheels = [];
  const tireWidth = b.wheelRadius * 0.7;
  const hw = W / 2 - tireWidth * 0.56; // pneus juste en retrait des flancs
  const hl = b.wheelBase / 2;
  if (!template) {
    // Passages de roue : demi-disques sombres sur les flancs, au-dessus de chaque roue
    const archGeo = new THREE.CircleGeometry(b.wheelRadius * 1.18, 12, 0, Math.PI);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const arch = new THREE.Mesh(archGeo, mats.trim);
        arch.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
        arch.position.set(sx * (W / 2 + 0.004), -0.244, sz * hl);
        bodyGroup.add(arch);
      }
    }
  }
  for (const [x, z, front] of [[-hw, -hl, true], [hw, -hl, true], [-hw, hl, false], [hw, hl, false]]) {
    const { group, spin } = buildWheel(b.wheelRadius, tireWidth, look.rims || 'r-classic', mats);
    group.position.set(x, -0.244, z); // hauteur de roue au repos (suspension en charge statique)
    if (x < 0) group.rotation.y = Math.PI; // jante visible des deux côtés
    root.add(group);
    wheels.push({ group, spin, front, left: x < 0, baseY: 0 });
  }

  // Ombre de contact
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.5, L * 1.25), mats.shadow);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = -b.wheelRadius + 0.03;
  blob.renderOrder = -1;
  root.add(blob);

  // Carrosserie : les pièces fixes sont fusionnées par matériau (≈ 30 appels de dessin en moins,
  // doublés par le passage des ombres). Les matériaux restent partagés : feux et peinture s'animent pareil.
  mergeByMaterial(bodyGroup);

  root.traverse((o) => {
    if (o.isMesh && o !== blob) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });

  if (opts.ghost) applyGhost(root, blob);

  return {
    root,
    bodyGroup,
    wheels,
    blob,
    paint,
    tailMat,
    headlights,
    dims: { length: L, width: W, height: H },
  };
}

/** Fusionne les maillages d'un groupe qui partagent le même matériau. */
function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh || o.userData.keep) return;
    const list = buckets.get(o.material) || [];
    list.push(o);
    buckets.set(o.material, list);
  });
  const rel = new THREE.Matrix4();
  for (const [material, meshes] of buckets) {
    if (meshes.length < 2) continue;
    const geos = meshes.map((m) => {
      rel.multiplyMatrices(inv, m.matrixWorld);
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(rel);
      // mêmes attributs pour tous : position, normale, uv
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.attributes.position.count) * 2), 2));
      g.clearGroups();
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    for (const m of meshes) {
      m.parent.remove(m);
      m.geometry.dispose();
    }
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = meshes[0].name || 'carrosserie';
    group.add(mesh);
  }
}

/** Transforme un modèle en fantôme transparent (meilleur temps). */
function applyGhost(root, blob) {
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#F2A07B', transparent: true, opacity: 0.3, depthWrite: false });
  root.traverse((o) => {
    if (o.isMesh) {
      o.material = ghostMat;
      o.castShadow = false;
    }
  });
  blob.visible = false;
}

/**
 * Voiture affichée : relie le modèle à la physique (position interpolée, roues, feux).
 */
export class CarView {
  constructor(scene, carDef, look, opts = {}) {
    this.scene = scene;
    this.carDef = carDef;
    this.look = { ...look };
    this.opts = opts;
    this.model = buildCarModel(carDef, look, opts);
    scene.add(this.model.root);
    this.time = 0;
    this._pos = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
  }

  /** Change de voiture ou de cosmétiques (reconstruit le modèle). */
  rebuild(carDef, look) {
    this.scene.remove(this.model.root);
    disposeModel(this.model.root);
    this.carDef = carDef;
    this.look = { ...look };
    this.model = buildCarModel(carDef, look, this.opts);
    this.scene.add(this.model.root);
  }

  setEnvMap(envMap) {
    this.model.root.traverse((o) => {
      if (o.isMesh && o.material && o.material.isMeshStandardMaterial) {
        o.material.envMap = envMap;
        o.material.needsUpdate = true;
      }
    });
  }

  setShadowBlob(visible) {
    this.model.blob.visible = visible && !this.opts.ghost;
  }

  /**
   * Met à jour l'affichage à partir de la physique.
   * @param {import('./CarPhysics.js').CarPhysics} physics
   * @param {number} alpha  interpolation entre deux pas physiques
   * @param {number} dt
   * @param {{brake:number}} input
   */
  update(physics, alpha, dt, input) {
    this.time += dt;
    physics.interpolate(alpha, this._pos, this._quat);
    const root = this.model.root;
    root.position.copy(this._pos);
    root.quaternion.copy(this._quat);
    // Roues : hauteur de suspension, braquage, rotation
    let sum = 0;
    physics.wheels.forEach((w, i) => {
      const view = this.model.wheels[i];
      if (!view) return;
      const len = Math.min(Math.max(w.suspensionLength, 0), physics.rest);
      sum += len;
      view.group.position.y = -len;
      view.group.rotation.y = (view.left ? Math.PI : 0) - (w.front ? w.steer : 0);
      view.spin.rotation.x = view.left ? w.spin : -w.spin;
    });
    this.model.blob.position.y = -sum / 4 - physics.wheelRadius + 0.03;
    // Feux stop
    const braking = input && (input.brake > 0.1 || input.handbrake);
    this.model.tailMat.emissiveIntensity = braking ? 4.5 : 1.8;
    // Peinture néon : pulsation lente
    if (this.model.paint.userData.neon) {
      this.model.paint.emissiveIntensity = 0.3 + 0.18 * Math.sin(this.time * 2.4);
    }
  }

  /** Pose directe (fantôme, garage). */
  setPose(position, quaternion) {
    this.model.root.position.copy(position);
    this.model.root.quaternion.copy(quaternion);
  }

  setVisible(v) {
    this.model.root.visible = v;
  }

  dispose() {
    this.scene.remove(this.model.root);
    disposeModel(this.model.root);
  }
}

export function disposeModel(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      if (!o.userData.sharedGeometry) o.geometry.dispose();
      // les matériaux partagés sont conservés
      const m = o.material;
      if (m && shared && !Object.values(shared).includes(m)) m.dispose();
    }
  });
}
