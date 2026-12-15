// Piétons : ils marchent sur les trottoirs des rues (village, zone industrielle), font parfois
// demi-tour, et s'écartent d'un bond quand une voiture fonce sur eux (pas toujours à temps).
// Renversés, ils sont projetés, restent au sol un instant, se relèvent et s'enfuient en courant.
// Rendu : un InstancedMesh par partie du corps (tronc, tête, cheveux, bras, jambes) : 6 appels de
// dessin pour tous les piétons, animés par des matrices calculées à chaque image.

import * as THREE from 'three';
import { pointAt } from '../world/roadData.js';

const SKIN = ['#F1C9A5', '#E0AC83', '#C68B5E', '#8D5A3B', '#5C3A24', '#F5D6BC'];
const HAIR = ['#2B1E16', '#4A3020', '#8A5A2B', '#D6B26E', '#1A1A1A', '#9A9A9A', '#B5462E'];
const TOPS = ['#3D78C2', '#C2412F', '#6BA368', '#F5D94A', '#EDEAE4', '#2A2C30', '#F26B3A', '#8E6BB8', '#4FB3B0', '#D97BA0'];
const BOTTOMS = ['#2A3550', '#3B3B42', '#5B4A3A', '#1F1F24', '#6B7A8F', '#8A7A5A'];

const WALK = 1.35;
const RUN = 4.6;
const SIDEWALK = 1.5; // m entre le bord de la chaussée et le milieu du trottoir

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _root = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function pick(list, i) {
  return list[i % list.length];
}

export class Pedestrians {
  constructor(game, count) {
    this.game = game;
    const data = game.world.data;
    this.data = data;
    // trottoirs : les deux côtés de chaque rue
    this.paths = [];
    for (const r of data.roads) {
      if (r.def.kind !== 'street') continue;
      for (const side of [-1, 1]) this.paths.push({ road: r, off: side * (r.width / 2 + SIDEWALK), len: r.s[r.s.length - 1] });
    }
    const total = this.paths.reduce((t, p) => t + p.len, 0);
    this.peds = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < count; i++) {
      let k = rnd() * total;
      let path = this.paths[0];
      for (const p of this.paths) {
        if (k < p.len) {
          path = p;
          break;
        }
        k -= p.len;
      }
      this.peds.push({
        path,
        s: Math.max(2, Math.min(path.len - 2, k)),
        dir: rnd() < 0.5 ? 1 : -1,
        speed: WALK * (0.8 + rnd() * 0.4),
        height: 0.92 + rnd() * 0.16,
        phase: rnd() * 10,
        state: 'walk',
        t: 0,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        yaw: 0,
        tilt: 0, // 0 debout, π/2 couché
        spin: 0,
        colors: [pick(TOPS, Math.floor(rnd() * 99)), pick(BOTTOMS, Math.floor(rnd() * 99)), pick(SKIN, Math.floor(rnd() * 99)), pick(HAIR, Math.floor(rnd() * 99))],
      });
      this._placeOnPath(this.peds[i]);
    }
    this._buildMeshes();
  }

  _buildMeshes() {
    const n = this.peds.length;
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    const box = new THREE.BoxGeometry(1, 1, 1);
    const mk = (count, name, geo = box) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.name = `pietons-${name}`;
      m.castShadow = true;
      m.frustumCulled = false; // les piétons sont répartis dans tout le village
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.game.scene.add(m);
      return m;
    };
    this.torso = mk(n, 'tronc');
    this.head = mk(n, 'tete', new THREE.IcosahedronGeometry(0.5, 0));
    this.hair = mk(n, 'cheveux');
    this.arms = mk(n * 2, 'bras');
    this.legs = mk(n * 2, 'jambes');
    this.peds.forEach((p, i) => {
      const [top, bottom, skin, hair] = p.colors;
      this.torso.setColorAt(i, _c.set(top));
      this.head.setColorAt(i, _c.set(skin));
      this.hair.setColorAt(i, _c.set(hair));
      this.arms.setColorAt(i * 2, _c.set(top));
      this.arms.setColorAt(i * 2 + 1, _c.set(top));
      this.legs.setColorAt(i * 2, _c.set(bottom));
      this.legs.setColorAt(i * 2 + 1, _c.set(bottom));
    });
    for (const m of [this.torso, this.head, this.hair, this.arms, this.legs]) m.instanceColor.needsUpdate = true;
  }

  _pathPoint(p, s) {
    const r = p.path.road;
    const q = pointAt(r, s);
    return { x: q.x - q.dz * p.path.off, z: q.z + q.dx * p.path.off, y: q.y + 0.16, dx: q.dx, dz: q.dz };
  }

  _placeOnPath(p) {
    const q = this._pathPoint(p, p.s);
    p.pos.set(q.x, q.y, q.z);
    p.yaw = Math.atan2(q.dx * p.dir, q.dz * p.dir);
  }

  /** Pas fixe : déplacements, esquives, chocs avec la voiture du joueur. */
  fixedUpdate(dt) {
    const g = this.game;
    const car = g.carPhysics;
    const cp = car.currPos;
    const lv = car.body.linvel();
    const f = car.heading();
    const he = car.halfExtents;
    const carSpeed = car.speed;
    for (const p of this.peds) {
      p.t += dt;
      const dx = p.pos.x - cp.x;
      const dz = p.pos.z - cp.z;
      const near = dx * dx + dz * dz < 900;

      if (p.state === 'walk' || p.state === 'flee') {
        // esquive : la voiture arrive droit dessus
        if (near && carSpeed > 6 && p.state === 'walk') {
          const rvx = lv.x;
          const rvz = lv.z;
          const t = (dx * rvx + dz * rvz) / (rvx * rvx + rvz * rvz || 1); // instant du point le plus proche
          if (t > 0 && t < 1.3) {
            const mx = dx - rvx * t;
            const mz = dz - rvz * t;
            if (mx * mx + mz * mz < 6.5 && !p.reacted) {
              p.reacted = true;
              // temps de réaction variable : certains n'ont pas le temps
              p.dodgeIn = 0.15 + Math.random() * 0.55;
              p.dodgeSide = mx * -rvz + mz * rvx > 0 ? 1 : -1;
            }
          }
        }
        if (p.dodgeIn !== undefined) {
          p.dodgeIn -= dt;
          if (p.dodgeIn <= 0) {
            const l = Math.hypot(lv.x, lv.z) || 1;
            const sx = (-lv.z / l) * p.dodgeSide;
            const sz = (lv.x / l) * p.dodgeSide;
            p.state = 'dodge';
            p.t = 0;
            p.vel.set(sx * 6.5, 2.6, sz * 6.5);
            p.yaw = Math.atan2(sx, sz);
            p.dodgeIn = undefined;
          }
        }
      }

      switch (p.state) {
        case 'walk': {
          p.s += p.dir * p.speed * dt;
          if (p.s < 1 || p.s > p.path.len - 1 || Math.random() < dt * 0.01) {
            p.dir = -p.dir;
            p.s = Math.max(1, Math.min(p.path.len - 1, p.s));
          }
          this._placeOnPath(p);
          if (!near) p.reacted = false;
          break;
        }
        case 'dodge': {
          // saut de côté en restant debout (seul un vrai choc fait tomber un piéton),
          // puis il s'enfuit en courant
          p.vel.y -= 9.8 * dt;
          p.pos.addScaledVector(p.vel, dt);
          const gy = this.data.heightAt(p.pos.x, p.pos.z) + 0.1;
          p.tilt = Math.min(0.3, p.t * 2) * (p.t < 0.35 ? 1 : Math.max(0, 1 - (p.t - 0.35) * 4));
          if (p.pos.y < gy) {
            p.pos.y = gy;
            p.vel.set(0, 0, 0);
            if (p.t > 0.4) {
              p.state = 'flee';
              p.t = 0;
              p.tilt = 0;
            }
          }
          break;
        }
        case 'flying': {
          p.vel.y -= 9.8 * dt;
          p.pos.addScaledVector(p.vel, dt);
          p.spin += p.spinRate * dt;
          const gy = this.data.heightAt(p.pos.x, p.pos.z) + 0.15;
          if (p.pos.y < gy) {
            p.pos.y = gy;
            if (p.vel.y < -3) {
              p.vel.y *= -0.3; // rebond
              p.vel.x *= 0.5;
              p.vel.z *= 0.5;
            } else this._toGround(p, 2.5 + Math.random() * 1.5);
          }
          break;
        }
        case 'down': {
          p.tilt = Math.PI / 2;
          if (p.t > p.downFor) {
            p.state = 'getup';
            p.t = 0;
          }
          break;
        }
        case 'getup': {
          p.tilt = (Math.PI / 2) * Math.max(0, 1 - p.t / 0.6);
          if (p.t > 0.6) {
            // s'enfuit loin de la voiture
            p.state = 'flee';
            p.t = 0;
            p.tilt = 0;
            const a = Math.atan2(p.pos.x - cp.x, p.pos.z - cp.z) + (Math.random() - 0.5) * 0.8;
            p.yaw = a;
          }
          break;
        }
        case 'flee': {
          p.pos.x += Math.sin(p.yaw) * RUN * dt;
          p.pos.z += Math.cos(p.yaw) * RUN * dt;
          p.pos.y = this.data.heightAt(p.pos.x, p.pos.z) + 0.1;
          if (p.t > 5) {
            p.state = 'return';
            p.t = 0;
          }
          break;
        }
        case 'return': {
          // retourne au trottoir (ou y réapparaît s'il est hors de vue)
          const q = this._pathPoint(p, p.s);
          const rx = q.x - p.pos.x;
          const rz = q.z - p.pos.z;
          const d = Math.hypot(rx, rz);
          if (d < 0.6 || p.t > 25) {
            p.state = 'walk';
            p.reacted = false;
            this._placeOnPath(p);
          } else {
            p.yaw = Math.atan2(rx, rz);
            p.pos.x += (rx / d) * WALK * 1.4 * dt;
            p.pos.z += (rz / d) * WALK * 1.4 * dt;
            p.pos.y = this.data.heightAt(p.pos.x, p.pos.z) + 0.1;
          }
          break;
        }
      }

      // choc avec la voiture du joueur
      if (near && carSpeed > 2.5 && p.state !== 'flying' && p.state !== 'down') {
        const lx = dx * -f.z + dz * f.x;
        const lz = dx * f.x + dz * f.z;
        const dy = p.pos.y - cp.y;
        // boîte de la voiture + le rayon du piéton : il ne tombe que s'il est vraiment touché
        if (Math.abs(lx) < he.x + 0.2 && Math.abs(lz) < he.z + 0.18 && dy > -1.2 && dy < 1.2) this._knock(p, lv, carSpeed);
      }
    }
  }

  _toGround(p, duration) {
    p.state = 'down';
    p.t = 0;
    p.downFor = duration;
    p.spin = 0;
    p.vel.set(0, 0, 0);
  }

  _knock(p, lv, speed) {
    const g = this.game;
    p.state = 'flying';
    p.t = 0;
    p.vel.set(lv.x * 0.75, 2.5 + speed * 0.14, lv.z * 0.75);
    p.yaw = Math.atan2(-lv.x, -lv.z); // dos à la voiture
    p.tilt = Math.PI / 2;
    p.spinRate = (Math.random() < 0.5 ? -1 : 1) * (4 + speed * 0.15);
    p.spin = 0;
    p.dodgeIn = undefined;
    g.audio.play('crash', { volume: 0.25 + Math.min(0.35, speed / 80), rate: 1.7 });
    g.cameraRig.addTrauma(0.12 + Math.min(0.2, speed / 150));
    g.input.rumble(150, 0.4, 0.3);
    // ralentit un peu la voiture
    g.carPhysics.body.setLinvel({ x: lv.x * 0.96, y: lv.y, z: lv.z * 0.96 }, true);
    g.onPedestrianHit?.(p);
  }

  /** Image : matrices des parties du corps. */
  render() {
    const t = this.game.elapsed;
    this.peds.forEach((p, i) => {
      const h = p.height;
      const moving = p.state === 'walk' || p.state === 'flee' || p.state === 'return';
      const rate = p.state === 'flee' ? 11 : 7;
      const swing = moving ? Math.sin((t + p.phase) * rate) * (p.state === 'flee' ? 0.9 : 0.5) : p.state === 'flying' ? Math.sin(t * 20) * 1.2 : 0;
      const bob = moving ? Math.abs(Math.cos((t + p.phase) * rate)) * 0.05 : 0;
      // repère du piéton : position, cap, bascule (couché / en vol)
      _e.set(p.tilt + p.spin, p.yaw, 0, 'YXZ');
      _q.setFromEuler(_e);
      _root.compose(_p.set(p.pos.x, p.pos.y + bob + Math.abs(Math.sin(p.tilt)) * 0.14, p.pos.z), _q, _s.set(h, h, h));
      const put = (mesh, idx, x, y, z, sx, sy, sz, rx = 0, pivotY = 0) => {
        // pièce pendue à une articulation (pivotY au-dessus de son centre) qui pivote de rx
        _m.makeTranslation(x, y + pivotY, z);
        if (rx) _m.multiply(_m2.makeRotationX(rx));
        _m.multiply(_m2.makeTranslation(0, -pivotY, 0));
        _m.multiply(_m2.makeScale(sx, sy, sz));
        _m.premultiply(_root);
        mesh.setMatrixAt(idx, _m);
      };
      put(this.torso, i, 0, 1.12, 0, 0.42, 0.62, 0.24);
      put(this.head, i, 0, 1.6, 0, 0.3, 0.32, 0.3);
      put(this.hair, i, 0, 1.73, -0.02, 0.3, 0.1, 0.31);
      put(this.arms, i * 2, -0.28, 1.13, 0, 0.12, 0.58, 0.13, swing, 0.27);
      put(this.arms, i * 2 + 1, 0.28, 1.13, 0, 0.12, 0.58, 0.13, -swing, 0.27);
      put(this.legs, i * 2, -0.11, 0.42, 0, 0.17, 0.82, 0.19, -swing, 0.4);
      put(this.legs, i * 2 + 1, 0.11, 0.42, 0, 0.17, 0.82, 0.19, swing, 0.4);
    });
    for (const m of [this.torso, this.head, this.hair, this.arms, this.legs]) m.instanceMatrix.needsUpdate = true;
  }

  setVisible(on) {
    for (const m of [this.torso, this.head, this.hair, this.arms, this.legs]) m.visible = on;
  }

  /** Remet tout le monde sur son trottoir (changement de mode, réapparition). */
  reset() {
    for (const p of this.peds) {
      p.state = 'walk';
      p.tilt = 0;
      p.spin = 0;
      p.reacted = false;
      p.dodgeIn = undefined;
      this._placeOnPath(p);
    }
  }
}
