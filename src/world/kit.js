// Kit de décor modélisé dans Blender (public/models/world/kit.glb, tools/blender/build_world.py).
// Le fichier contient un objet par modèle ; chaque morceau porte un matériau dont le nom est un
// « rôle » (wall, roof, glass, glow…). Le jeu en tire des géométries à couleurs par sommet :
// une partie « solide » (matériau Lambert à ombrage plat, partagé par tout le décor) et une partie
// « lumineuse » (lampes, fenêtres allumées) dessinée avec un matériau qui alimente le bloom.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const parts = new Map(); // nom du modèle -> [{ role, geometry, color }]

const LIT_WINDOW = new THREE.Color('#FFC977');
const DARK_WINDOW = { glass: new THREE.Color('#2C3442'), glassB: new THREE.Color('#334055') };

/**
 * Charge un fichier de kit (un objet par modèle) : nom du modèle -> [{ role, geometry, color }].
 * Les mondes des courses hors map ont chacun le leur (models/stages/<monde>.glb).
 */
export async function loadKitParts(path, into = new Map()) {
  const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${path}?v=${__ASSET_VERSION__}`);
  for (const root of gltf.scene.children) {
    const list = [];
    root.traverse((o) => {
      if (!o.isMesh) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', o.geometry.attributes.position);
      if (o.geometry.index) geo.setIndex(o.geometry.index);
      const color = o.material?.color ? o.material.color.clone() : new THREE.Color('#cccccc');
      list.push({ role: o.material?.name || 'wall', geometry: geo, color });
    });
    into.set(root.name, list);
  }
  return into;
}

/** Géométries { solid, glow } d'une liste de morceaux (rôles « glow… » = lumineux). */
export function partsGeometry(list) {
  const solid = [];
  const glow = [];
  for (const p of list) (p.role.startsWith('glow') ? glow : solid).push(painted(p.geometry, p.color));
  return { solid: solid.length ? mergeGeometries(solid) : null, glow: glow.length ? mergeGeometries(glow) : null };
}

/** Charge le kit (une fois). Renvoie false si le fichier est indisponible. */
export async function loadWorldKit() {
  if (parts.size) return true;
  try {
    await loadKitParts('models/world/kit.glb', parts);
    return true;
  } catch (err) {
    console.warn('Kit de décor indisponible, décor simplifié utilisé.', err);
    return false;
  }
}

export const kitLoaded = () => parts.size > 0;
export const hasKitAsset = (name) => parts.has(name);

/** Copie une géométrie et la peint d'une couleur unie. */
function painted(geo, color) {
  const g = geo.clone();
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

const _c = new THREE.Color();
const cache = new Map();

/**
 * Géométries d'un modèle, prêtes à dessiner : { solid, glow } (glow peut être null).
 * opts.colors : { rôle: '#couleur' } pour recolorer (murs, toit, volets…)
 * opts.lit : [glass, glassB] fenêtres allumées ou non
 * opts.tint : facteur multiplicatif global (variété des instances)
 * Le résultat est mis en cache : ne pas le modifier (le cloner avant de le transformer).
 */
export function kitGeometry(name, opts = {}) {
  const key = `${name}|${JSON.stringify(opts.colors || {})}|${opts.lit ? opts.lit.join() : ''}`;
  if (cache.has(key)) return cache.get(key);
  const list = parts.get(name);
  if (!list) return null;
  const solid = [];
  const glow = [];
  for (const p of list) {
    let color = p.color;
    let lit = p.role === 'glow';
    if (opts.colors && opts.colors[p.role]) color = _c.set(opts.colors[p.role]).clone();
    if (p.role === 'glass' || p.role === 'glassB') {
      const on = opts.lit ? opts.lit[p.role === 'glass' ? 0 : 1] : false;
      color = on ? LIT_WINDOW : DARK_WINDOW[p.role];
      lit = on;
    }
    (lit ? glow : solid).push(painted(p.geometry, color));
  }
  const out = {
    solid: solid.length ? mergeGeometries(solid) : null,
    glow: glow.length ? mergeGeometries(glow) : null,
  };
  cache.set(key, out);
  return out;
}

/** Matrice de pose d'un élément (position, rotation autour de Y, échelle). */
export function placementMatrix(x, y, z, rot = 0, scale = 1, out = new THREE.Matrix4()) {
  return out.compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
    new THREE.Vector3(scale, scale, scale),
  );
}
