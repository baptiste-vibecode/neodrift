// Habillage des routes : vibreurs rouge/blanc dans les virages serrés, panneaux à chevrons à
// l'extérieur des épingles, balises de bord de route et touffes d'herbe/fleurs qui ondulent.
// Tout est purement visuel (pas de collider) et regroupé en quelques appels de dessin :
// un maillage fusionné pour les vibreurs, des InstancedMesh pour le reste.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_DRESSING as CFG } from '../config/settings.js';
import { createRng } from '../utils/math.js';
import { LIFT } from './Roads.js';

// Uniforme partagé par les matériaux qui bougent au vent (mis à jour par World.update)
export const windUniform = { value: 0 };

const RED = new THREE.Color('#d8322e');
const WHITE = new THREE.Color('#f3efe6');

export class RoadDressing {
  /**
   * @param {import('./Roads.js').Roads} roads
   * @param {object} data  données du relief
   * @param {object} quality  préréglage de qualité
   */
  constructor(roads, data, quality) {
    this.roads = roads;
    this.data = data;
    this.group = new THREE.Group();
    this.group.name = 'roadDressing';
    this.rng = createRng(CFG.seed);
    const curbGeos = [];
    const chevrons = [];
    const posts = [];
    const tufts = [];
    for (const road of data.roads) {
      const kind = road.def.kind;
      if (kind === 'street') continue;
      const curv = this._curvature(road);
      this._curbs(road, curv, curbGeos, chevrons);
      this._posts(road, posts);
      this._tufts(road, tufts, quality.tuftDensity ?? 1);
    }
    if (curbGeos.length) {
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      const mesh = new THREE.Mesh(mergeGeometries(curbGeos), mat);
      mesh.name = 'curbs';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this._buildChevrons(chevrons);
    this._buildPosts(posts);
    this._buildTufts(tufts);
    this.counts = { curbs: curbGeos.length, chevrons: chevrons.length, posts: posts.length, tufts: tufts.length };
  }

  /** Courbure signée par échantillon (rad/m) : > 0 la route tourne vers la droite du repère. */
  _curvature(road) {
    const n = road.xs.length;
    const out = new Float32Array(n);
    const R = this.roads;
    for (let i = 0; i < n; i++) {
      const a = road.closed ? (i - 3 + n) % n : Math.max(0, i - 3);
      const b = road.closed ? (i + 3) % n : Math.min(n - 1, i + 3);
      const fa = R._frame(road, a);
      const fb = R._frame(road, b);
      const cross = fa.dx * fb.dz - fa.dz * fb.dx;
      const dot = fa.dx * fb.dx + fa.dz * fb.dz;
      const ang = Math.atan2(cross, dot);
      const dist = Math.max(1, (road.closed ? 6 : b - a) * 2);
      out[i] = ang / dist;
    }
    return out;
  }

  /** Vibreurs sur l'intérieur des virages serrés (rayon < CFG.curbRadius) + chevrons à l'extérieur. */
  _curbs(road, curv, out, chevrons) {
    const n = road.xs.length;
    const total = road.closed ? n : n - 1;
    const tight = 1 / CFG.curbRadius;
    let k = 0;
    while (k < total) {
      if (Math.abs(curv[k]) < tight || road.bridge[k]) {
        k++;
        continue;
      }
      const sign = Math.sign(curv[k]);
      let j = k;
      while (j < total && Math.abs(curv[j]) >= tight * 0.8 && Math.sign(curv[j]) === sign && !road.bridge[j]) j++;
      const a = Math.max(0, k - 2);
      const b = Math.min(total, j + 2);
      if (b - a >= 4) {
        // en repère de la route, droite = +1 ; la route tourne du côté où pointe la courbure
        const inside = sign > 0 ? 1 : -1;
        out.push(this._curbStrip(road, a, b, inside));
        out.push(this._curbStrip(road, a, b, -inside, 0.55));
        // chevrons : un panneau tous les ~16 m à l'extérieur, au moins un par virage
        const mid = Math.floor((a + b) / 2);
        for (let s = a + 2; s <= b - 2; s += 8) chevrons.push({ road, i: s, inside });
        if (b - a < 12) chevrons.push({ road, i: mid, inside });
      }
      k = j + 1;
    }
  }

  /** Bande de vibreur en dents de scie rouge/blanc, légèrement en relief, au bord de la chaussée. */
  _curbStrip(road, a, b, side, widthScale = 1) {
    const n = road.xs.length;
    const hw = road.width / 2;
    const lift = (LIFT[road.def.kind] ?? 0.03) + 0.02;
    const w = CFG.curbWidth * widthScale;
    const verts = [];
    const cols = [];
    const index = [];
    let v = 0;
    for (let k = a; k < b; k++) {
      const i0 = road.closed ? k % n : k;
      const i1 = road.closed ? (k + 1) % n : Math.min(n - 1, k + 1);
      const c = (k & 1) === 0 ? RED : WHITE;
      const f0 = this.roads._frame(road, i0);
      const f1 = this.roads._frame(road, i1);
      // bord intérieur (sur la chaussée) et extérieur (sur l'accotement), relief en biseau
      const pts = [
        [i0, f0, hw - w * 0.6, 0.0],
        [i0, f0, hw - w * 0.15, CFG.curbHeight],
        [i0, f0, hw + w * 0.4, 0.0],
        [i1, f1, hw - w * 0.6, 0.0],
        [i1, f1, hw - w * 0.15, CFG.curbHeight],
        [i1, f1, hw + w * 0.4, 0.0],
      ];
      for (const [i, f, o, h] of pts) {
        const off = side * o;
        verts.push(road.xs[i] + f.rx * off, road.ys[i] + lift + h, road.zs[i] + f.rz * off);
        cols.push(c.r, c.g, c.b);
      }
      index.push(v, v + 3, v + 1, v + 1, v + 3, v + 4, v + 1, v + 4, v + 2, v + 2, v + 4, v + 5);
      v += 6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(index);
    this.roads._fixWinding(geo);
    const flat = geo.toNonIndexed();
    flat.computeVertexNormals();
    return flat;
  }

  /** Balises blanches à bande réfléchissante, de chaque côté, tous les CFG.postSpacing m. */
  _posts(road, out) {
    const n = road.xs.length;
    const hw = road.width / 2 + 1.6;
    const step = Math.max(2, Math.round(CFG.postSpacing / 2));
    for (let i = 4; i < n - 4; i += step) {
      if (road.bridge[i]) continue;
      const f = this.roads._frame(road, i);
      for (const side of [-1, 1]) {
        const x = road.xs[i] + f.rx * side * hw;
        const z = road.zs[i] + f.rz * side * hw;
        // pas de balise où une glissière est déjà posée (bord de ravin)
        if (this.data.heightAt(road.xs[i] + f.rx * side * (hw + 5.4), road.zs[i] + f.rz * side * (hw + 5.4)) < road.ys[i] - 2.6) continue;
        out.push({ x, y: this.data.heightAt(x, z), z, yaw: Math.atan2(f.dx, f.dz) });
      }
    }
  }

  /** Touffes d'herbe et de fleurs le long des accotements, uniquement sur l'herbe. */
  _tufts(road, out, density) {
    const n = road.xs.length;
    const hw = road.width / 2 + 1.5;
    const rng = this.rng;
    for (let t = 0; t < n * 2; t++) {
      const i = t >> 1; // deux tirages par échantillon
      if (road.bridge[i]) continue;
      if (rng() > CFG.tuftChance * density) continue;
      const f = this.roads._frame(road, i);
      const side = rng() < 0.5 ? -1 : 1;
      const o = hw + 0.4 + rng() * CFG.tuftBand;
      const along = (rng() - 0.5) * 2;
      const x = road.xs[i] + f.rx * side * o + f.dx * along;
      const z = road.zs[i] + f.rz * side * o + f.dz * along;
      if (this.data.surfaceAt(x, z) !== 'grass') continue;
      // pas sur une autre chaussée ni un trottoir (croisements, rues de village)
      const near = this.data.nearestRoad(x, z, 12);
      if (near && near.d < near.road.width / 2 + (near.road.def.kind === 'street' ? 3.4 : 1.7)) continue;
      const y = this.data.heightAt(x, z);
      if (y < road.ys[i] - 4) continue; // pas au fond d'un ravin
      out.push({ x, y, z, s: 0.8 + rng() * 0.6, r: rng() * Math.PI * 2, flower: rng() < CFG.flowerShare ? Math.floor(rng() * 3) : -1 });
    }
  }

  _buildChevrons(list) {
    if (!list.length) return;
    // panneau : plaque rouge à chevrons blancs (texture dessinée une fois), poteau gris
    const tex = chevronTexture();
    const plate = new THREE.PlaneGeometry(1.1, 0.7);
    plate.translate(0, 1.25, 0);
    const plateMat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.25 });
    const pole = new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6);
    pole.translate(0, 0.65, 0);
    const poleMat = new THREE.MeshLambertMaterial({ color: '#6f7178' });
    const count = list.length * 2;
    const plates = new THREE.InstancedMesh(plate, plateMat, count);
    const poles = new THREE.InstancedMesh(pole, poleMat, list.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    let pi = 0;
    list.forEach(({ road, i, inside }, li) => {
      const f = this.roads._frame(road, i);
      const off = -inside * (road.width / 2 + 2.2);
      const x = road.xs[i] + f.rx * off;
      const z = road.zs[i] + f.rz * off;
      const y = this.data.heightAt(x, z);
      p.set(x, y, z);
      m4.makeTranslation(x, y, z);
      poles.setMatrixAt(li, m4);
      // deux faces : une pour chaque sens de circulation ; la flèche pointe vers l'intérieur du virage
      for (const d of [1, -1]) {
        const yaw = Math.atan2(-d * f.dx, -d * f.dz);
        q.setFromAxisAngle(up, yaw);
        const right = inside * d > 0;
        s.set(right ? 1 : -1, 1, 1);
        const shift = 0.03 * d;
        m4.compose(new THREE.Vector3(x + f.dx * shift, y, z + f.dz * shift), q, s);
        plates.setMatrixAt(pi++, m4);
      }
    });
    plates.computeBoundingSphere();
    poles.computeBoundingSphere();
    plates.castShadow = true;
    poles.castShadow = true;
    this.group.add(plates, poles);
  }

  _buildPosts(list) {
    if (!list.length) return;
    // poteau blanc à section triangulaire + bande orange réfléchissante en haut
    const body = new THREE.CylinderGeometry(0.07, 0.09, 1.0, 3);
    body.translate(0, 0.5, 0);
    paintGeo(body, '#efece4');
    const band = new THREE.CylinderGeometry(0.075, 0.075, 0.16, 3);
    band.translate(0, 0.82, 0);
    paintGeo(band, '#ff7a1a');
    const geo = mergeGeometries([body.toNonIndexed(), band.toNonIndexed()]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.yaw);
      m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, m4);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.name = 'delineators';
    this.group.add(mesh);
  }

  _buildTufts(list) {
    if (!list.length) return;
    // touffe : 5 brins en lame (triangles fins) ; la couleur des brins vient de l'instance
    const blades = [];
    for (let b = 0; b < 8; b++) {
      const ang = (b / 8) * Math.PI * 2 + 0.3;
      const h = 0.26 + (b % 3) * 0.07;
      const lean = 0.13;
      const g = new THREE.BufferGeometry();
      const cx = Math.cos(ang) * 0.08;
      const cz = Math.sin(ang) * 0.08;
      const tx = Math.cos(ang) * lean;
      const tz = Math.sin(ang) * lean;
      const px = -Math.sin(ang) * 0.075;
      const pz = Math.cos(ang) * 0.075;
      g.setAttribute('position', new THREE.Float32BufferAttribute([cx - px, 0, cz - pz, cx + px, 0, cz + pz, cx + tx, h, cz + tz], 3));
      g.setAttribute('aTip', new THREE.Float32BufferAttribute([0, 0, 1], 1));
      g.computeVertexNormals();
      blades.push(g);
    }
    const geo = mergeGeometries(blades);
    // normales vers le haut : éclairage doux comme le terrain
    const nrm = geo.attributes.normal;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = windUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTip;\nuniform float uWind;\nvarying float vTip;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          // ondulation : phase selon la position de l'instance, seule la pointe bouge
          vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          float ph = uWind * 1.7 + ip.x * 0.13 + ip.z * 0.11;
          transformed.x += (sin(ph) * 0.09 + sin(ph * 2.3) * 0.03) * aTip;
          transformed.z += cos(ph * 0.8) * 0.06 * aTip;
          vTip = aTip;`,
        );
      // pied vert sombre, la couleur de l'instance (herbe claire ou fleur) seulement vers la pointe
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTip;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(vec3(0.17, 0.30, 0.13), diffuseColor.rgb, smoothstep(0.25, 0.9, vTip));');
    };
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const flowerColors = [new THREE.Color('#ffd84a'), new THREE.Color('#f7a1c4'), new THREE.Color('#fbf7ef')];
    const grassA = new THREE.Color('#79b25e');
    const grassB = new THREE.Color('#a7b85a');
    const c = new THREE.Color();
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach((t, i) => {
      q.setFromAxisAngle(up, t.r);
      const s = t.s;
      m4.compose(new THREE.Vector3(t.x, t.y - 0.03, t.z), q, new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(i, m4);
      if (t.flower >= 0) c.copy(flowerColors[t.flower]);
      else c.copy(grassA).lerp(grassB, (i * 0.618) % 1);
      mesh.setColorAt(i, c);
    });
    mesh.computeBoundingSphere();
    mesh.name = 'tufts';
    this.group.add(mesh);
  }

  update(elapsed) {
    windUniform.value = elapsed;
  }
}

function paintGeo(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

/** Texture de panneau : fond rouge, trois chevrons blancs pointant vers la droite, liseré blanc. */
function chevronTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 80;
  const g = cv.getContext('2d');
  g.fillStyle = '#c92a2a';
  g.fillRect(0, 0, 128, 80);
  g.strokeStyle = '#f6f1e7';
  g.lineWidth = 5;
  g.strokeRect(3, 3, 122, 74);
  g.fillStyle = '#f6f1e7';
  for (let k = 0; k < 3; k++) {
    const x = 22 + k * 32;
    g.beginPath();
    g.moveTo(x, 14);
    g.lineTo(x + 20, 40);
    g.lineTo(x, 66);
    g.lineTo(x + 11, 66);
    g.lineTo(x + 31, 40);
    g.lineTo(x + 11, 14);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
