// Décor : arbres, rochers, buissons (InstancedMesh avec niveau de détail selon la distance),
// maisons colorées du village (fusionnées en un seul maillage), station-service, garage,
// lampadaires et cônes renversables (corps physiques dynamiques).
// Arbres, rochers, bâtiments, pompes et lampadaires sont des obstacles physiques fixes.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPropLayout, LANDMARKS } from './propLayout.js';
import { GROUPS, groups } from '../vehicle/CarPhysics.js';
import { createRng } from '../utils/math.js';
import { WORLD } from '../config/settings.js';

/** Peint une géométrie d'une couleur unie (attribut de couleur par sommet). */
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
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

function placed(geo, x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(sx, sy, sz),
  );
  geo.applyMatrix4(m);
  return geo;
}

/** Toit à deux pans (prisme). */
function gableRoof(w, d, h) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - 0.4, 0);
  shape.lineTo(0, h);
  shape.lineTo(w / 2 + 0.4, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d + 0.8, bevelEnabled: false });
  geo.translate(0, 0, -(d + 0.8) / 2);
  return geo;
}

/** Texture d'enseigne (texte blanc sur fond coloré). */
function signTexture(text, bg, fg = '#ffffff', w = 512, h = 128) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = `600 ${Math.round(h * 0.62)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + h * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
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
    this._buildVegetation();
    this._buildBuildings();
    this._buildStation();
    this._buildGarage();
    this._buildLamps();
    this._buildCones();
    this._lastRefresh = new THREE.Vector3(1e9, 0, 1e9);
    this._refreshTimer = 0;
  }

  // --- Végétation et rochers ---------------------------------------------------------------------

  _buildVegetation() {
    const trunk = '#6b4a35';
    // Sapin détaillé : tronc + trois cônes ; sapin lointain : un seul cône
    const pineNear = mergeGeometries([
      paint(placed(new THREE.CylinderGeometry(0.18, 0.26, 1.6, 5), 0, 0.8, 0), trunk),
      paint(placed(new THREE.ConeGeometry(1.7, 2.8, 7), 0, 2.6, 0), '#3f7a4c'),
      paint(placed(new THREE.ConeGeometry(1.35, 2.4, 7), 0, 3.9, 0), '#4b8a55'),
      paint(placed(new THREE.ConeGeometry(0.95, 2.0, 7), 0, 5.1, 0), '#5a9a5e'),
    ]);
    const pineFar = mergeGeometries([paint(placed(new THREE.ConeGeometry(1.6, 5.6, 5), 0, 3.1, 0), '#4b8a55')]);
    // Arbre rond : tronc + sphère facettée
    const roundNear = mergeGeometries([
      paint(placed(new THREE.CylinderGeometry(0.2, 0.3, 2.0, 5), 0, 1.0, 0), trunk),
      paint(placed(new THREE.IcosahedronGeometry(1.9, 1), 0, 3.4, 0, 0, 1, 0.9, 1), '#6BA368'),
      paint(placed(new THREE.IcosahedronGeometry(1.2, 0), 0.7, 4.4, 0.3), '#7fb36f'),
    ]);
    const roundFar = mergeGeometries([paint(placed(new THREE.IcosahedronGeometry(2.0, 0), 0, 3.2, 0), '#6BA368')]);
    const rock = paint(new THREE.DodecahedronGeometry(1, 0), '#8a8a90');
    const rockFar = paint(new THREE.OctahedronGeometry(1, 0), '#86868c');
    const bush = paint(placed(new THREE.IcosahedronGeometry(0.9, 0), 0, 0.45, 0, 0, 1, 0.7, 1), '#5e9a5b');

    const { trees, rocks, bushes } = this.layout;
    this.sets = [];
    const pines = trees.filter((t) => t.type === 'pine');
    const rounds = trees.filter((t) => t.type === 'round');
    this.sets.push(this._instancedSet(pines, pineNear, pineFar, (t, m) => m.compose(new THREE.Vector3(t.x, t.y - 0.2, t.z), quatY(t.rot), new THREE.Vector3(t.s, t.s * (0.9 + t.tint * 0.3), t.s)), tintFor(0.12)));
    this.sets.push(this._instancedSet(rounds, roundNear, roundFar, (t, m) => m.compose(new THREE.Vector3(t.x, t.y - 0.2, t.z), quatY(t.rot), new THREE.Vector3(t.s, t.s, t.s)), tintFor(0.16)));
    this.sets.push(
      this._instancedSet(rocks, rock, rockFar, (r, m) => {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.tilt * 0.6, r.rot, r.tilt * 0.3));
        return m.compose(new THREE.Vector3(r.x, r.y + r.s * 0.15, r.z), q, new THREE.Vector3(r.s, r.s * (0.55 + r.tilt * 0.35), r.s * 0.9));
      }, tintFor(0.1)),
    );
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
    return {
      items,
      matrices,
      colors,
      near: make(nearGeo, true),
      far: farGeo ? make(farGeo, false) : null,
      nearShare,
    };
  }

  /** Met à jour les instances visibles autour de la caméra (appelé régulièrement). */
  refresh(cameraPos, force = false) {
    const moved = Math.hypot(cameraPos.x - this._lastRefresh.x, cameraPos.z - this._lastRefresh.z);
    if (!force && moved < 18) return;
    this._lastRefresh.copy(cameraPos);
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
  }

  // --- Village ----------------------------------------------------------------------------------

  _buildBuildings() {
    const geos = [];
    const rng = createRng(WORLD.seed + 77);
    for (const b of this.layout.buildings) {
      if (b.type !== 'house') continue;
      const base = b.y - 0.6;
      const h = b.h + 0.6;
      geos.push(paint(placed(new THREE.BoxGeometry(b.w, h, b.d), b.x, base + h / 2, b.z), b.color));
      if (b.roof === 'gable') {
        geos.push(paint(placed(gableRoof(b.w, b.d, 2.2 + rng() * 1.2), b.x, base + h, b.z), b.roofColor));
      } else {
        geos.push(paint(placed(new THREE.BoxGeometry(b.w + 0.4, 0.45, b.d + 0.4), b.x, base + h + 0.2, b.z), b.roofColor));
      }
      // Fenêtres et porte sur les deux façades longues
      const floors = b.h > 7 ? 2 : 1;
      for (const side of [-1, 1]) {
        const zf = b.z + side * (b.d / 2 + 0.03);
        const cols = Math.max(2, Math.floor(b.w / 3.2));
        for (let f = 0; f < floors; f++) {
          for (let k = 0; k < cols; k++) {
            const x = b.x - b.w / 2 + ((k + 0.5) * b.w) / cols;
            const lit = rng() < 0.35;
            if (f === 0 && k === Math.floor(cols / 2)) {
              geos.push(paint(placed(new THREE.BoxGeometry(1.2, 2.2, 0.08), x, b.y + 1.1, zf), '#4a3a32'));
            } else {
              geos.push(paint(placed(new THREE.BoxGeometry(1.1, 1.2, 0.08), x, b.y + 1.9 + f * 3, zf), lit ? '#ffd48a' : '#2c3442'));
            }
          }
        }
      }
    }
    if (geos.length) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), this.vertexMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'village';
      this.group.add(mesh);
    }
  }

  _buildStation() {
    const st = LANDMARKS.station;
    const y = this.data.heightAt(st.x, st.z);
    this.stationY = y;
    const geos = [];
    const canopyH = 5.2;
    // Auvent sur quatre piliers
    geos.push(paint(placed(new THREE.BoxGeometry(st.canopyW, 0.7, st.canopyD), st.x, y + canopyH, st.z), '#EDE3D1'));
    geos.push(paint(placed(new THREE.BoxGeometry(st.canopyW + 0.1, 0.25, st.canopyD + 0.1), st.x, y + canopyH - 0.3, st.z), '#F26B3A'));
    this.stationPillars = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = st.x + sx * (st.canopyW / 2 - 1.2);
        const pz = st.z + sz * (st.canopyD / 2 - 1.2);
        geos.push(paint(placed(new THREE.BoxGeometry(0.5, canopyH, 0.5), px, y + canopyH / 2, pz), '#d8d2c6'));
        this.stationPillars.push({ x: px, z: pz, hx: 0.25, hz: 0.25, h: canopyH, y });
      }
    }
    // Pompes
    this.stationPumps = [];
    for (const sx of [-1, 1]) {
      const px = st.x + sx * 3;
      geos.push(paint(placed(new THREE.BoxGeometry(0.9, 1.7, 0.6), px, y + 0.85, st.z), '#F26B3A'));
      geos.push(paint(placed(new THREE.BoxGeometry(0.7, 0.4, 0.62), px, y + 1.35, st.z), '#f1ece2'));
      geos.push(paint(placed(new THREE.BoxGeometry(1.8, 0.2, 1.2), px, y + 0.1, st.z), '#9a948a'));
      this.stationPumps.push({ x: px, z: st.z, hx: 0.5, hz: 0.35, h: 1.7, y });
    }
    // Boutique (le corps est dans la liste des bâtiments)
    const shop = this.layout.buildings.find((b) => b.type === 'stationShop');
    geos.push(paint(placed(new THREE.BoxGeometry(shop.w, shop.h, shop.d), shop.x, shop.y + shop.h / 2 - 0.3, shop.z), shop.color));
    geos.push(paint(placed(new THREE.BoxGeometry(shop.w + 0.6, 0.5, shop.d + 0.6), shop.x, shop.y + shop.h, shop.z), shop.roofColor));
    geos.push(paint(placed(new THREE.BoxGeometry(5, 2.4, 0.08), shop.x, shop.y + 1.3, shop.z - shop.d / 2 - 0.04), '#ffd48a'));
    // Totem de prix
    const tx = st.x + 14;
    const tz = st.z - 9;
    geos.push(paint(placed(new THREE.BoxGeometry(0.5, 7, 0.5), tx, y + 3.5, tz), '#5a5a62'));
    const mesh = new THREE.Mesh(mergeGeometries(geos), this.vertexMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'station';
    this.group.add(mesh);
    // Éclairage de l'auvent (panneau lumineux sous le toit)
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(st.canopyW - 2, st.canopyD - 2), new THREE.MeshBasicMaterial({ color: '#fff3d6' }));
    glow.rotation.x = Math.PI / 2;
    glow.position.set(st.x, y + canopyH - 0.36, st.z);
    this.group.add(glow);
    // Enseignes
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), new THREE.MeshBasicMaterial({ map: signTexture('NEO', '#F26B3A', '#ffffff', 256, 256) }));
    sign.position.set(tx, y + 7.6, tz);
    sign.rotation.y = -Math.PI / 5;
    this.group.add(sign);
    const sign2 = sign.clone();
    sign2.rotation.y += Math.PI;
    this.group.add(sign2);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(st.canopyW, 0.7), new THREE.MeshBasicMaterial({ map: signTexture('STATION NEO', '#F26B3A', '#ffffff', 1024, 64) }));
    band.position.set(st.x, y + canopyH, st.z - st.canopyD / 2 - 0.03);
    band.rotation.y = Math.PI;
    this.group.add(band);
    const band2 = band.clone();
    band2.position.z = st.z + st.canopyD / 2 + 0.03;
    band2.rotation.y = 0;
    this.group.add(band2);
  }

  _buildGarage() {
    const g = LANDMARKS.garage;
    const b = this.layout.buildings.find((x) => x.type === 'garage');
    const y = b.y;
    const geos = [];
    geos.push(paint(placed(new THREE.BoxGeometry(g.w, g.h, g.d), g.x, y + g.h / 2 - 0.4, g.z), '#E9E4DA'));
    geos.push(paint(placed(new THREE.BoxGeometry(g.w + 0.8, 0.6, g.d + 0.8), g.x, y + g.h - 0.1, g.z), '#3F4A5A'));
    // Façade sud : deux grandes portes sombres et une bande orange
    const front = g.z + g.d / 2 + 0.05;
    for (const sx of [-1, 1]) geos.push(paint(placed(new THREE.BoxGeometry(8, 5, 0.1), g.x + sx * 5.5, y + 2.5, front), '#2a2c33'));
    geos.push(paint(placed(new THREE.BoxGeometry(g.w, 0.5, 0.12), g.x, y + 5.6, front + 0.01), '#F26B3A'));
    const mesh = new THREE.Mesh(mergeGeometries(geos), this.vertexMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'garage';
    this.group.add(mesh);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), new THREE.MeshBasicMaterial({ map: signTexture('GARAGE', '#111111', '#F26B3A', 768, 120) }));
    sign.position.set(g.x, y + 7.1, front + 0.08);
    this.group.add(sign);
    // Marquage au sol de l'entrée du garage
    const pad = LANDMARKS.garagePad;
    const ring = new THREE.Mesh(new THREE.RingGeometry(pad.r - 0.5, pad.r, 40), new THREE.MeshBasicMaterial({ color: '#F26B3A', transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -3 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pad.x, this.data.heightAt(pad.x, pad.z) + 0.08, pad.z);
    ring.name = 'garagePad';
    this.group.add(ring);
    this.garagePadMesh = ring;
  }

  _buildLamps() {
    // Lampadaires le long de la rue principale et de la route de la station
    this.lamps = [];
    for (const road of this.data.roads) {
      if (!['rue-principale', 'route-est', 'rue-centre'].includes(road.id)) continue;
      const hw = road.width / 2 + 1.6;
      for (let i = 6; i < road.xs.length - 6; i += 15) {
        const j = Math.min(road.xs.length - 1, i + 1);
        let dx = road.xs[j] - road.xs[i];
        let dz = road.zs[j] - road.zs[i];
        const l = Math.hypot(dx, dz) || 1;
        dx /= l;
        dz /= l;
        const side = (i / 15) % 2 === 0 ? 1 : -1;
        const x = road.xs[i] - dz * hw * side;
        const z = road.zs[i] + dx * hw * side;
        const hit = this.layout.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.6);
        if (!hit) this.lamps.push({ x, z, y: this.data.heightAt(x, z), side, dx, dz });
      }
    }
    const pole = new THREE.InstancedMesh(paint(placed(new THREE.CylinderGeometry(0.09, 0.12, 5.4, 6), 0, 2.7, 0), '#3d3f46'), this.vertexMat, this.lamps.length);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), new THREE.MeshBasicMaterial({ color: '#ffe2a8' }), this.lamps.length);
    const m = new THREE.Matrix4();
    this.lamps.forEach((p, i) => {
      m.makeTranslation(p.x, p.y, p.z);
      pole.setMatrixAt(i, m);
      m.makeTranslation(p.x, p.y + 5.4, p.z);
      head.setMatrixAt(i, m);
    });
    pole.castShadow = true;
    pole.computeBoundingSphere();
    head.computeBoundingSphere();
    this.group.add(pole, head);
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
      add(RAPIER.ColliderDesc.cylinder(2.5, 0.42 * t.s).setTranslation(t.x, t.y + 2.2, t.z));
    }
    for (const r of this.layout.rocks) {
      add(RAPIER.ColliderDesc.ball(0.78 * r.s).setTranslation(r.x, r.y + r.s * 0.05, r.z));
    }
    for (const b of this.layout.buildings) {
      const h = b.type === 'garage' ? LANDMARKS.garage.h : b.h;
      add(RAPIER.ColliderDesc.cuboid(b.w / 2, h / 2 + 1, b.d / 2).setTranslation(b.x, b.y + h / 2 - 0.6, b.z));
    }
    for (const p of [...this.stationPillars, ...this.stationPumps]) {
      add(RAPIER.ColliderDesc.cuboid(p.hx, p.h / 2, p.hz).setTranslation(p.x, p.y + p.h / 2, p.z));
    }
    for (const l of this.lamps) add(RAPIER.ColliderDesc.cylinder(2.7, 0.14).setTranslation(l.x, l.y + 2.7, l.z));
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
  }

  /** Change le préréglage de qualité (distances d'affichage). */
  setQuality(quality, cameraPos) {
    this.quality = quality;
    this.refresh(cameraPos, true);
  }
}

function quatY(a) {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
}

/** Variation de teinte (multiplicative) propre à chaque instance. */
function tintFor(amount) {
  return (it, c) => {
    const k = 1 - amount + (it.tint ?? (Math.abs(Math.sin(it.x * 12.9 + it.z * 78.2)) % 1)) * amount * 2;
    c.setRGB(k, k * (0.98 + 0.04 * ((it.x * 0.37) % 1)), k);
  };
}
