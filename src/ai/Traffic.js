// Circulation : des voitures civiles roulent sur toutes les routes, sur la voie de droite.
// Chaque conducteur suit sa voie (poursuite d'un point devant lui), règle sa vitesse sur la route,
// les virages et la voiture qui le précède (modèle de conducteur « IDM »), et choisit sa route aux
// embranchements. Percuté, il s'arrête quelques secondes, feux de détresse allumés, puis repart.
// Les voitures loin du joueur et hors de vue sont replacées plus près : la circulation l'entoure.

import * as THREE from 'three';
import { AICar } from './AICar.js';
import { CARS } from '../config/cars.js';

const PAINTS = ['p-blanc', 'p-nuit', 'p-bleu', 'p-rouge', 'p-mat', 'p-vert', 'p-jaune', 'p-rose', 'p-blanc', 'p-nuit', 'p-mat'];
const CIVIL_STATS = { speed: 5, accel: 4, grip: 7, drift: 1 };

const IDM = { a: 2.6, b: 4.5, T: 1.3, s0: 3.5 };
const SPAWN_MIN = 60;
const SPAWN_MAX = 260;
const RECYCLE = 320;

const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _lp = {};

export class Traffic {
  constructor(game, net, count) {
    this.game = game;
    this.net = net;
    this.cars = [];
    for (let i = 0; i < count; i++) {
      const def = CARS[i % CARS.length];
      const look = { paint: PAINTS[(i * 7) % PAINTS.length] };
      const c = new AICar(game, def, CIVIL_STATS, look);
      c.kind = 'traffic';
      c.temper = 0.85 + ((i * 37) % 10) / 40; // certains roulent un peu plus vite que d'autres
      this.cars.push(c);
    }
    this.timer = 0;
    this.enabled = true;
  }

  /** Les voitures (actives) que les conducteurs doivent voir devant eux. */
  get active() {
    return this.cars.filter((c) => c.active);
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) for (const c of this.cars) c.despawn();
  }

  /** Un point est-il à l'écran (avec une marge) ? */
  _visible(x, y, z) {
    const cam = this.game.camera;
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m);
    _v.set(x, y + 1, z);
    return _frustum.containsPoint(_v) && cam.position.distanceTo(_v) < 420;
  }

  /** Trouve une place libre sur une voie, à bonne distance du joueur et hors de vue. */
  findSpot(near, minD, maxD, others, tries = 30, preferBehind = null) {
    let fallback = null;
    for (let k = 0; k < tries; k++) {
      const pick = this.net.randomLane();
      const p = this.net.lanePoint(pick.road, pick.dir, pick.s, {});
      const d = Math.hypot(p.x - near.x, p.z - near.z);
      if (d < minD || d > maxD) continue;
      if (others.some((o) => o.active && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 28)) continue;
      if (this._visible(p.x, p.y, p.z)) continue;
      if (preferBehind && (p.x - near.x) * preferBehind.x + (p.z - near.z) * preferBehind.z > 0) {
        fallback ??= { ...pick, p };
        continue;
      }
      return { ...pick, p };
    }
    return fallback;
  }

  _spawn(c) {
    const g = this.game;
    const spot = this.findSpot(g.carPhysics.currPos, SPAWN_MIN, SPAWN_MAX, this.cars);
    if (!spot) return false;
    const { road, dir, s, p } = spot;
    const speed = road.cruise * c.temper * 0.8;
    c.spawn(p.x, p.y, p.z, p.dx, p.dz, speed);
    c.road = road;
    c.dir = dir;
    c.s = s;
    c.plan = null;
    c.seen = new Set();
    c.crashed = 0;
    c.parked = 0;
    return true;
  }

  /** Pas fixe : décisions des conducteurs, avant le pas de physique. */
  fixedUpdate(dt, vehicles) {
    if (!this.enabled) return;
    const g = this.game;
    const player = g.carPhysics.currPos;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.4;
      // recyclage : trop loin, coincée ou à l'eau, et hors de vue
      for (const c of this.cars) {
        if (c.active) {
          const p = c.pos;
          const far = Math.hypot(p.x - player.x, p.z - player.z) > RECYCLE;
          const lost = c.stuck > 10 || g.world.isInWater(p) || g.world.isOutOfWorld(p);
          if ((far || lost) && !this._visible(p.x, p.y, p.z)) c.despawn();
          else if (g.world.isInWater(p) || g.world.isOutOfWorld(p)) c.despawn();
        }
      }
      // une seule apparition par passage, pour étaler le coût
      const idle = this.cars.find((c) => !c.active);
      if (idle) this._spawn(idle);
    }
    for (const c of this.cars) {
      if (!c.active) continue;
      this._drive(c, dt, vehicles);
      c.step(dt);
    }
  }

  afterStep() {
    for (const c of this.cars) c.afterStep();
  }

  render(alpha, dt) {
    const t = this.game.elapsed;
    for (const c of this.cars) {
      if (!c.active) continue;
      c.render(alpha, dt, this.game.camera.position);
      // feux de détresse après un choc
      if (c.crashed > 0) c.view.model.tailMat.emissiveIntensity = Math.sin(t * 9) > 0 ? 5 : 0.4;
    }
  }

  /** Le joueur (ou la police) a percuté cette voiture. */
  hit(c, strength) {
    if (strength > 4) c.crashed = 3 + Math.min(5, strength * 0.25);
  }

  _drive(c, dt, vehicles) {
    const net = this.net;
    const ph = c.physics;
    const pos = ph.currPos;
    const speed = ph.speed;
    const input = c.input;
    input.handbrake = false;
    input.nitro = false;

    // coincée (mur, arbre) : compteur pour le recyclage
    if (speed < 0.6 && input.throttle > 0.2) c.stuck += dt;
    else c.stuck = Math.max(0, c.stuck - dt);

    if (c.crashed > 0) {
      c.crashed -= dt;
      input.throttle = 0;
      input.brake = ph.forwardSpeed > 1 ? 1 : 0; // à l'arrêt, le frein passerait en marche arrière
      input.handbrake = true;
      input.steer = 0;
      return;
    }

    // position sur la route
    const pr = net.project(c.road, pos.x, pos.z, c.s);
    c.s = pr.s;
    const end = net.end(c.road);

    // changement de route une fois le point de bascule passé
    if (c.plan && c.dir * (c.s - c.plan.at) >= 0) {
      const pl = c.plan;
      if (pl.uturn) {
        c.dir = -c.dir;
      } else {
        c.road = pl.road;
        c.dir = pl.dir;
        c.s = pl.s;
      }
      c.plan = null;
    }

    // décisions : bout de route, embranchements
    if (!c.plan) {
      if (!c.road.closed) {
        const toEnd = c.dir > 0 ? end - c.s : c.s;
        if (toEnd < 40) {
          const exits = net.exitsAtEnd(c.road, c.dir);
          const at = c.dir > 0 ? end : 0;
          c.plan = exits.length ? { ...exits[Math.floor(Math.random() * exits.length)], at } : { uturn: true, at: c.s + c.dir * Math.max(0, toEnd - 8) };
        }
      }
      if (!c.plan) {
        for (const b of net.branchesBetween(c.road, c.dir, c.s, c.s + c.dir * 40)) {
          if (c.seen.has(b.link)) continue;
          c.seen.add(b.link);
          if (Math.random() < 0.35) {
            c.plan = { road: b.road, dir: b.dir, s: b.s, at: b.at };
            break;
          }
        }
        if (c.seen.size > 12) c.seen.clear();
      }
    }

    // point visé sur la voie
    const L = Math.max(7, Math.min(22, 5 + speed * 0.55));
    const sA = c.s + c.dir * L;
    let target;
    if (c.plan && !c.plan.uturn && c.dir * (sA - c.plan.at) > 0) {
      const rem = c.dir * (sA - c.plan.at);
      target = net.lanePoint(c.plan.road, c.plan.dir, c.plan.s + c.plan.dir * rem, _lp);
    } else if (c.plan?.uturn && c.dir * (sA - c.plan.at) > 0) {
      target = net.lanePoint(c.road, -c.dir, c.plan.at - c.dir * 6, _lp);
    } else {
      target = net.lanePoint(c.road, c.dir, sA, _lp);
    }
    const angle = c.steerTo(target.x, target.z, 1.6);

    // vitesse voulue : route, virages, carrefours
    let v0 = c.road.cruise * c.temper;
    const a0 = net.at(c.road, c.s);
    const a1 = net.at(c.road, c.s + c.dir * 28);
    const turn = Math.abs(Math.atan2(a0.dx * a1.dz - a0.dz * a1.dx, a0.dx * a1.dx + a0.dz * a1.dz));
    if (turn > 0.05) v0 = Math.min(v0, Math.sqrt(4.5 * (28 / turn)));
    if (c.plan && Math.abs(c.plan.at - c.s) < 35) v0 = Math.min(v0, c.plan.uturn ? 4 : 8);
    if (Math.abs(angle) > 0.6) v0 = Math.min(v0, 6);
    if (pr.dist > 8) v0 = Math.min(v0, 8); // revient doucement sur la route

    // véhicule devant (circulation, police, joueur)
    const f = c.heading();
    let gap = Infinity;
    let dv = 0;
    for (const o of vehicles) {
      if (o.ref === c) continue;
      const rx = o.x - pos.x;
      const rz = o.z - pos.z;
      const lon = rx * f.x + rz * f.z;
      if (lon <= 0 || lon > 55) continue;
      const lat = rx * -f.z + rz * f.x;
      if (Math.abs(lat) > 2.3 + lon * 0.04) continue;
      const g = lon - 4.6;
      if (g < gap) {
        gap = g;
        dv = speed - (o.vx * f.x + o.vz * f.z);
      }
    }
    const v = Math.max(0, ph.forwardSpeed);
    let acc = IDM.a * (1 - Math.pow(v / Math.max(1, v0), 4));
    if (gap < Infinity) {
      const sStar = IDM.s0 + v * IDM.T + (v * dv) / (2 * Math.sqrt(IDM.a * IDM.b));
      acc -= IDM.a * Math.pow(Math.max(0, sStar) / Math.max(0.5, gap), 2);
    }
    if (acc >= 0) {
      input.throttle = Math.min(1, acc / IDM.a + 0.1);
      input.brake = 0;
    } else {
      input.throttle = 0;
      input.brake = v > 0.8 ? Math.min(1, -acc / IDM.b) : 0;
      input.handbrake = v <= 0.8;
    }
  }
}
