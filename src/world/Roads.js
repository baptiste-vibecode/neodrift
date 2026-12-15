// Routes : chaussée, accotements, marquage, ponts, piliers et glissières.
// La chaussée est un ruban suivant le tracé échantillonné tous les 2 m (altitudes calculées
// dans heightmap.js). Elle a son propre collider « trimesh » (groupe ROAD) : les roues savent
// ainsi qu'elles roulent sur l'asphalte (adhérence maximale, pas de poussière).
// Les glissières (ponts, bords de ravin) sont de vrais obstacles.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from '../config/settings.js';
import { GROUPS, groups } from '../vehicle/CarPhysics.js';

const SHOULDER = 1.3; // largeur de l'accotement (m)
const SHOULDER_DROP = 0.3; // l'accotement descend jusqu'au terrain
// Petit décalage vertical par type de route pour éviter le scintillement aux croisements
export const LIFT = { highway: 0.05, col: 0.035, road: 0.025, street: 0.012, snow: 0.035, dream: 0.04 };
const ASPHALT = { highway: '#3b3a40', col: '#45434a', road: '#424048', street: '#4c4950', snow: '#4f5059', dream: '#3b3452' };
// accotements : terre, neige tassée (monde de neige), poudre lilas (monde du rêve)
const SHOULDER_COLORS = { snow: '#e3e9f1', dream: '#b6a3dc' };
const SHOULDER_COLOR = '#8f8574';
const SIDEWALK = { width: 3.0, curb: 0.28, color: new THREE.Color('#B7B0A3'), curbColor: new THREE.Color('#DCD6CB') };
const MARK_WHITE = new THREE.Color('#f1ece2');
const MARK_YELLOW = new THREE.Color('#F5D94A');
const MARK_CYAN = new THREE.Color('#7CF3FF');
const MARK_PINK = new THREE.Color('#FF8AD8');

/**
 * Grain d'asphalte calculé dans le shader (sans texture) : gravillons fins, plaques de
 * réparation, traces de pneus sombres sur les deux voies et bords plus clairs.
 */
function asphaltShader(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aLat;\nvarying float vLat;\nvarying vec2 vWorldXZ;')
    .replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvLat = aLat;\nvWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying float vLat;
      varying vec2 vWorldXZ;
      float hashA(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noiseA(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hashA(i), hashA(i + vec2(1, 0)), f.x), mix(hashA(i + vec2(0, 1)), hashA(i + vec2(1, 1)), f.x), f.y);
      }`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if (abs(vLat) < 1.0) {
        // gravillons (s'estompent au loin pour ne pas scintiller)
        float dist = length(vViewPosition);
        float fine = hashA(floor(vWorldXZ * 9.0));
        float grain = mix(fine - 0.5, 0.0, smoothstep(12.0, 45.0, dist));
        // plaques et rapiéçages
        float patchN = noiseA(vWorldXZ * 0.08) * 0.6 + noiseA(vWorldXZ * 0.31) * 0.4;
        // traces de pneus : deux bandes par voie
        float a = abs(vLat);
        float tyre = exp(-pow((a - 0.33) / 0.09, 2.0)) + exp(-pow((a - 0.70) / 0.08, 2.0));
        float edge = smoothstep(0.86, 1.0, a);
        diffuseColor.rgb *= 1.0 + grain * 0.16 + (patchN - 0.5) * 0.24 - tyre * 0.16 + edge * 0.12;
      }`,
    );
}

export class Roads {
  /**
   * @param {object} data  données du relief
   */
  constructor(data) {
    this.data = data;
    this.group = new THREE.Group();
    this.group.name = 'roads';
    this.railRuns = [];
    this.colliderHandles = new Set();
    this._build();
  }

  /** Côtés gauche/droite de la route à l'échantillon i (normale horizontale). */
  _frame(road, i) {
    const n = road.xs.length;
    const a = road.closed ? (i - 1 + n) % n : Math.max(0, i - 1);
    const b = road.closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    let dx = road.xs[b] - road.xs[a];
    let dz = road.zs[b] - road.zs[a];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    // droite = (-dz, dx) en repère x est / z sud
    return { dx, dz, rx: -dz, rz: dx };
  }

  _build() {
    const surfaceGeos = [];
    const markGeos = [];
    const bridgeGeos = [];
    const railGeos = [];
    const sidewalkGeos = [];
    this.roadMeshes = [];
    this.physicsMeshes = []; // { vertices, indices } pour Rapier
    const pillarPositions = [];
    const postPositions = [];

    for (const road of this.data.roads) {
      const kind = road.def.kind;
      const lift = LIFT[kind] ?? 0.02;
      const n = road.xs.length;
      const count = road.closed ? n + 1 : n; // on referme la boucle
      const hw = road.width / 2;
      const idx = (k) => (road.closed ? k % n : k);
      // --- Chaussée + accotements : 4 sommets par échantillon (accot. G, bord G, bord D, accot. D)
      const pos = new Float32Array(count * 4 * 3);
      const col = new Float32Array(count * 4 * 3);
      const lat = new Float32Array(count * 4); // position en travers (-1 bord G, +1 bord D, au-delà : accotement)
      const asphalt = new THREE.Color(ASPHALT[kind] || ASPHALT.road);
      const shoulder = new THREE.Color(SHOULDER_COLORS[kind] || SHOULDER_COLOR);
      for (let k = 0; k < count; k++) {
        const i = idx(k);
        const f = this._frame(road, i);
        const y = road.ys[i] + lift;
        const bridge = road.bridge[i];
        const so = bridge ? 0.6 : SHOULDER; // sur un pont, l'accotement est un trottoir étroit
        const sd = bridge ? -0.02 : SHOULDER_DROP;
        const pts = [
          [-(hw + so), y - sd],
          [-hw, y],
          [hw, y],
          [hw + so, y - sd],
        ];
        pts.forEach(([o, yy], j) => {
          const v = (k * 4 + j) * 3;
          lat[k * 4 + j] = o / hw;
          pos[v] = road.xs[i] + f.rx * o;
          pos[v + 1] = yy;
          pos[v + 2] = road.zs[i] + f.rz * o;
          const c = j === 0 || j === 3 ? shoulder : asphalt;
          col[v] = c.r;
          col[v + 1] = c.g;
          col[v + 2] = c.b;
        });
      }
      const index = [];
      for (let k = 0; k < count - 1; k++) {
        for (let j = 0; j < 3; j++) {
          const a = k * 4 + j;
          const b = a + 1;
          const c = a + 4;
          const d = c + 1;
          // face vers le haut (vu de dessus, ordre anti-horaire)
          index.push(a, b, c, b, d, c);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('aLat', new THREE.BufferAttribute(lat, 1));
      geo.setIndex(index);
      this._fixWinding(geo);
      geo.computeVertexNormals();
      surfaceGeos.push(geo);
      this.physicsMeshes.push({ road, vertices: pos, indices: new Uint32Array(geo.index.array) });

      // --- Marquage au sol
      this._markings(road, lift, markGeos);

      // --- Trottoirs des rues du village
      if (kind === 'street') this._sidewalks(road, lift, sidewalkGeos);

      // --- Ponts : flancs, dessous, piliers
      this._bridges(road, lift, bridgeGeos, pillarPositions);

      // --- Glissières : ponts et bords de ravin
      this._rails(road, lift, railGeos, postPositions);
    }

    const roadMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: false });
    roadMat.onBeforeCompile = asphaltShader;
    this.surfaceMesh = new THREE.Mesh(mergeGeometries(surfaceGeos), roadMat);
    this.surfaceMesh.receiveShadow = true;
    this.surfaceMesh.name = 'roadSurface';
    this.group.add(this.surfaceMesh);

    const markMat = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true });
    if (markGeos.length) {
      this.markMesh = new THREE.Mesh(mergeGeometries(markGeos), markMat);
      this.markMesh.name = 'roadMarkings';
      this.group.add(this.markMesh);
    }

    if (sidewalkGeos.length) {
      const walk = new THREE.Mesh(
        mergeGeometries(sidewalkGeos),
        new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      );
      walk.receiveShadow = true;
      walk.name = 'sidewalks';
      this.group.add(walk);
    }

    const concrete = new THREE.MeshLambertMaterial({ color: '#b9b2a6', flatShading: true });
    if (bridgeGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(bridgeGeos), concrete);
      m.receiveShadow = true;
      m.castShadow = true;
      this.group.add(m);
    }
    if (pillarPositions.length) {
      const pillarGeo = new THREE.BoxGeometry(1.6, 1, 2.4);
      pillarGeo.translate(0, -0.5, 0);
      const pillars = new THREE.InstancedMesh(pillarGeo, concrete, pillarPositions.length);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      pillarPositions.forEach((p, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
        m4.compose(new THREE.Vector3(p.x, p.top, p.z), q, new THREE.Vector3(1, p.top - p.bottom, 1));
        pillars.setMatrixAt(i, m4);
      });
      pillars.computeBoundingSphere();
      this.group.add(pillars);
    }
    const metal = new THREE.MeshStandardMaterial({ color: '#c9ccd2', roughness: 0.45, metalness: 0.7, side: THREE.DoubleSide });
    if (railGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(railGeos), metal);
      m.castShadow = true;
      this.group.add(m);
    }
    if (postPositions.length) {
      const postGeo = new THREE.BoxGeometry(0.12, 0.85, 0.12);
      postGeo.translate(0, 0.42, 0);
      const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertMaterial({ color: '#6d6f76' }), postPositions.length);
      const m4 = new THREE.Matrix4();
      postPositions.forEach((p, i) => {
        m4.makeTranslation(p.x, p.y, p.z);
        posts.setMatrixAt(i, m4);
      });
      posts.computeBoundingSphere();
      this.group.add(posts);
    }
  }

  /** Les faces doivent regarder vers le haut quel que soit le sens de la route. */
  _fixWinding(geo) {
    const p = geo.attributes.position.array;
    const ix = geo.index.array;
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t] * 3;
      const b = ix[t + 1] * 3;
      const c = ix[t + 2] * 3;
      const ux = p[b] - p[a];
      const uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a];
      const vz = p[c + 2] - p[a + 2];
      // composante y de la normale (u × v)
      const ny = uz * vx - ux * vz;
      if (ny < 0) {
        const tmp = ix[t + 1];
        ix[t + 1] = ix[t + 2];
        ix[t + 2] = tmp;
      }
    }
  }

  /** Bande de marquage entre les abscisses k0 et k1, décalée de `offset` (m) du centre. */
  _strip(road, lift, k0, k1, offset, width, color, out, withNormals = false) {
    const n = road.xs.length;
    const verts = [];
    const cols = [];
    const index = [];
    for (let k = k0; k <= k1; k++) {
      const i = road.closed ? k % n : Math.min(k, n - 1);
      const f = this._frame(road, i);
      const y = road.ys[i] + lift + 0.012;
      for (const s of [-1, 1]) {
        const o = offset + (s * width) / 2;
        verts.push(road.xs[i] + f.rx * o, y, road.zs[i] + f.rz * o);
        cols.push(color.r, color.g, color.b);
      }
    }
    for (let k = 0; k < k1 - k0; k++) {
      const a = k * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(index);
    this._fixWinding(geo);
    if (withNormals) geo.computeVertexNormals();
    out.push(geo);
  }

  /**
   * Trottoirs pavés de part et d'autre d'une rue, interrompus aux croisements
   * (là où une autre chaussée passe à moins d'un trottoir de distance).
   */
  _sidewalks(road, lift, out) {
    const n = road.xs.length;
    const hw = road.width / 2;
    const others = this.data.roads.filter((r) => r !== road);
    const blocked = (x, z) => {
      for (const r of others) {
        const lim = r.width / 2 + SIDEWALK.width + 0.4;
        for (let i = 0; i < r.xs.length; i += 1) {
          const dx = r.xs[i] - x;
          const dz = r.zs[i] - z;
          if (dx * dx + dz * dz < lim * lim) return true;
        }
      }
      return false;
    };
    for (const side of [-1, 1]) {
      let run = null;
      const flush = () => {
        if (run && run.k1 - run.k0 >= 2) {
          this._strip(road, lift + 0.02, run.k0, run.k1, side * (hw + SIDEWALK.width / 2), SIDEWALK.width, SIDEWALK.color, out, true);
          this._strip(road, lift + 0.03, run.k0, run.k1, side * (hw + SIDEWALK.curb / 2), SIDEWALK.curb, SIDEWALK.curbColor, out, true);
        }
        run = null;
      };
      for (let k = 0; k < n; k++) {
        const f = this._frame(road, k);
        const o = side * (hw + SIDEWALK.width / 2);
        if (blocked(road.xs[k] + f.rx * o, road.zs[k] + f.rz * o)) {
          flush();
          continue;
        }
        if (!run) run = { k0: k, k1: k };
        else run.k1 = k;
      }
      flush();
    }
  }

  _markings(road, lift, out) {
    const kind = road.def.kind;
    const n = road.xs.length;
    const total = road.closed ? n : n - 1;
    const hw = road.width / 2;
    // Bords continus (sauf rues du village)
    if (kind !== 'street') {
      for (const side of [-1, 1]) {
        // découpé en morceaux de 60 échantillons pour limiter la taille des tampons
        const edge = kind === 'dream' ? MARK_PINK : MARK_WHITE;
        for (let k = 0; k < total; k += 60) this._strip(road, lift, k, Math.min(total, k + 60), side * (hw - 0.45), 0.16, edge, out);
      }
    }
    // Ligne centrale : tirets de 6 m tous les 12 m (jaune sur le col, blanche ailleurs)
    const color = kind === 'col' ? MARK_YELLOW : kind === 'dream' ? MARK_CYAN : MARK_WHITE;
    const dash = 3; // 3 échantillons = 6 m
    const period = 6;
    // évite les extrémités (croisements)
    const start = road.closed ? 0 : 8;
    const end = road.closed ? total : total - 8;
    for (let k = start; k + dash <= end; k += period) this._strip(road, lift, k, k + dash, 0, 0.18, color, out);
  }

  _bridges(road, lift, out, pillars) {
    const n = road.xs.length;
    const hw = road.width / 2 + 0.6;
    const depth = 1.1;
    let k = 0;
    while (k < n) {
      if (!road.bridge[k]) {
        k++;
        continue;
      }
      const k0 = Math.max(0, k - 1);
      while (k < n && road.bridge[k]) k++;
      const k1 = Math.min(n - 1, k);
      // flancs et dessous du tablier
      const verts = [];
      const index = [];
      for (let j = k0; j <= k1; j++) {
        const f = this._frame(road, j);
        const y = road.ys[j] + lift - 0.02;
        for (const [o, dy] of [[-hw, 0], [-hw, -depth], [hw, -depth], [hw, 0]]) {
          verts.push(road.xs[j] + f.rx * o, y + dy, road.zs[j] + f.rz * o);
        }
      }
      for (let j = 0; j < k1 - k0; j++) {
        for (let e = 0; e < 3; e++) {
          const a = j * 4 + e;
          index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setIndex(index);
      geo.computeVertexNormals();
      out.push(geo.toNonIndexed());
      // piliers tous les 24 m
      for (let j = k0 + 6; j < k1 - 3; j += 12) {
        const f = this._frame(road, j);
        const bottom = this.data.heightAt(road.xs[j], road.zs[j]) - 1;
        const top = road.ys[j] + lift - depth;
        if (top - bottom > 0.5) pillars.push({ x: road.xs[j], z: road.zs[j], top, bottom, yaw: Math.atan2(f.dx, f.dz) });
      }
    }
  }

  _rails(road, lift, out, posts) {
    const n = road.xs.length;
    const kind = road.def.kind;
    const hw = road.width / 2;
    for (const side of [-1, 1]) {
      const need = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (road.bridge[i]) {
          need[i] = 1;
          continue;
        }
        if (kind === 'street') continue;
        const f = this._frame(road, i);
        const ox = road.xs[i] + f.rx * side * (hw + 7);
        const oz = road.zs[i] + f.rz * side * (hw + 7);
        // ravin : le terrain tombe nettement à côté de la route
        if (this.data.heightAt(ox, oz) < road.ys[i] - 2.6) need[i] = 1;
        // col enneigé : le versant plonge un peu plus loin (sortie de virage = chute dans la pente)
        else if (kind === 'snow') {
          const at = (o) => this.data.heightAt(road.xs[i] + f.rx * side * (hw + o), road.zs[i] + f.rz * side * (hw + o));
          if (at(14) < road.ys[i] - 3.5 || at(28) < road.ys[i] - 7) need[i] = 1;
          // épingles et virages serrés du col : glissière à l'extérieur
          const a0 = this._frame(road, Math.max(0, i - 4));
          const a1 = this._frame(road, Math.min(n - 1, i + 4));
          const turn = a0.dx * a1.dz - a0.dz * a1.dx; // > 0 : virage à droite
          if (Math.abs(turn) > 0.28 && Math.sign(turn) === -side) need[i] = 1;
        }
      }
      // élargit d'un échantillon et retire les tronçons trop courts
      let i = 0;
      while (i < n) {
        if (!need[i]) {
          i++;
          continue;
        }
        let j = i;
        while (j < n && need[j]) j++;
        const a = Math.max(0, i - 2);
        const b = Math.min(n - 1, j + 1);
        if (b - a >= 4) this._railRun(road, lift, side, a, b, out, posts);
        i = j;
      }
    }
  }

  _railRun(road, lift, side, a, b, out, posts) {
    const hw = road.width / 2 + (road.bridge[a] || road.bridge[b] ? 0.45 : 0.75);
    const pts = [];
    for (let k = a; k <= b; k++) {
      const f = this._frame(road, k);
      pts.push({ x: road.xs[k] + f.rx * side * hw, z: road.zs[k] + f.rz * side * hw, y: road.ys[k] + lift - (road.bridge[k] ? 0.02 : 0.15) });
    }
    // lisse (ruban vertical double face entre 0,45 et 0,78 m)
    const verts = [];
    const index = [];
    pts.forEach((p, k) => {
      verts.push(p.x, p.y + 0.45, p.z, p.x, p.y + 0.78, p.z);
      if (k > 0) {
        const v = k * 2;
        index.push(v - 2, v, v - 1, v - 1, v, v + 1);
      }
      if (k % 2 === 0) posts.push({ x: p.x, y: p.y, z: p.z });
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    out.push(geo);
    this.railRuns.push(pts);
  }

  /** Ajoute la chaussée (trimesh) et les glissières (boîtes) au monde physique. */
  createColliders(RAPIER, world) {
    for (const pm of this.physicsMeshes) {
      const desc = RAPIER.ColliderDesc.trimesh(pm.vertices, pm.indices)
        .setFriction(0.9)
        .setCollisionGroups(groups(GROUPS.ROAD, 0xffff));
      const c = world.createCollider(desc);
      this.colliderHandles.add(c.handle);
    }
    // Glissières : une boîte par tronçon d'environ 4 m (assez court pour suivre les épingles
    // sans que la corde ne mord sur la chaussée)
    let railCount = 0;
    for (const pts of this.railRuns) {
      for (let k = 0; k < pts.length - 1; k += 2) {
        const p0 = pts[k];
        const p1 = pts[Math.min(pts.length - 1, k + 2)];
        const dx = p1.x - p0.x;
        const dz = p1.z - p0.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.5) continue;
        const yaw = Math.atan2(dx, dz);
        const q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
        const desc = RAPIER.ColliderDesc.cuboid(0.12, 0.7, len / 2 + 0.05)
          .setTranslation((p0.x + p1.x) / 2, (p0.y + p1.y) / 2 + 0.5, (p0.z + p1.z) / 2)
          .setRotation(q)
          .setFriction(0.05)
          .setRestitution(0.1)
          .setCollisionGroups(groups(GROUPS.OBSTACLE, 0xffff));
        world.createCollider(desc);
        railCount++;
      }
    }
    this.railColliderCount = railCount;
    return this.colliderHandles;
  }

  /** Point de réapparition sûr : sur la route la plus proche, dans le sens du tracé. */
  safeSpawn(x, z) {
    const near = this.data.nearestRoad(x, z);
    if (!near) return { x: WORLD.spawn.x, y: 10, z: WORLD.spawn.z, dx: 1, dz: 0 };
    return { x: near.x, y: near.y + (LIFT[near.road.def.kind] ?? 0.02), z: near.z, dx: near.dx, dz: near.dz };
  }
}
