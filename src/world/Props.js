// Décor de la map, construit à partir du kit modélisé dans Blender (world/kit.js) :
// - bâtiments, mobilier, éoliennes… fusionnés par blocs de 128 m (deux appels de dessin par bloc :
//   partie solide + partie lumineuse), masqués au-delà de la distance de vue ;
// - arbres, rochers, buissons en InstancedMesh avec deux niveaux de détail selon la distance ;
// - enseignes et panneaux publicitaires regroupés dans une seule texture ;
// - rotors des éoliennes animés, fils électriques tendus entre les poteaux ;
// - cônes renversables (corps physiques dynamiques).
// Bâtiments, arbres, rochers, lampadaires, clôtures… sont des obstacles physiques fixes.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPropLayout, LANDMARKS, FIELDS } from './propLayout.js';
import { FIELD_COLORS } from './Terrain.js';
import { KIT_SPECS, BREAKABLE } from './kitSpecs.js';
import { Breakables } from './Breakables.js';
import { kitGeometry, kitLoaded, placementMatrix } from './kit.js';
import { GROUPS, groups } from '../vehicle/CarPhysics.js';

const CHUNK = 128; // taille des blocs de décor fusionné (m)

/** Peint une géométrie d'une couleur unie (attribut de couleur par sommet), sans normales ni UV. */
function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.attributes.position);
  out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return out;
}

function placed(geo, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) {
  geo.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
      new THREE.Vector3(sx, sy, sz),
    ),
  );
  return geo;
}

function quatY(a) {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
}

/** Variation de teinte (multiplicative) propre à chaque instance. */
function tintFor(amount) {
  return (it, c) => {
    const k = 1 - amount + (it.tint ?? Math.abs(Math.sin(it.x * 12.9 + it.z * 78.2)) % 1) * amount * 2;
    c.setRGB(k, k * (0.98 + 0.04 * ((Math.abs(it.x) * 0.37) % 1)), k);
  };
}

// --- Enseignes et publicités (une seule texture) -----------------------------------------------

const SHOP_NAMES = ['BOULANGERIE', 'PHARMACIE', 'TABAC PRESSE', 'FLEURISTE', 'BOUCHERIE', 'ÉPICERIE', 'LIBRAIRIE', 'COIFFURE', 'QUINCAILLERIE', 'PRIMEUR'];
const CAFE_NAMES = ['CAFÉ DU COIN', 'BRASSERIE', 'PIZZERIA', 'BISTROT', 'CRÊPERIE', 'GLACIER'];
const ADS = [
  { title: 'NEODRIFT', sub: 'Glisse en liberté', bg: '#F26B3A', fg: '#ffffff' },
  { title: 'STATION NEO', sub: 'Ouvert 24 h / 24', bg: '#1D1F24', fg: '#F26B3A' },
  { title: 'GARAGE', sub: 'Peinture · Jantes · Tuning', bg: '#EDE3D1', fg: '#1D1F24' },
  { title: 'FERME DU SUD', sub: 'Œufs frais · Miel · Fromages', bg: '#6BA368', fg: '#ffffff' },
  { title: 'LAC BLEU', sub: 'Pédalos · Baignade', bg: '#3F6E8C', fg: '#ffffff' },
  { title: 'TRIBUNE', sub: 'Défis de drift tous les soirs', bg: '#E9B93A', fg: '#1D1F24' },
];

class SignAtlas {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 2048;
    this.canvas.height = 2048;
    this.ctx = this.canvas.getContext('2d');
    this.rowH = 64;
    this.rows = 0; // rangées de texte (en haut)
    this.cells = 0; // affiches 512 x 256 (en bas)
    this.entries = new Map();
  }

  /** Bandeau de texte (aspect = largeur / hauteur du panneau). */
  text(key, text, aspect, bg, fg) {
    if (this.entries.has(key)) return this.entries.get(key);
    const { ctx, rowH } = this;
    const w = Math.min(2048, Math.round(aspect * rowH));
    const y = this.rows * rowH;
    this.rows++;
    ctx.fillStyle = bg;
    ctx.fillRect(0, y, w, rowH);
    ctx.fillStyle = fg;
    ctx.font = `600 ${Math.round(rowH * 0.66)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, y + rowH / 2 + 2, w - 12);
    const e = { u0: 1 / 2048, u1: (w - 1) / 2048, v0: 1 - (y + rowH - 2) / 2048, v1: 1 - (y + 2) / 2048 };
    this.entries.set(key, e);
    return e;
  }

  /** Affiche publicitaire (2:1). */
  poster(key, ad) {
    if (this.entries.has(key)) return this.entries.get(key);
    const { ctx } = this;
    const i = this.cells++;
    const x = (i % 4) * 512;
    const y = 1024 + Math.floor(i / 4) * 256;
    ctx.fillStyle = ad.bg;
    ctx.fillRect(x, y, 512, 256);
    ctx.fillStyle = ad.fg;
    ctx.globalAlpha = 0.15;
    ctx.beginPath();
    ctx.arc(x + 450, y + 40, 120, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 92px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.fillText(ad.title, x + 32, y + 130, 450);
    ctx.font = '500 40px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.fillText(ad.sub, x + 34, y + 190, 450);
    ctx.fillRect(x + 32, y + 212, 80, 8);
    const e = { u0: (x + 2) / 2048, u1: (x + 510) / 2048, v0: 1 - (y + 254) / 2048, v1: 1 - (y + 2) / 2048 };
    this.entries.set(key, e);
    return e;
  }

  texture() {
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }
}

export class Props {
  /**
   * @param {object} data  données du relief
   * @param {object} quality  préréglage de qualité
   */
  constructor(data, quality) {
    this.data = data;
    this.quality = quality;
    this.group = new THREE.Group();
    this.group.name = 'props';
    this.layout = buildPropLayout(data, quality.propDensity);
    this.vertexMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.5, 1.5, 1.5) });
    this.kit = kitLoaded();
    this._buildVegetation();
    this.breakables = new Breakables(this, this.treeGeos);
    this._buildStructures();
    this._buildSigns();
    this._buildRotors();
    this._buildWires();
    this._buildGaragePad();
    this._buildFieldRows();
    this._buildCones();
    this._lastRefresh = new THREE.Vector3(1e9, 0, 1e9);
    this._refreshTimer = 0;
  }

  // --- Végétation et rochers ---------------------------------------------------------------------

  _vegGeo(name, fallback) {
    if (this.kit) {
      const g = kitGeometry(name);
      if (g?.solid) return g.solid;
    }
    return fallback();
  }

  _buildVegetation() {
    const trunk = '#6b4a35';
    const pineNear = this._vegGeo('pine', () =>
      mergeGeometries([
        paint(placed(new THREE.CylinderGeometry(0.18, 0.26, 1.6, 5), 0, 0.8, 0), trunk),
        paint(placed(new THREE.ConeGeometry(1.7, 2.8, 7), 0, 2.6, 0), '#3f7a4c'),
        paint(placed(new THREE.ConeGeometry(1.35, 2.4, 7), 0, 3.9, 0), '#4b8a55'),
        paint(placed(new THREE.ConeGeometry(0.95, 2.0, 7), 0, 5.1, 0), '#5a9a5e'),
      ]),
    );
    const pineFar = this._vegGeo('pine_far', () => paint(placed(new THREE.ConeGeometry(1.6, 5.6, 5), 0, 3.1, 0), '#4b8a55'));
    const oakNear = this._vegGeo('oak', () =>
      mergeGeometries([
        paint(placed(new THREE.CylinderGeometry(0.2, 0.3, 2.0, 5), 0, 1.0, 0), trunk),
        paint(placed(new THREE.IcosahedronGeometry(1.9, 1), 0, 3.4, 0, 0, 1, 0.9, 1), '#6BA368'),
      ]),
    );
    const oakFar = this._vegGeo('oak_far', () => paint(placed(new THREE.IcosahedronGeometry(2.0, 0), 0, 3.2, 0), '#6BA368'));
    const birch = this._vegGeo('birch', () => oakNear);
    const poplar = this._vegGeo('poplar', () => pineNear);
    const rockGeos = ['rock_a', 'rock_b', 'rock_c'].map((n) => this._vegGeo(n, () => paint(new THREE.DodecahedronGeometry(1, 0), '#8a8a90')));
    const rockFar = paint(new THREE.OctahedronGeometry(1, 0), '#86868c');
    const bush = this._vegGeo('bush', () => paint(placed(new THREE.IcosahedronGeometry(0.9, 0), 0, 0.45, 0, 0, 1, 0.7, 1), '#5e9a5b'));

    this.treeGeos = { pine: pineNear, oak: oakNear, birch, poplar };
    const { trees, rocks, bushes } = this.layout;
    const treeCompose = (t, m) => m.compose(new THREE.Vector3(t.x, t.y - 0.2, t.z), quatY(t.rot), new THREE.Vector3(t.s, t.s * (0.9 + t.tint * 0.3), t.s));
    const rockCompose = (r, m) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.tilt * 0.5, r.rot, r.tilt * 0.25));
      return m.compose(new THREE.Vector3(r.x, r.y + r.s * 0.12, r.z), q, new THREE.Vector3(r.s, r.s * (0.75 + r.tilt * 0.4), r.s * 0.9));
    };
    this.sets = [];
    this.sets.push(this._instancedSet(trees.filter((t) => t.type === 'pine'), pineNear, pineFar, treeCompose, tintFor(0.12)));
    this.sets.push(this._instancedSet(trees.filter((t) => t.type === 'oak'), oakNear, oakFar, treeCompose, tintFor(0.14)));
    this.sets.push(this._instancedSet(trees.filter((t) => t.type === 'birch'), birch, oakFar, treeCompose, tintFor(0.1)));
    this.sets.push(this._instancedSet(trees.filter((t) => t.type === 'poplar'), poplar, pineFar, treeCompose, tintFor(0.1)));
    rockGeos.forEach((geo, k) => {
      this.sets.push(this._instancedSet(rocks.filter((r) => (r.type ?? 0) === k), geo, rockFar, rockCompose, tintFor(0.1)));
    });
    this.sets.push(this._instancedSet(bushes, bush, null, (b, m) => m.compose(new THREE.Vector3(b.x, b.y - 0.1, b.z), quatY(b.rot), new THREE.Vector3(b.s, b.s, b.s)), tintFor(0.15), 0.5));
  }

  /**
   * Prépare deux InstancedMesh (proche / lointain) pour une liste d'objets.
   * `nearShare` : part de la distance « proche » (les buissons disparaissent plus tôt).
   */
  _instancedSet(items, nearGeo, farGeo, compose, tint, nearShare = 1) {
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    items.forEach((it, i) => {
      compose(it, m);
      m.toArray(matrices, i * 16);
      tint(it, c);
      c.toArray(colors, i * 3);
    });
    const make = (geo, shadows) => {
      const mesh = new THREE.InstancedMesh(geo, this.vertexMat, Math.max(1, items.length));
      mesh.count = 0;
      mesh.castShadow = shadows;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false; // les instances couvrent toute la map
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, items.length) * 3), 3);
      this.group.add(mesh);
      return mesh;
    };
    return { items, matrices, colors, near: make(nearGeo, true), far: farGeo ? make(farGeo, false) : null, nearShare };
  }

  // --- Bâtiments et mobilier (blocs fusionnés) ---------------------------------------------------

  _buildStructures() {
    const buckets = new Map();
    const m = new THREE.Matrix4();
    for (const s of this.layout.structures) {
      if (s.asset === 'rotor' || BREAKABLE[s.asset]) continue; // cassables : voir Breakables.js
      const spec = KIT_SPECS[s.asset];
      const layer = spec.small ? 'small' : 'big';
      const key = `${layer}:${Math.floor(s.x / CHUNK)}:${Math.floor(s.z / CHUNK)}`;
      if (!buckets.has(key)) buckets.set(key, { layer, solid: [], glow: [], x: 0, z: 0, n: 0 });
      const b = buckets.get(key);
      b.x += s.x;
      b.z += s.z;
      b.n++;
      placementMatrix(s.x, s.y, s.z, s.rot, 1, m);
      const geo = this.kit ? kitGeometry(s.asset, { colors: s.colors, lit: s.lit }) : null;
      if (geo) {
        if (geo.solid) b.solid.push(geo.solid.clone().applyMatrix4(m));
        if (geo.glow) b.glow.push(geo.glow.clone().applyMatrix4(m));
      } else {
        // décor simplifié (kit indisponible) : un bloc à l'emprise du modèle
        const [x0, x1, z0, z1] = spec.fp;
        const h = Math.max(0.6, ...spec.col.map((c) => (c[0] === 'box' ? c[2] + c[5] : c[2] + c[5])));
        const box = paint(new THREE.BoxGeometry(x1 - x0, h, z1 - z0), s.colors?.wall || '#d8d0c2');
        box.translate((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
        b.solid.push(box.applyMatrix4(m));
      }
    }
    this.chunks = [];
    for (const b of buckets.values()) {
      const chunk = { layer: b.layer, x: b.x / b.n, z: b.z / b.n, meshes: [], radius: 0 };
      if (b.solid.length) {
        const mesh = new THREE.Mesh(mergeGeometries(b.solid), this.vertexMat);
        mesh.castShadow = true;
        mesh.receiveShadow = b.layer === 'big';
        mesh.matrixAutoUpdate = false;
        mesh.geometry.computeBoundingSphere();
        chunk.radius = mesh.geometry.boundingSphere.radius;
        chunk.meshes.push(mesh);
      }
      if (b.glow.length) {
        const mesh = new THREE.Mesh(mergeGeometries(b.glow), this.glowMat);
        mesh.matrixAutoUpdate = false;
        chunk.meshes.push(mesh);
      }
      for (const mesh of chunk.meshes) {
        mesh.name = `decor-${b.layer}`;
        this.group.add(mesh);
      }
      this.chunks.push(chunk);
    }
  }

  // --- Enseignes, publicités ---------------------------------------------------------------------

  _buildSigns() {
    const atlas = new SignAtlas();
    const positions = [];
    const uvs = [];
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const quad = (s, e, lx, ly, lz, w, h, back = false) => {
      placementMatrix(s.x, s.y, s.z, s.rot + (back ? Math.PI : 0), 1, m);
      // panneau arrière : repère tourné d'un demi-tour, donc x inversé et même z
      const sx = back ? -lx : lx;
      const sz = lz;
      const corners = [
        [-w / 2, -h / 2, e.u0, e.v0],
        [w / 2, -h / 2, e.u1, e.v0],
        [w / 2, h / 2, e.u1, e.v1],
        [-w / 2, h / 2, e.u0, e.v1],
      ];
      for (const idx of [0, 1, 2, 0, 2, 3]) {
        const [cx, cy, u, vv] = corners[idx];
        v.set(sx + cx, ly + cy, sz).applyMatrix4(m);
        positions.push(v.x, v.y, v.z);
        uvs.push(u, vv);
      }
    };
    const signColors = ['#1D1F24', '#F1ECE2', '#2F5D4A', '#6B2E2A', '#1F3A5A'];
    for (const s of this.layout.structures) {
      switch (s.asset) {
        case 'shop_a':
        case 'shop_b': {
          const names = s.asset === 'shop_b' ? CAFE_NAMES : SHOP_NAMES;
          const name = names[(s.sign ?? 0) % names.length];
          const bg = signColors[(s.sign ?? 0) % signColors.length];
          const fg = bg === '#F1ECE2' ? '#1D1F24' : '#F5EBDD';
          quad(s, atlas.text(`${name}|${bg}`, name, 11.2 / 0.62, bg, fg), 0, 3.45, 5.225, 11.2, 0.62);
          break;
        }
        case 'townhall':
          quad(s, atlas.text('mairie', 'MAIRIE', 3.4 / 0.55, '#EFE6D6', '#2A2C33'), 0, 4.75, 7.22, 3.4, 0.55);
          break;
        case 'garage':
          quad(s, atlas.text('garage', 'GARAGE', 14 / 2.2, '#111111', '#F26B3A'), 0, 7.1, 9.13, 14, 2.2);
          break;
        case 'station_canopy':
          for (const back of [false, true]) quad(s, atlas.text('station', 'STATION NEO', 17.6 / 0.62, '#F26B3A', '#ffffff'), 0, 5.3, 5.52, 17.6, 0.62, back);
          break;
        case 'totem':
          for (const back of [false, true]) quad(s, atlas.text('neo', 'NEO', 1.7 / 0.75, '#F26B3A', '#ffffff'), 0, 6.3, 0.27, 1.7, 0.75, back);
          break;
        case 'warehouse':
          quad(s, atlas.text(`wh${s.x}`, ['LOGISTIQUE NEO', 'TRANSPORTS DU COL', 'ENTREPÔT 3', 'PIÈCES AUTO'][Math.abs(Math.round(s.x)) % 4], 10 / 1.0, '#1D1F24', '#F5EBDD'), -3, 6.6, 10.13, 10, 1.0);
          break;
        case 'billboard':
          quad(s, atlas.poster(`ad${(s.ad ?? 0) % ADS.length}`, ADS[(s.ad ?? 0) % ADS.length]), 0, 5.5, 0.16, 8.0, 4.0);
          break;
        default:
      }
    }
    if (!positions.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: atlas.texture(), polygonOffset: true, polygonOffsetFactor: -2 }));
    mesh.name = 'signs';
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.signs = mesh;
  }

  // --- Éoliennes ----------------------------------------------------------------------------------

  _buildRotors() {
    this.turbines = this.layout.turbines;
    const geo = this.kit ? kitGeometry('rotor')?.solid : null;
    if (!geo || !this.turbines.length) return;
    this.rotorMesh = new THREE.InstancedMesh(geo, this.vertexMat, this.turbines.length);
    this.rotorMesh.castShadow = true;
    this.rotorMesh.frustumCulled = false;
    this.group.add(this.rotorMesh);
    this._updateRotors(0);
  }

  _updateRotors(dt) {
    if (!this.rotorMesh) return;
    const base = new THREE.Matrix4();
    const hub = new THREE.Matrix4().makeTranslation(0, 42.8, 3.6);
    const spin = new THREE.Matrix4();
    const m = new THREE.Matrix4();
    this.turbines.forEach((t, i) => {
      t.spin = (t.spin + dt * t.speed) % (Math.PI * 2);
      placementMatrix(t.x, t.y, t.z, t.rot, 1, base);
      spin.makeRotationZ(t.spin);
      m.multiplyMatrices(base, hub).multiply(spin);
      this.rotorMesh.setMatrixAt(i, m);
    });
    this.rotorMesh.instanceMatrix.needsUpdate = true;
  }

  // --- Fils électriques -------------------------------------------------------------------------

  _buildWires() {
    const pts = [];
    const m = new THREE.Matrix4();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const ATTACH = {
      power_pole: [[-1.1, 8.7], [0, 8.7], [1.1, 8.7]],
      pylon: [[-5.8, 16.6], [5.8, 16.6], [-4.8, 20.6], [4.8, 20.6], [-3.3, 24.6], [3.3, 24.6]],
    };
    for (const line of this.layout.powerLines) {
      for (let i = 0; i + 1 < line.items.length; i++) {
        const p = line.items[i];
        const q = line.items[i + 1];
        const span = Math.hypot(q.x - p.x, q.z - p.z);
        if (span > (line.kind === 'pylon' ? 160 : 90)) continue;
        const sag = span * (line.kind === 'pylon' ? 0.035 : 0.025);
        for (const [lx, ly] of ATTACH[p.asset]) {
          placementMatrix(p.x, p.y, p.z, p.rot, 1, m);
          a.set(lx, ly, 0).applyMatrix4(m);
          placementMatrix(q.x, q.y, q.z, q.rot, 1, m);
          b.set(lx, ly, 0).applyMatrix4(m);
          const seg = 8;
          for (let k = 0; k < seg; k++) {
            for (const t of [k / seg, (k + 1) / seg]) {
              pts.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
            }
          }
        }
      }
    }
    if (!pts.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.computeBoundingSphere();
    const wires = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#2b2b30' }));
    wires.name = 'wires';
    wires.matrixAutoUpdate = false;
    this.group.add(wires);
  }

  /** Rangs de cultures : bandes plus sombres posées sur le relief, dans le sens du champ. */
  _buildFieldRows() {
    const pos = [];
    const col = [];
    const h = (x, z) => this.data.heightAt(x, z) + 0.06;
    for (const f of FIELDS) {
      const c = FIELD_COLORS[f.kind][1];
      const alongX = f.dir === 'x'; // rangs parallèles à l'axe x
      const [a0, a1] = alongX ? [f.z0, f.z1] : [f.x0, f.x1]; // travers
      const [b0, b1] = alongX ? [f.x0, f.x1] : [f.z0, f.z1]; // longueur
      const pitch = f.kind === 'plow' ? 2.2 : 3.2;
      const w = pitch * 0.45;
      for (let a = a0 + pitch / 2; a + w < a1; a += pitch) {
        for (let b = b0; b < b1 - 0.1; b += 5) {
          const bn = Math.min(b1, b + 5);
          const P = (aa, bb) => (alongX ? [bb, h(bb, aa), aa] : [aa, h(aa, bb), bb]);
          const q = [P(a, b), P(a + w, b), P(a + w, bn), P(a, bn)];
          for (const k of [0, 2, 1, 0, 3, 2]) {
            pos.push(...q[k]);
            col.push(c.r, c.g, c.b);
          }
        }
      }
    }
    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    mesh.receiveShadow = true;
    mesh.name = 'fieldRows';
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
  }

  _buildGaragePad() {
    // Marquage au sol de l'entrée du garage
    const pad = LANDMARKS.garagePad;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(pad.r - 0.5, pad.r, 40),
      new THREE.MeshBasicMaterial({ color: '#F26B3A', transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -3 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pad.x, this.data.heightAt(pad.x, pad.z) + 0.08, pad.z);
    ring.name = 'garagePad';
    this.group.add(ring);
    this.garagePadMesh = ring;
  }

  /** Met à jour les instances et les blocs visibles autour de la caméra (appelé régulièrement). */
  refresh(cameraPos, force = false) {
    const moved = Math.hypot(cameraPos.x - this._lastRefresh.x, cameraPos.z - this._lastRefresh.z);
    if (!force && moved < 18) return;
    this._lastRefresh.copy(cameraPos);
    this.breakables.refresh(cameraPos);
    const nearD = this.quality.propNearDistance;
    const farD = this.quality.propFarDistance;
    for (const set of this.sets) {
      const nd2 = (nearD * set.nearShare) ** 2;
      const fd2 = set.far ? farD * farD : nd2;
      let n = 0;
      let f = 0;
      const nm = set.near.instanceMatrix.array;
      const nc = set.near.instanceColor.array;
      const fm = set.far ? set.far.instanceMatrix.array : null;
      const fc = set.far ? set.far.instanceColor.array : null;
      for (let i = 0; i < set.items.length; i++) {
        const it = set.items[i];
        if (it.broken) continue; // arbre arraché : dessiné par Breakables
        const d2 = (it.x - cameraPos.x) ** 2 + (it.z - cameraPos.z) ** 2;
        if (d2 < nd2) {
          nm.set(set.matrices.subarray(i * 16, i * 16 + 16), n * 16);
          nc.set(set.colors.subarray(i * 3, i * 3 + 3), n * 3);
          n++;
        } else if (set.far && d2 < fd2) {
          fm.set(set.matrices.subarray(i * 16, i * 16 + 16), f * 16);
          fc.set(set.colors.subarray(i * 3, i * 3 + 3), f * 3);
          f++;
        }
      }
      set.near.count = n;
      set.near.instanceMatrix.needsUpdate = true;
      set.near.instanceColor.needsUpdate = true;
      if (set.far) {
        set.far.count = f;
        set.far.instanceMatrix.needsUpdate = true;
        set.far.instanceColor.needsUpdate = true;
      }
    }
    // blocs de décor : les grands bâtiments jusqu'à la distance de vue, le mobilier de près
    const bigD = this.quality.viewDistance;
    const smallD = nearD * 1.15;
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - cameraPos.x, c.z - cameraPos.z) - c.radius;
      const visible = d < (c.layer === 'big' ? bigD : smallD);
      for (const mesh of c.meshes) mesh.visible = visible;
    }
  }

  // --- Cônes renversables -----------------------------------------------------------------------

  _buildCones() {
    const cone = mergeGeometries([
      paint(placed(new THREE.BoxGeometry(0.55, 0.06, 0.55), 0, 0.03, 0), '#2a2a2e'),
      paint(placed(new THREE.ConeGeometry(0.24, 0.7, 8), 0, 0.38, 0), '#F26B3A'),
      paint(placed(new THREE.CylinderGeometry(0.135, 0.165, 0.12, 8), 0, 0.42, 0), '#f1ece2'),
    ]);
    cone.translate(0, -0.35, 0); // origine au centre du corps physique
    this.coneMesh = new THREE.InstancedMesh(cone, this.vertexMat, this.layout.cones.length);
    this.coneMesh.castShadow = true;
    this.coneMesh.frustumCulled = false;
    this.group.add(this.coneMesh);
    this.coneBodies = [];
  }

  /** Crée les obstacles physiques (fixes) et les cônes (dynamiques). */
  createColliders(RAPIER, world) {
    const fixed = groups(GROUPS.OBSTACLE, 0xffff);
    const add = (desc) => world.createCollider(desc.setCollisionGroups(fixed).setFriction(0.3).setRestitution(0.15));
    for (const t of this.layout.trees) {
      if (t.breakable) continue;
      add(RAPIER.ColliderDesc.cylinder(2.5, (t.type === 'poplar' ? 0.32 : 0.42) * t.s).setTranslation(t.x, t.y + 2.2, t.z));
    }
    for (const r of this.layout.rocks) {
      add(RAPIER.ColliderDesc.ball(0.78 * r.s).setTranslation(r.x, r.y + r.s * 0.05, r.z));
    }
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    for (const s of this.layout.structures) {
      const spec = KIT_SPECS[s.asset];
      if (BREAKABLE[s.asset]) continue;
      placementMatrix(s.x, s.y, s.z, s.rot, 1, m);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot);
      for (const c of spec.col) {
        p.set(c[1], c[2], c[3]).applyMatrix4(m);
        const desc = c[0] === 'box' ? RAPIER.ColliderDesc.cuboid(c[4], c[5], c[6]) : RAPIER.ColliderDesc.cylinder(c[5], c[4]);
        add(desc.setTranslation(p.x, p.y, p.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
      }
    }
    this.breakables.createColliders(RAPIER, world);
    // Cônes
    const coneGroups = groups(GROUPS.CONE, GROUPS.TERRAIN | GROUPS.ROAD | GROUPS.CAR | GROUPS.CONE | GROUPS.OBSTACLE);
    this.coneSpawns = this.layout.cones.map((c) => ({ x: c.x, y: c.y + 0.37, z: c.z }));
    for (const c of this.coneSpawns) {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x, c.y, c.z).setLinearDamping(0.4).setAngularDamping(0.6).setCanSleep(true));
      body.sleep();
      world.createCollider(RAPIER.ColliderDesc.cone(0.35, 0.25).setMass(4).setFriction(0.7).setRestitution(0.2).setCollisionGroups(coneGroups), body);
      this.coneBodies.push(body);
    }
    this.updateCones(true);
  }

  /** Remet les cônes à leur place (nouvelle course, réinitialisation). */
  resetCones() {
    this.breakables.reset(this._lastRefresh);
    this.coneBodies.forEach((b, i) => {
      const c = this.coneSpawns[i];
      b.setTranslation(c, true);
      b.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      b.sleep();
    });
    this.updateCones(true);
  }

  updateCones(force = false) {
    if (!this.coneBodies.length) return;
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    let dirty = force;
    this.coneBodies.forEach((b, i) => {
      if (!force && b.isSleeping()) return;
      const t = b.translation();
      const r = b.rotation();
      m.compose(p.set(t.x, t.y, t.z), q.set(r.x, r.y, r.z, r.w), one);
      this.coneMesh.setMatrixAt(i, m);
      dirty = true;
    });
    if (dirty) this.coneMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, cameraPos) {
    this._refreshTimer -= dt;
    if (this._refreshTimer <= 0) {
      this._refreshTimer = 0.25;
      this.refresh(cameraPos);
    }
    this.updateCones();
    this._updateRotors(dt);
    this.breakables.update(dt, cameraPos);
  }

  /** Change le préréglage de qualité (distances d'affichage). */
  setQuality(quality, cameraPos) {
    this.quality = quality;
    this.refresh(cameraPos, true);
  }
}
