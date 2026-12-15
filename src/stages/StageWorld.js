// Monde d'une course hors map (neige, automne, rêve) : relief, routes, décor modélisé dans
// Blender, eau (rivière, mer de nuages), particules (neige, feuilles, poussière d'étoiles) et
// télésiège. Il est construit au premier départ de la course, puis gardé (caché) pour les
// suivants ; sa physique reste en place, loin de la map principale (aucune interférence).

import * as THREE from 'three';
import { getStageData } from './stageData.js';
import { createStageTerrainCollider, createStageObstacles } from './stagePhysics.js';
import { layoutStageDecor } from './stageLayout.js';
import { STAGE_KIT } from './stageKit.js';
import { SURFACE, coarseHeight } from '../world/heightmap.js';
import { Roads } from '../world/Roads.js';
import { loadKitParts, partsGeometry } from '../world/kit.js';
import { fbm } from '../utils/math.js';

const CHUNK_CELLS = 40; // 40 × 5 m = 200 m

// Couleurs du sol par monde
const PALETTES = {
  neige: {
    base: ['#eef3f9', '#e4ecf5', '#f6f8fb', '#dbe5f0'],
    rock: ['#7d8696', '#646d7d'],
    ice: ['#a9d7ef', '#8cc4e4'],
    sand: ['#d9e2ec'],
    low: '#cfdbe8',
  },
  automne: {
    base: ['#a19b4c', '#b0a052', '#94914a', '#b9a659'],
    litter: ['#c27a3a', '#b5582f', '#d39a45'],
    rock: ['#8d806f', '#73685a'],
    sand: ['#bda57c'],
    bed: '#5f7262',
  },
  reve: {
    base: ['#a6e8cb', '#b9f0d6', '#94dcc4', '#c4ecd9'],
    rock: ['#a08cd2', '#8470ba'],
    sand: ['#ffc8b4', '#ffd6c4'],
    cliff: '#7a66b4',
  },
};

const nextFrame = () => new Promise((r) => setTimeout(r, 0));

export class StageWorld {
  constructor(id, scene, quality) {
    this.id = id;
    this.scene = scene;
    this.quality = quality;
    this.group = new THREE.Group();
    this.group.name = `stage-${id}`;
    this.group.visible = false;
    scene.add(this.group);
    this.elapsed = 0;
  }

  /** Construit le monde (affichage + physique). `onProgress(p, label)`. */
  async build(RAPIER, physics, onProgress = () => {}) {
    onProgress(0.05, 'Modelage du relief…');
    const kitLoading = loadKitParts(`models/stages/${this.id}.glb`).catch((err) => {
      console.warn('Décor du monde indisponible', err);
      return new Map();
    });
    await nextFrame();
    this.data = getStageData(this.id);
    this.def = this.data.stage;
    onProgress(0.3, 'Pose du relief…');
    await nextFrame();
    this._buildTerrain();
    const phys = createStageTerrainCollider(RAPIER, physics, this.data);
    this.terrainHandle = phys.terrain.handle;
    onProgress(0.45, 'Tracé de la route…');
    await nextFrame();
    this.roads = new Roads(this.data);
    this.group.add(this.roads.group);
    this.roadColliders = this.roads.createColliders(RAPIER, physics);
    onProgress(0.6, 'Installation du décor…');
    this.layout = layoutStageDecor(this.data);
    createStageObstacles(RAPIER, physics, this.layout.colliders);
    this.parts = await kitLoading;
    await nextFrame();
    this._buildDecor();
    this._buildCables();
    this._buildWater();
    this._buildParticles();
    onProgress(1, 'Monde prêt');
  }

  // --- Relief ----------------------------------------------------------------------------------

  _computeColors() {
    const { S, cell, half, heights, surfaces, cx, cz } = this.data;
    const P = PALETTES[this.id];
    const pal = (list) => list.map((c) => new THREE.Color(c));
    const base = pal(P.base);
    const rock = pal(P.rock);
    const sand = pal(P.sand);
    const ice = P.ice ? pal(P.ice) : null;
    const litter = P.litter ? pal(P.litter) : null;
    const colors = new Float32Array(S * S * 3);
    const c = new THREE.Color();
    const seed = this.def.seed;
    const water = this.data.waterLevel;
    for (let iz = 0; iz < S; iz++) {
      for (let ix = 0; ix < S; ix++) {
        const i = iz * S + ix;
        const x = cx - half + ix * cell;
        const z = cz - half + iz * cell;
        const h = heights[i];
        const n = fbm(x / 55, z / 55, seed + 19, 2) * 0.5 + 0.5;
        const k = Math.min(base.length - 1, Math.floor(n * base.length));
        switch (surfaces[i]) {
          case SURFACE.ROCK:
            c.copy(rock[0]).lerp(rock[1], n);
            break;
          case SURFACE.ICE:
            c.copy(ice[0]).lerp(ice[1], fbm(x / 20, z / 20, seed + 5, 2) * 0.5 + 0.5);
            break;
          case SURFACE.SAND:
            c.copy(sand[Math.min(sand.length - 1, Math.floor(n * sand.length))]);
            if (this.id === 'automne' && h < water + 0.6) c.set(P.bed);
            break;
          default:
            c.copy(base[k]);
            if (litter) {
              // tapis de feuilles mortes sous les érables
              const f = fbm(x / 26, z / 26, seed + 33, 2);
              if (f > 0.22) c.lerp(litter[Math.floor(n * 2.99)], Math.min(1, (f - 0.22) * 3));
            }
            if (this.id === 'neige' && h < 30) c.lerp(new THREE.Color(P.low), 0.4);
        }
        // flancs des îles du rêve (sous la surface des îles)
        if (this.id === 'reve' && h < water + 6) c.lerp(new THREE.Color(P.cliff), Math.min(1, (water + 6 - h) / 10));
        c.offsetHSL(0, 0, (n - 0.5) * 0.035);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
    }
    return colors;
  }

  _buildTerrain() {
    this.terrainGroup = new THREE.Group();
    this.terrainGroup.name = 'stageTerrain';
    this.group.add(this.terrainGroup);
    this.colors = this._computeColors();
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.skirtMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const count = this.data.N / CHUNK_CELLS;
    const [, d1, d2] = this.quality.terrainLodDistances;
    const steps = this.quality.pixelRatio <= 1 ? [2, 4, 8] : [1, 2, 4];
    for (let cz = 0; cz < count; cz++) {
      for (let cx = 0; cx < count; cx++) {
        const lod = new THREE.LOD();
        for (const [step, dist] of [[steps[0], 0], [steps[1], d1], [steps[2], d2]]) {
          const mesh = new THREE.Mesh(this._chunkGeometry(cx * CHUNK_CELLS, cz * CHUNK_CELLS, step), [this.material, this.skirtMaterial]);
          mesh.receiveShadow = true;
          mesh.matrixAutoUpdate = false;
          lod.addLevel(mesh, dist, 40);
        }
        lod.matrixAutoUpdate = false;
        lod.updateMatrix();
        this.terrainGroup.add(lod);
      }
    }
  }

  _chunkGeometry(ix0, iz0, step) {
    const { S, cell, half, heights, cx, cz } = this.data;
    const n = CHUNK_CELLS / step;
    const total = (n + 1) * (n + 1) + 4 * (n + 1);
    const pos = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    let v = 0;
    const put = (ix, iz, drop) => {
      const i = iz * S + ix;
      pos[v * 3] = cx - half + ix * cell;
      pos[v * 3 + 1] = (step >= 3 ? coarseHeight(this.data, ix, iz, step) : heights[i]) - drop;
      pos[v * 3 + 2] = cz - half + iz * cell;
      col[v * 3] = this.colors[i * 3];
      col[v * 3 + 1] = this.colors[i * 3 + 1];
      col[v * 3 + 2] = this.colors[i * 3 + 2];
      v++;
    };
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) put(ix0 + i * step, iz0 + j * step, 0);
    const index = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        const b = a + 1;
        const c = a + (n + 1);
        index.push(a, c, b, b, c, c + 1);
      }
    }
    const mainCount = index.length;
    const edges = [
      Array.from({ length: n + 1 }, (_, i) => [ix0 + i * step, iz0]),
      Array.from({ length: n + 1 }, (_, i) => [ix0 + i * step, iz0 + n * step]),
      Array.from({ length: n + 1 }, (_, j) => [ix0, iz0 + j * step]),
      Array.from({ length: n + 1 }, (_, j) => [ix0 + n * step, iz0 + j * step]),
    ];
    const edgeIdx = [
      Array.from({ length: n + 1 }, (_, i) => i),
      Array.from({ length: n + 1 }, (_, i) => n * (n + 1) + i),
      Array.from({ length: n + 1 }, (_, j) => j * (n + 1)),
      Array.from({ length: n + 1 }, (_, j) => j * (n + 1) + n),
    ];
    edges.forEach((edge, e) => {
      const start = v;
      for (const [ix, iz] of edge) put(ix, iz, 8);
      const top = edgeIdx[e];
      for (let k = 0; k < edge.length - 1; k++) index.push(top[k], top[k + 1], start + k, top[k + 1], start + k + 1, start + k);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(index);
    geo.addGroup(0, mainCount, 0);
    geo.addGroup(mainCount, index.length - mainCount, 1);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  // --- Décor -----------------------------------------------------------------------------------

  _geometry(name) {
    const list = this.parts.get(name);
    return list ? partsGeometry(list) : null;
  }

  _buildDecor() {
    this.vertexMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.6, 1.6, 1.6) });
    this.sets = [];
    this.movers = [];
    const byModel = new Map();
    const moving = new Map();
    for (const it of this.layout.items) {
      const target = it.bob || it.spin ? moving : byModel;
      if (!target.has(it.m)) target.set(it.m, []);
      target.get(it.m).push(it);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const compose = (it, out) => {
      e.set(it.tilt || 0, it.rot, (it.tilt || 0) * 0.5);
      q.setFromEuler(e);
      p.set(it.x, it.y, it.z);
      sc.setScalar(it.s);
      return out.compose(p, q, sc);
    };
    for (const [name, items] of byModel) {
      const spec = STAGE_KIT[name] || {};
      const near = this._geometry(name);
      if (!near) continue;
      const far = spec.far ? this._geometry(spec.far) : null;
      const matrices = new Float32Array(items.length * 16);
      items.forEach((it, i) => compose(it, m).toArray(matrices, i * 16));
      const make = (g, mat, shadow) => {
        if (!g) return null;
        const mesh = new THREE.InstancedMesh(g, mat, Math.max(1, items.length));
        mesh.count = 0;
        mesh.castShadow = shadow;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      };
      const shadow = !spec.small;
      this.sets.push({
        items,
        matrices,
        share: spec.big ? 3 : spec.small ? 0.55 : 1,
        near: [make(near.solid, this.vertexMat, shadow), make(near.glow, this.glowMat, false)].filter(Boolean),
        far: far ? [make(far.solid, this.vertexMat, false)].filter(Boolean) : [],
      });
    }
    // objets flottants du rêve (îles, orbes, cubes…) : animés à chaque image
    for (const [name, items] of moving) {
      const g = this._geometry(name);
      if (!g) continue;
      const meshes = [];
      for (const [geo, mat] of [[g.solid, this.vertexMat], [g.glow, this.glowMat]]) {
        if (!geo) continue;
        const mesh = new THREE.InstancedMesh(geo, mat, items.length);
        mesh.frustumCulled = false;
        this.group.add(mesh);
        meshes.push(mesh);
      }
      this.movers.push({ items, meshes, phase: items.map((_, i) => i * 1.7) });
    }
    this._last = new THREE.Vector3(1e9, 0, 1e9);
    this._refreshTimer = 0;
  }

  refresh(cameraPos, force = false) {
    if (!this.sets) return;
    if (!force && Math.hypot(cameraPos.x - this._last.x, cameraPos.z - this._last.z) < 16) return;
    this._last.copy(cameraPos);
    const nearD = this.quality.propNearDistance;
    const farD = this.quality.propFarDistance * 1.15;
    for (const set of this.sets) {
      const nd2 = (nearD * set.share) ** 2;
      const fd2 = set.far.length ? farD * farD : nd2;
      let n = 0;
      let f = 0;
      const nm = set.near.map((mesh) => mesh.instanceMatrix.array);
      const fm = set.far.map((mesh) => mesh.instanceMatrix.array);
      for (let i = 0; i < set.items.length; i++) {
        const it = set.items[i];
        const d2 = (it.x - cameraPos.x) ** 2 + (it.z - cameraPos.z) ** 2;
        const src = set.matrices.subarray(i * 16, i * 16 + 16);
        if (d2 < nd2) {
          for (const a of nm) a.set(src, n * 16);
          n++;
        } else if (d2 < fd2 && fm.length) {
          for (const a of fm) a.set(src, f * 16);
          f++;
        }
      }
      for (const mesh of set.near) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }
      for (const mesh of set.far) {
        mesh.count = f;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  _animateMovers() {
    if (!this.movers?.length) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const t = this.elapsed;
    for (const mv of this.movers) {
      mv.items.forEach((it, i) => {
        const ph = mv.phase[i];
        e.set((it.tilt || 0) + Math.sin(t * 0.3 + ph) * (it.tilt ? 0.3 : 0), it.rot + t * (it.spin || 0), 0);
        q.setFromEuler(e);
        p.set(it.x, it.y + Math.sin(t * 0.6 + ph) * (it.bob || 0), it.z);
        sc.setScalar(it.s);
        m.compose(p, q, sc);
        for (const mesh of mv.meshes) mesh.setMatrixAt(i, m);
      });
      for (const mesh of mv.meshes) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Câbles du télésiège (neige). */
  _buildCables() {
    if (!this.layout.cables.length) return;
    const mat = new THREE.LineBasicMaterial({ color: '#2a2d33' });
    for (const line of this.layout.cables) {
      const geo = new THREE.BufferGeometry().setFromPoints(line.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      this.group.add(new THREE.Line(geo, mat));
    }
  }

  // --- Eau -------------------------------------------------------------------------------------

  _buildWater() {
    const { cx, cz, half, waterLevel } = this.data;
    if (this.id === 'automne') {
      // rivière : plan d'eau sous le relief, visible seulement dans le lit creusé
      const geo = new THREE.PlaneGeometry(half * 2, half * 2, 64, 64);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({ color: '#4b7d8c', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88, flatShading: true });
      this._waveShader(mat, 0.12, 'stage-river');
      this.water = new THREE.Mesh(geo, mat);
      this.water.position.set(cx, waterLevel, cz);
      this.group.add(this.water);
    } else if (this.id === 'reve') {
      // mer de nuages pastel jusqu'à l'horizon
      const geo = new THREE.PlaneGeometry(5200, 5200, 90, 90);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshLambertMaterial({ color: '#f6dcf2', emissive: '#6a4a8a', emissiveIntensity: 0.18, flatShading: true });
      this._waveShader(mat, 1.6, 'stage-clouds', 0.012);
      this.water = new THREE.Mesh(geo, mat);
      this.water.position.set(cx, waterLevel - 1.5, cz);
      this.group.add(this.water);
    }
  }

  _waveShader(mat, amp, key, freq = 0.08) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += (sin(position.x * ${freq.toFixed(3)} + uTime * 0.6) + cos(position.z * ${(freq * 1.2).toFixed(3)} + uTime * 0.45)) * ${amp.toFixed(2)};`,
      );
    };
    mat.customProgramCacheKey = () => key;
  }

  // --- Particules ------------------------------------------------------------------------------

  _buildParticles() {
    const kind = this.def.theme.particles;
    const count = this.quality.pixelRatio <= 1 ? 700 : 1500;
    const box = { x: 140, y: 60, z: 140 };
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = {
      snow: ['#ffffff', '#eef4ff'],
      leaves: ['#e0662a', '#c8402a', '#efa63a', '#b5762f'],
      motes: ['#ff9ee0', '#9ef2ff', '#fff0a8', '#c6a8ff'],
    }[kind].map((c) => new THREE.Color(c));
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * box.x;
      pos[i * 3 + 1] = Math.random() * box.y;
      pos[i * 3 + 2] = (Math.random() - 0.5) * box.z;
      palette[i % palette.length].toArray(col, i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: kind === 'leaves' ? 0.32 : kind === 'snow' ? 0.22 : 0.26,
      vertexColors: true,
      transparent: true,
      opacity: kind === 'motes' ? 0.85 : 0.95,
      depthWrite: false,
      blending: kind === 'motes' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.particles = new THREE.Points(geo, mat);
    this.particles.frustumCulled = false;
    this.particleBox = box;
    this.particleKind = kind;
    this.group.add(this.particles);
  }

  _updateParticles(dt, cameraPos) {
    const pts = this.particles;
    if (!pts) return;
    const a = pts.geometry.attributes.position.array;
    const { x: bx, y: by, z: bz } = this.particleBox;
    const t = this.elapsed;
    const fall = this.particleKind === 'snow' ? 2.2 : this.particleKind === 'leaves' ? 1.6 : -0.35;
    const sway = this.particleKind === 'leaves' ? 1.4 : this.particleKind === 'snow' ? 0.5 : 0.3;
    // les particules suivent la caméra en restant fixes dans le monde (boîte qui se replie)
    const ox = cameraPos.x - bx / 2;
    const oy = cameraPos.y - by * 0.35;
    const oz = cameraPos.z - bz / 2;
    for (let i = 0; i < a.length; i += 3) {
      const k = i * 0.37;
      a[i] += Math.sin(t * 0.9 + k) * sway * dt;
      a[i + 1] -= fall * dt * (0.7 + (k % 1) * 0.6);
      a[i + 2] += Math.cos(t * 0.7 + k) * sway * dt;
      a[i] = ox + ((((a[i] - ox) % bx) + bx) % bx);
      a[i + 1] = oy + ((((a[i + 1] - oy) % by) + by) % by);
      a[i + 2] = oz + ((((a[i + 2] - oz) % bz) + bz) % bz);
    }
    pts.geometry.attributes.position.needsUpdate = true;
  }

  // --- Requêtes du jeu --------------------------------------------------------------------------

  heightAt(x, z) {
    return this.data.heightAt(x, z);
  }

  surfaceAt(x, z) {
    return this.data.surfaceAt(x, z);
  }

  isTerrain(handle) {
    return handle === this.terrainHandle;
  }

  /** Tombé dans la rivière (automne) ou dans la mer de nuages (rêve). */
  isInWater(pos) {
    const w = this.data.waterLevel;
    if (!(w > -1e8)) return false;
    if (this.id === 'reve') return pos.y < w - 2;
    return pos.y < w - 0.3 && this.data.heightAt(pos.x, pos.z) < w - 0.2;
  }

  isOutOfWorld(pos) {
    const { cx, cz, half } = this.data;
    return pos.y < -80 || Math.abs(pos.x - cx) > half - 3 || Math.abs(pos.z - cz) > half - 3;
  }

  respawnPoint(pos) {
    return this.roads.safeSpawn(pos.x, pos.z);
  }

  setVisible(v) {
    this.group.visible = v;
  }

  setQuality(quality, cameraPos) {
    this.quality = quality;
    this.refresh(cameraPos, true);
  }

  update(dt, cameraPos) {
    this.elapsed += dt;
    this._refreshTimer -= dt;
    if (this._refreshTimer <= 0) {
      this._refreshTimer = 0.25;
      this.refresh(cameraPos);
    }
    this._animateMovers();
    this._updateParticles(dt, cameraPos);
    const s = this.water?.material.userData.shader;
    if (s) s.uniforms.uTime.value = this.elapsed;
  }
}
