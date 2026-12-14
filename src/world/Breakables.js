// Petits objets cassables : lampadaires, clôtures, barrières, poubelles, bancs, panneaux, pneus,
// tonneaux, bottes de foin, jeunes arbres…
// - Intacts, ce sont des obstacles fixes (on s'y arrête si on les touche doucement), dessinés en
//   InstancedMesh (un par modèle et variante de couleur), seulement autour de la caméra.
// - Quand la voiture arrive dessus assez vite, l'obstacle fixe est retiré juste avant le contact
//   et remplacé par un corps physique dynamique : l'objet est arraché, projeté et tombe au sol.
//   La voiture perd un peu de vitesse selon la masse de l'objet. Les lampadaires s'éteignent.
// - Un objet cassé réapparaît intact après un moment, quand la voiture est loin.

import * as THREE from 'three';
import { KIT_SPECS, BREAKABLE, isBreakableTree } from './kitSpecs.js';
import { kitGeometry, placementMatrix } from './kit.js';
import { GROUPS, groups } from '../vehicle/CarPhysics.js';

const CELL = 16; // grille de recherche (m)
const RESPAWN_AFTER = 45; // s avant de pouvoir réapparaître
const RESPAWN_DISTANCE = 130; // m : la voiture doit être loin
const UP = new THREE.Vector3(0, 1, 0);

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export class Breakables {
  /** @param {import('./Props.js').Props} props */
  constructor(props, treeGeos) {
    this.props = props;
    this.group = props.group;
    this.items = [];
    this.groupsByKey = new Map(); // clé de rendu -> { solid, glow, items, intact }
    this.grid = new Map();
    this.broken = new Set();
    this.time = 0;
    this.world = null;
    this.RAPIER = null;

    for (const s of props.layout.structures) {
      const cfg = BREAKABLE[s.asset];
      if (!cfg) continue;
      const key = `${s.asset}|${JSON.stringify(s.colors || {})}`;
      this._add({ kind: 'structure', key, asset: s.asset, x: s.x, y: s.y, z: s.z, rot: s.rot, mass: cfg.mass, speed: cfg.speed, colors: s.colors, shapes: this._structureShapes(s.asset) });
    }
    for (const t of props.layout.trees) {
      if (!isBreakableTree(t)) continue;
      t.breakable = true;
      const sy = t.s * (0.9 + t.tint * 0.3);
      this._add({
        kind: 'tree',
        key: `tree|${t.type}`,
        tree: t,
        x: t.x,
        y: t.y,
        z: t.z,
        rot: t.rot,
        mass: 140 * t.s * t.s,
        speed: 5,
        scale: new THREE.Vector3(t.s, sy, t.s),
        shapes: [
          { type: 'cyl', x: 0, y: 1.4 * sy, z: 0, r: 0.25 * t.s, hh: 1.4 * sy, fixedR: (t.type === 'poplar' ? 0.32 : 0.42) * t.s },
          { type: 'ball', x: 0, y: 3.6 * sy, z: 0, r: 1.3 * t.s, light: true },
        ],
      });
    }
    this._buildMeshes(treeGeos);
  }

  _add(item) {
    item.broken = false;
    item.body = null;
    item.fixed = [];
    item.top = item.y + Math.max(...item.shapes.map((s) => s.y + (s.hh ?? s.hy ?? s.r)));
    // empreinte au sol (pour la détection) : boîtes et cercles en coordonnées du monde
    const c = Math.cos(item.rot);
    const sn = Math.sin(item.rot);
    item.foot = item.shapes
      .filter((s) => !s.light)
      .map((s) => ({
        type: s.type === 'box' ? 'box' : 'circle',
        x: item.x + s.x * c + s.z * sn,
        z: item.z - s.x * sn + s.z * c,
        hx: s.hx,
        hz: s.hz,
        r: s.fixedR ?? s.r,
        c,
        s: sn,
      }));
    this.items.push(item);
    const r = Math.max(...item.foot.map((f) => (f.type === 'box' ? Math.hypot(f.hx, f.hz) : f.r)), 0.5);
    const gx0 = Math.floor((item.x - r) / CELL);
    const gx1 = Math.floor((item.x + r) / CELL);
    const gz0 = Math.floor((item.z - r) / CELL);
    const gz1 = Math.floor((item.z + r) / CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const k = `${gx},${gz}`;
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(item);
      }
    }
  }

  /** Formes physiques locales d'un modèle (le bas des formes est ramené au niveau du sol). */
  _structureShapes(asset) {
    const spec = KIT_SPECS[asset];
    const floor = (spec.sink ?? 0) + 0.03;
    const out = [];
    for (const c of spec.col) {
      const half = c[0] === 'box' ? c[5] : c[5];
      const top = c[2] + half;
      const bottom = Math.max(c[2] - half, floor);
      const hy = (top - bottom) / 2;
      if (c[0] === 'box') out.push({ type: 'box', x: c[1], y: bottom + hy, z: c[3], hx: c[4], hy, hz: c[6] });
      else out.push({ type: 'cyl', x: c[1], y: bottom + hy, z: c[3], r: c[4], hh: hy });
    }
    if (!out.length) {
      // pas d'obstacle prévu (banc, poubelle…) : boîte englobante du modèle
      const geo = kitGeometry(asset)?.solid;
      let bb;
      if (geo) {
        geo.computeBoundingBox();
        bb = geo.boundingBox;
      } else {
        const [x0, x1, z0, z1] = spec.fp;
        bb = new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, 1, z1));
      }
      const bottom = Math.max(bb.min.y, floor);
      const hy = Math.max(0.1, (bb.max.y - bottom) / 2);
      out.push({ type: 'box', x: (bb.min.x + bb.max.x) / 2, y: bottom + hy, z: (bb.min.z + bb.max.z) / 2, hx: Math.max(0.08, (bb.max.x - bb.min.x) / 2), hy, hz: Math.max(0.08, (bb.max.z - bb.min.z) / 2) });
    }
    return out;
  }

  _buildMeshes(treeGeos) {
    const byKey = new Map();
    for (const it of this.items) {
      if (!byKey.has(it.key)) byKey.set(it.key, []);
      byKey.get(it.key).push(it);
    }
    for (const [key, items] of byKey) {
      const first = items[0];
      let solidGeo;
      let glowGeo = null;
      if (first.kind === 'tree') {
        solidGeo = treeGeos[first.tree.type];
      } else {
        const g = kitGeometry(first.asset, { colors: first.colors });
        solidGeo = g?.solid;
        glowGeo = g?.glow;
      }
      if (!solidGeo) continue;
      const make = (geo, mat, shadows) => {
        const mesh = new THREE.InstancedMesh(geo, mat, items.length);
        mesh.count = 0;
        mesh.castShadow = shadows;
        mesh.frustumCulled = false;
        mesh.name = `breakable-${key}`;
        this.group.add(mesh);
        return mesh;
      };
      const entry = {
        items,
        solid: make(solidGeo, this.props.vertexMat, true),
        glow: glowGeo ? make(glowGeo, this.props.glowMat, false) : null,
        intact: 0,
      };
      for (const it of items) it.render = entry;
      this.groupsByKey.set(key, entry);
    }
  }

  /** Matrice de rendu d'un objet (intact ou à la pose de son corps physique). */
  _matrix(it, out) {
    if (it.body) {
      const t = it.body.translation();
      const r = it.body.rotation();
      out.compose(_p.set(t.x, t.y, t.z), _q.set(r.x, r.y, r.z, r.w), _s.set(1, 1, 1));
    } else {
      placementMatrix(it.x, it.y, it.z, it.rot, 1, out);
    }
    if (it.kind === 'tree') out.multiply(_m2.makeTranslation(0, -0.2, 0)).multiply(_m2.makeScale(it.scale.x, it.scale.y, it.scale.z));
    return out;
  }

  /** Objets intacts autour de la caméra (appelé par Props.refresh). */
  refresh(cameraPos) {
    const d = this.props.quality.propNearDistance * 1.15;
    const d2 = d * d;
    for (const e of this.groupsByKey.values()) {
      let n = 0;
      for (const it of e.items) {
        if (it.broken) continue;
        if ((it.x - cameraPos.x) ** 2 + (it.z - cameraPos.z) ** 2 > d2) continue;
        this._matrix(it, _m);
        e.solid.setMatrixAt(n, _m);
        if (e.glow) e.glow.setMatrixAt(n, _m);
        n++;
      }
      e.intact = n;
      e.solid.count = n;
      e.solid.instanceMatrix.needsUpdate = true;
      if (e.glow) {
        e.glow.count = n; // un objet cassé s'éteint
        e.glow.instanceMatrix.needsUpdate = true;
      }
    }
    this._dirty = true;
  }

  createColliders(RAPIER, world) {
    this.RAPIER = RAPIER;
    this.world = world;
    for (const it of this.items) this._createFixed(it);
  }

  _createFixed(it) {
    const R = this.RAPIER;
    const fixedGroups = groups(GROUPS.OBSTACLE, 0xffff);
    const c = Math.cos(it.rot);
    const s = Math.sin(it.rot);
    _q.setFromAxisAngle(UP, it.rot);
    it.fixed = [];
    for (const sh of it.shapes) {
      if (sh.light) continue;
      const wx = it.x + sh.x * c + sh.z * s;
      const wz = it.z - sh.x * s + sh.z * c;
      let desc;
      // l'obstacle fixe descend un peu sous le sol, comme les autres obstacles
      if (sh.type === 'box') desc = R.ColliderDesc.cuboid(sh.hx, sh.hy + 0.5, sh.hz).setTranslation(wx, it.y + sh.y - 0.5, wz);
      else desc = R.ColliderDesc.cylinder(sh.hh + 0.5, sh.fixedR ?? sh.r).setTranslation(wx, it.y + sh.y - 0.5, wz);
      desc.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setCollisionGroups(fixedGroups).setFriction(0.3).setRestitution(0.15);
      it.fixed.push(this.world.createCollider(desc));
    }
  }

  /**
   * Avant chaque pas de physique : la voiture va-t-elle toucher un objet assez vite pour le casser ?
   * @param {import('../core/Game.js').Game} game
   */
  fixedUpdate(dt, game) {
    const car = game.carPhysics;
    if (!car.body || !this.world) return;
    const v = car.body.linvel();
    const speed = Math.hypot(v.x, v.z);
    if (speed < 1) return;
    const pos = car.body.translation();
    const f = car.heading(this._fwd || (this._fwd = new THREE.Vector3()));
    const he = car.halfExtents;
    const radius = he.x + 0.1;
    const reach = Math.max(0, he.z - he.x);
    const seen = new Set();
    for (const ahead of [1, 2.2]) {
      const px = pos.x + v.x * dt * ahead;
      const pz = pos.z + v.z * dt * ahead;
      const gx0 = Math.floor((px - 4) / CELL);
      const gz0 = Math.floor((pz - 4) / CELL);
      for (let gx = gx0; gx <= Math.floor((px + 4) / CELL); gx++) {
        for (let gz = gz0; gz <= Math.floor((pz + 4) / CELL); gz++) {
          const list = this.grid.get(`${gx},${gz}`);
          if (!list) continue;
          for (const it of list) {
            if (it.broken || seen.has(it)) continue;
            if (speed < it.speed) continue; // trop lent : l'obstacle reste solide
            if (pos.y < it.y - 2 || pos.y > it.top + 1.2) continue;
            for (const k of [-reach, 0, reach]) {
              if (this._circleHits(it, px + f.x * k, pz + f.z * k, radius)) {
                seen.add(it);
                this._break(it, v, speed, game);
                break;
              }
            }
          }
        }
      }
    }
  }

  _circleHits(it, x, z, r) {
    for (const fp of it.foot) {
      if (fp.type === 'circle') {
        if ((x - fp.x) ** 2 + (z - fp.z) ** 2 < (r + fp.r) ** 2) return true;
      } else {
        // centre du cercle dans le repère de la boîte
        const dx = x - fp.x;
        const dz = z - fp.z;
        const lx = dx * fp.c - dz * fp.s;
        const lz = dx * fp.s + dz * fp.c;
        const cx = Math.max(-fp.hx, Math.min(fp.hx, lx));
        const cz = Math.max(-fp.hz, Math.min(fp.hz, lz));
        if ((lx - cx) ** 2 + (lz - cz) ** 2 < r * r) return true;
      }
    }
    return false;
  }

  _break(it, v, speed, game) {
    const R = this.RAPIER;
    const world = this.world;
    for (const c of it.fixed) world.removeCollider(c, false);
    it.fixed = [];
    _q.setFromAxisAngle(UP, it.rot);
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(it.x, it.y, it.z)
        .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
        .setLinearDamping(0.2)
        .setAngularDamping(0.5)
        .setCcdEnabled(true),
    );
    // la voiture ne touche pas l'objet pendant qu'il s'envole (sinon il retombe sur elle et la bloque)
    const debrisGroups = groups(GROUPS.CONE, GROUPS.TERRAIN | GROUPS.ROAD | GROUPS.CONE | GROUPS.OBSTACLE);
    it.colliders = [];
    const heavy = it.shapes.filter((s) => !s.light).length;
    for (const sh of it.shapes) {
      const m = sh.light ? it.mass * 0.25 : it.mass / heavy;
      let desc;
      if (sh.type === 'box') desc = R.ColliderDesc.cuboid(sh.hx, sh.hy, sh.hz);
      else if (sh.type === 'ball') desc = R.ColliderDesc.ball(sh.r);
      else desc = R.ColliderDesc.cylinder(sh.hh, sh.r);
      desc.setTranslation(sh.x, sh.y, sh.z).setMass(m).setFriction(0.7).setRestitution(0.2).setCollisionGroups(debrisGroups);
      it.colliders.push(world.createCollider(desc, body));
    }
    // projeté dans le sens de la voiture, un peu plus vite qu'elle, et basculé vers l'avant
    const side = (Math.random() - 0.5) * 0.5;
    const dx = v.x / speed;
    const dz = v.z / speed;
    const fly = 1.12 + Math.random() * 0.12;
    body.setLinvel({ x: (v.x - v.z * side) * fly, y: 1.2 + speed * 0.07, z: (v.z + v.x * side) * fly }, true);
    const tall = it.top - it.y > 2.5;
    const w = Math.min(tall ? 4.5 : 7, speed * (tall ? 0.3 : 0.45));
    body.setAngvel({ x: dz * w, y: (Math.random() - 0.5) * 3, z: -dx * w }, true);
    it.carSolid = false;
    it.body = body;
    it.broken = true;
    it.brokenAt = this.time;
    this.broken.add(it);

    // la voiture perd un peu de vitesse selon la masse arrachée
    const car = game.carPhysics;
    const slow = Math.min(0.3, (it.mass / car.mass) * 1.4);
    const cv = car.body.linvel();
    car.body.setLinvel({ x: cv.x * (1 - slow), y: cv.y, z: cv.z * (1 - slow) }, true);

    const intensity = Math.min(1, it.mass / 120 + speed / 60);
    game.audio.play('crash', { volume: 0.18 + intensity * 0.35, rate: 1.1 + Math.random() * 0.25 });
    if (it.kind !== 'tree' && it.asset !== 'haybale') game.effects.sparks(car.currPos, intensity * 0.4);
    game.cameraRig.addTrauma(0.06 + intensity * 0.18);
    game.input.rumble(90, 0.35 * intensity, 0.2);

    if (it.kind === 'tree') {
      it.tree.broken = true;
      this.props.refresh(game.camera?.position ?? car.currPos, true);
    } else {
      this.refresh(game.camera?.position ?? car.currPos);
    }
  }

  _restore(it) {
    if (it.body) this.world.removeRigidBody(it.body);
    it.body = null;
    it.broken = false;
    this.broken.delete(it);
    if (it.kind === 'tree') it.tree.broken = false;
    this._createFixed(it);
  }

  /** Remet tout en place (nouvelle course, réinitialisation). */
  reset(cameraPos) {
    if (!this.broken.size) return;
    for (const it of [...this.broken]) this._restore(it);
    this.props.refresh(cameraPos, true);
  }

  /** À chaque image : objets cassés à leur pose physique, réapparition hors de vue. */
  update(dt, cameraPos) {
    this.time += dt;
    if (!this.broken.size) return;
    let restored = false;
    const solidGroups = groups(GROUPS.CONE, GROUPS.TERRAIN | GROUPS.ROAD | GROUPS.CAR | GROUPS.CONE | GROUPS.OBSTACLE);
    for (const it of this.broken) {
      if (!it.carSolid && this.time - it.brokenAt > 0.9) {
        // retombé : la voiture peut de nouveau le pousser
        for (const c of it.colliders) c.setCollisionGroups(solidGroups);
        it.carSolid = true;
      }
      const t = it.body.translation();
      const far = (it.x - cameraPos.x) ** 2 + (it.z - cameraPos.z) ** 2 > RESPAWN_DISTANCE ** 2 && (t.x - cameraPos.x) ** 2 + (t.z - cameraPos.z) ** 2 > RESPAWN_DISTANCE ** 2;
      if ((this.time - it.brokenAt > RESPAWN_AFTER && far) || t.y < -100) {
        this._restore(it);
        restored = true;
      }
    }
    if (restored) {
      this.props.refresh(cameraPos, true);
      return;
    }
    // objets cassés dessinés après les intacts, dans le même InstancedMesh
    const counts = new Map();
    for (const it of this.broken) {
      const e = it.render;
      if (!e) continue;
      const n = counts.get(e) ?? e.intact;
      this._matrix(it, _m);
      e.solid.setMatrixAt(n, _m);
      counts.set(e, n + 1);
    }
    for (const [e, n] of counts) {
      e.solid.count = n;
      e.solid.instanceMatrix.needsUpdate = true;
    }
  }
}
