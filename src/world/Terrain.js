// Relief affiché et relief physique (collision réelle avec Rapier).
// - Physique : un heightfield Rapier construit sur exactement les mêmes hauteurs que l'affichage.
// - Affichage : la map est découpée en blocs de 250 m ; chaque bloc a 3 niveaux de détail
//   (THREE.LOD) choisis selon la distance, avec des « jupes » qui masquent les jointures.
// - Ombrage plat (flatShading) et couleurs par surface : herbe, sable, roche, neige.
// - Le lac : un plan d'eau légèrement animé qui reflète le ciel du soir.

import * as THREE from 'three';
import { WORLD } from '../config/settings.js';
import { SURFACE, coarseHeight } from './heightmap.js';
import { FIELDS, PAVED } from './propLayout.js';
import { fbm } from '../utils/math.js';
import { GROUPS, groups } from '../vehicle/CarPhysics.js';

const CHUNK_CELLS = 50; // cellules par bloc (50 × 5 m = 250 m)

const COLORS = {
  grass: [new THREE.Color('#6BA368'), new THREE.Color('#5c9659'), new THREE.Color('#7fb06a'), new THREE.Color('#8aa85a')],
  sand: new THREE.Color('#C9A36B'),
  wetSand: new THREE.Color('#a8865a'),
  rock: new THREE.Color('#7A7A80'),
  rockDark: new THREE.Color('#62626a'),
  snow: new THREE.Color('#EEEAE6'),
  lakeBed: new THREE.Color('#5d7f7a'),
};

// Champs cultivés : deux teintes en rangs alternés
export const FIELD_COLORS = {
  wheat: [new THREE.Color('#D9B45A'), new THREE.Color('#C9A24A')],
  plow: [new THREE.Color('#7A5A40'), new THREE.Color('#644832')],
  green: [new THREE.Color('#86B86C'), new THREE.Color('#6E9F56')],
  rape: [new THREE.Color('#E8D23A'), new THREE.Color('#C9BC3A')],
};
const PAVED_COLORS = PAVED.map((p) => new THREE.Color(p.color));

function fieldAt(x, z) {
  for (const f of FIELDS) if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) return f;
  return null;
}

function pavedAt(x, z) {
  for (let i = 0; i < PAVED.length; i++) {
    const p = PAVED[i];
    if (p.type === 'circle' ? Math.hypot(x - p.x, z - p.z) <= p.r : x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) return i;
  }
  return -1;
}

export class Terrain {
  /**
   * @param {object} data  données du relief (buildWorldData)
   * @param {object} quality  préréglage de qualité (config/settings.js)
   */
  constructor(data, quality) {
    this.data = data;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    // les jupes sont vues des deux côtés
    this.skirtMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    this.materials = [this.material, this.skirtMaterial];
    this.chunks = [];
    this.colors = this._computeColors();
    this._buildChunks(quality);
    this.water = this._buildWater();
    this.group.add(this.water);
  }

  /** Couleur de chaque sommet (surface, altitude, petites variations). */
  _computeColors() {
    const { S, cell, half, heights, surfaces } = this.data;
    const colors = new Float32Array(S * S * 3);
    const c = new THREE.Color();
    for (let iz = 0; iz < S; iz++) {
      for (let ix = 0; ix < S; ix++) {
        const i = iz * S + ix;
        const x = -half + ix * cell;
        const z = -half + iz * cell;
        const h = heights[i];
        const n = fbm(x / 60, z / 60, WORLD.seed + 19, 2) * 0.5 + 0.5;
        switch (surfaces[i]) {
          case SURFACE.SAND:
            c.copy(h < WORLD.waterLevel + 0.4 ? COLORS.wetSand : COLORS.sand);
            if (h < WORLD.waterLevel - 1) c.copy(COLORS.lakeBed);
            c.offsetHSL(0, 0, (n - 0.5) * 0.05);
            break;
          case SURFACE.ROCK:
            c.copy(COLORS.rock).lerp(COLORS.rockDark, n);
            break;
          case SURFACE.SNOW:
            c.copy(COLORS.snow);
            c.offsetHSL(0, 0, (n - 0.5) * 0.04);
            break;
          default: {
            const k = Math.min(3, Math.floor(n * 4));
            c.copy(COLORS.grass[k]);
            // l'herbe s'éclaircit et jaunit un peu en altitude
            if (h > 40) c.lerp(COLORS.grass[3], Math.min(1, (h - 40) / 40) * 0.5);
            const f = fieldAt(x, z);
            if (f) {
              c.copy(FIELD_COLORS[f.kind][0]);
              c.offsetHSL(0, 0, (n - 0.5) * 0.04);
            }
            const p = pavedAt(x, z);
            if (p >= 0) c.copy(PAVED_COLORS[p]).offsetHSL(0, 0, (n - 0.5) * 0.03);
          }
        }
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
    }
    return colors;
  }

  _buildChunks(quality) {
    const { N } = this.data;
    const count = N / CHUNK_CELLS;
    const [, d1, d2] = quality.terrainLodDistances;
    // pas qui divisent 50 : 5 m, 10 m, 25 m (ou 10, 25, 50 m en qualité basse)
    const steps = quality.pixelRatio <= 1 ? [2, 5, 10] : [1, 2, 5];
    for (let cz = 0; cz < count; cz++) {
      for (let cx = 0; cx < count; cx++) {
        const lod = new THREE.LOD();
        lod.autoUpdate = true;
        const levels = [
          [steps[0], 0],
          [steps[1], d1],
          [steps[2], d2],
        ];
        for (const [step, dist] of levels) {
          const mesh = new THREE.Mesh(this._chunkGeometry(cx * CHUNK_CELLS, cz * CHUNK_CELLS, step), this.materials);
          mesh.receiveShadow = true;
          mesh.matrixAutoUpdate = false;
          lod.addLevel(mesh, dist, 40);
        }
        lod.matrixAutoUpdate = false;
        lod.updateMatrix();
        this.group.add(lod);
        this.chunks.push(lod);
      }
    }
  }

  /**
   * Géométrie d'un bloc. `step` : 1 = pleine résolution (5 m), 2 = 10 m, 4 = 20 m.
   * Les triangles suivent la diagonale (ix+1, iz) → (ix, iz+1), comme Rapier.
   */
  _chunkGeometry(ix0, iz0, step) {
    const { S, cell, half, heights } = this.data;
    const n = CHUNK_CELLS / step;
    const verts = (n + 1) * (n + 1);
    const skirt = 4 * (n + 1);
    const pos = new Float32Array((verts + skirt) * 3);
    const col = new Float32Array((verts + skirt) * 3);
    let v = 0;
    const put = (ix, iz, drop) => {
      const i = iz * S + ix;
      pos[v * 3] = -half + ix * cell;
      pos[v * 3 + 1] = (step >= 3 ? coarseHeight(this.data, ix, iz, step) : heights[i]) - drop;
      pos[v * 3 + 2] = -half + iz * cell;
      col[v * 3] = this.colors[i * 3];
      col[v * 3 + 1] = this.colors[i * 3 + 1];
      col[v * 3 + 2] = this.colors[i * 3 + 2];
      v++;
    };
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) put(ix0 + i * step, iz0 + j * step, 0);
    const index = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i; // (ix, iz)
        const b = a + 1; // (ix+1, iz)
        const c = a + (n + 1); // (ix, iz+1)
        const d = c + 1; // (ix+1, iz+1)
        index.push(a, c, b, b, c, d);
      }
    }
    // Jupes : bords dupliqués 8 m plus bas pour cacher les jointures entre niveaux de détail
    const edges = [
      Array.from({ length: n + 1 }, (_, i) => i), // bord nord
      Array.from({ length: n + 1 }, (_, i) => n * (n + 1) + i), // bord sud
      Array.from({ length: n + 1 }, (_, j) => j * (n + 1)), // bord ouest
      Array.from({ length: n + 1 }, (_, j) => j * (n + 1) + n), // bord est
    ];
    const mainCount = index.length;
    const coord = (k) => [Math.round((pos[k * 3] + half) / cell), Math.round((pos[k * 3 + 2] + half) / cell)];
    for (const edge of edges) {
      const start = v;
      for (const k of edge) {
        const [ix, iz] = coord(k);
        put(ix, iz, 8);
      }
      for (let k = 0; k < edge.length - 1; k++) {
        index.push(edge[k], edge[k + 1], start + k, edge[k + 1], start + k + 1, start + k);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(index);
    geo.addGroup(0, mainCount, 0); // relief
    geo.addGroup(mainCount, index.length - mainCount, 1); // jupes (double face)
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  /** Plan d'eau du lac, légèrement animé (vagues low-poly). */
  _buildWater() {
    const geo = new THREE.PlaneGeometry(640, 460, 48, 36);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: '#3f78b0',
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.86,
      flatShading: true,
      envMapIntensity: 1.1,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      mat.userData.shader = shader;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += sin(position.x * 0.09 + uTime * 0.9) * 0.18 + cos(position.z * 0.11 + uTime * 0.7) * 0.15;`,
      );
    };
    mat.customProgramCacheKey = () => 'neodrift-water';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(450, WORLD.waterLevel, 175);
    mesh.receiveShadow = true;
    mesh.name = 'lake';
    return mesh;
  }

  /** Ajoute le relief au monde physique. Renvoie le collider. */
  createCollider(RAPIER, world) {
    const { S, N, heights } = this.data;
    // Rapier attend les hauteurs en colonnes : index = iz + ix * S
    const hf = new Float32Array(S * S);
    for (let iz = 0; iz < S; iz++) for (let ix = 0; ix < S; ix++) hf[iz + ix * S] = heights[iz * S + ix];
    const desc = RAPIER.ColliderDesc.heightfield(N, N, hf, { x: WORLD.size, y: 1, z: WORLD.size })
      .setFriction(0.6)
      .setCollisionGroups(groups(GROUPS.TERRAIN, 0xffff));
    this.collider = world.createCollider(desc);
    // Murs invisibles en bordure (en plus des montagnes infranchissables)
    const h = WORLD.size / 2;
    for (const [x, z, sx, sz] of [[0, -h, h, 2], [0, h, h, 2], [-h, 0, 2, h], [h, 0, 2, h]]) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(sx, 400, sz).setTranslation(x, 200, z).setCollisionGroups(groups(GROUPS.OBSTACLE, 0xffff)));
    }
    return this.collider;
  }

  update(elapsed) {
    const s = this.water.material.userData.shader;
    if (s) s.uniforms.uTime.value = elapsed;
  }
}
