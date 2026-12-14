// Police et avis de recherche (étoiles).
// - Percuter un piéton ou une voiture de police fait monter le niveau de recherche (1 à 5 étoiles).
// - Une voiture de police par étoile prend le joueur en chasse : même physique que lui, gyrophares,
//   sirène deux tons, nitro pour revenir quand elle est distancée.
// - Hors de vue de toute voiture de police assez longtemps, les étoiles clignotent puis s'éteignent.
// - Arrêté (immobile, police au contact quelques secondes) : amende et fin de la poursuite.

import * as THREE from 'three';
import { AICar } from './AICar.js';
import { getCar } from '../config/cars.js';

const _lp = {};

const POLICE_CAR = 'titan';
const POLICE_STATS = { speed: 8, accel: 8, grip: 9, drift: 2 };
const SIGHT = 120; // m : distance à laquelle la police « voit » le joueur
const MAX_STARS = 5;

export class Police {
  constructor(game, traffic) {
    this.game = game;
    this.traffic = traffic; // pour trouver une place sur les routes
    this.stars = 0;
    this.lostTimer = 0; // temps passé hors de vue de la police
    this.searching = false;
    this.bustTimer = 0;
    this.cooldown = 0;
    this.cars = [];
    const def = getCar(POLICE_CAR);
    for (let i = 0; i < MAX_STARS; i++) {
      const c = new AICar(game, def, POLICE_STATS, { paint: 'p-blanc' });
      c.kind = 'police';
      c.lights = addLightBar(c.view);
      this.cars.push(c);
    }
    this.siren = null;
    this.listeners = new Set();
    this.enabled = true;
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  _emit() {
    for (const fn of this.listeners) fn(this.stars, this.searching);
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) this.clear();
  }

  /** Fin de poursuite : plus d'étoiles, la police s'en va. */
  clear() {
    this.stars = 0;
    this.searching = false;
    this.lostTimer = 0;
    for (const c of this.cars) c.despawn();
    this._emit();
  }

  /** Infraction : `amount` étoiles de plus (avec un court délai entre deux infractions). */
  crime(amount = 1, reason = '') {
    if (!this.enabled || this.cooldown > 0) return;
    this.cooldown = 1.2;
    const before = this.stars;
    this.stars = Math.min(MAX_STARS, this.stars + amount);
    this.lostTimer = 0;
    this.searching = false;
    if (this.stars !== before) {
      this.game.hud.wanted?.(this.stars, reason);
      this._emit();
    }
  }

  fixedUpdate(dt, vehicles) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!this.enabled) return;
    const g = this.game;
    const player = g.carPhysics;
    const pp = player.currPos;
    const pv = player.body.linvel();

    // voitures de police voulues
    const wanted = this.stars;
    let active = 0;
    let nearest = Infinity;
    for (const c of this.cars) {
      if (!c.active) continue;
      active++;
      const d = Math.hypot(c.pos.x - pp.x, c.pos.z - pp.z);
      nearest = Math.min(nearest, d);
      // trop loin, à l'eau ou coincée hors de vue : remise en jeu plus près
      const lost = d > 330 || g.world.isInWater(c.pos) || g.world.isOutOfWorld(c.pos) || c.blocked > 5;
      if ((lost || (!wanted && d > 90)) && !this.traffic._visible(c.pos.x, c.pos.y, c.pos.z)) {
        c.despawn();
        active--;
      }
    }
    if (active < wanted) {
      const idle = this.cars.find((c) => !c.active);
      const f = player.heading();
      const spot = idle && this.traffic.findSpot(pp, 90, 200, [...this.cars, ...this.traffic.cars], 40, f);
      if (spot) {
        // sens de la route qui rapproche du joueur
        const net = this.traffic.net;
        const ahead = (dir) => {
          const q = net.lanePoint(spot.road, dir, spot.s + dir * 60, _lp);
          return Math.hypot(q.x - pp.x, q.z - pp.z);
        };
        const dir = ahead(1) < ahead(-1) ? 1 : -1;
        const p = net.lanePoint(spot.road, dir, spot.s, {});
        idle.spawn(p.x, p.y, p.z, p.dx, p.dz, 14);
        Object.assign(idle, { road: spot.road, dir, s: spot.s, plan: null, seen: new Set(), stuck: 0, reverse: 0, blocked: 0, direct: 0, best: Infinity, bestT: 0 });
      }
    }

    // vu ou pas vu
    if (wanted) {
      if (nearest < SIGHT) {
        this.lostTimer = 0;
        if (this.searching) {
          this.searching = false;
          this._emit();
        }
      } else {
        this.lostTimer += dt;
        if (!this.searching && this.lostTimer > 2) {
          this.searching = true;
          this._emit();
        }
        if (this.lostTimer > 8 + this.stars * 3) {
          this.clear();
          g.hud.stunt?.('Police semée', '', 0, 'jump');
          g.audio.play('medal', { volume: 0.6 });
        }
      }
    }

    // conduite
    for (const c of this.cars) {
      if (!c.active) continue;
      if (wanted) this._chase(c, dt, pp, pv, player);
      else this._leave(c);
      c.step(dt);
    }

    // arrestation : le joueur ne bouge plus et une voiture de police est collée à lui
    if (wanted && player.speed < 1.5 && nearest < 10) {
      this.bustTimer += dt;
      if (this.bustTimer > 2.5) this._bust();
    } else this.bustTimer = Math.max(0, this.bustTimer - dt * 2);
  }

  afterStep() {
    for (const c of this.cars) c.afterStep();
  }

  _bust() {
    const g = this.game;
    const fine = Math.min(g.wallet.balance, 75 * this.stars);
    if (fine > 0) g.wallet.spend(fine, 'Amende');
    this.bustTimer = 0;
    this.clear();
    g.hud.stunt?.('Arrêté !', fine ? `Amende : ${fine} NeoCoins` : 'Pas d’amende cette fois', 0, 'fail');
    g.audio.play('crash', { volume: 0.5, rate: 0.6 });
  }

  /**
   * Loin du joueur, la police suit les routes en choisissant à chaque carrefour la branche qui
   * la rapproche ; près de lui (ou si la route ne la rapproche plus), elle fonce droit dessus.
   */
  _roadTarget(c, pp) {
    const net = this.traffic.net;
    const pos = c.pos;
    const pr = net.project(c.road, pos.x, pos.z, c.s);
    c.s = pr.s;
    if (pr.dist > 14) return null; // sortie de la route : poursuite directe
    const end = net.end(c.road);
    const score = (road, dir, s) => {
      const q = net.lanePoint(road, dir, s + dir * 70, _lp);
      return Math.hypot(q.x - pp.x, q.z - pp.z);
    };
    if (c.plan && c.dir * (c.s - c.plan.at) >= 0) {
      Object.assign(c, { road: c.plan.road, dir: c.plan.dir, s: c.plan.s, plan: null });
    }
    if (!c.plan) {
      const toEnd = c.road.closed ? Infinity : c.dir > 0 ? end - c.s : c.s;
      if (toEnd < 30) {
        const exits = net.exitsAtEnd(c.road, c.dir);
        if (!exits.length) return null;
        let best = exits[0];
        for (const e of exits) if (score(e.road, e.dir, e.s) < score(best.road, best.dir, best.s)) best = e;
        c.plan = { ...best, at: c.dir > 0 ? end : 0 };
      } else {
        const straight = score(c.road, c.dir, c.s + c.dir * 30);
        for (const b of net.branchesBetween(c.road, c.dir, c.s, c.s + c.dir * 30)) {
          if (c.seen.has(b.link)) continue;
          c.seen.add(b.link);
          if (score(b.road, b.dir, b.s) < straight - 20) {
            c.plan = { road: b.road, dir: b.dir, s: b.s, at: b.at };
            break;
          }
        }
        if (c.seen.size > 12) c.seen.clear();
      }
    }
    const L = Math.max(9, Math.min(28, 6 + c.physics.speed * 0.6));
    const sA = c.s + c.dir * L;
    if (c.plan && c.dir * (sA - c.plan.at) > 0) {
      const rem = c.dir * (sA - c.plan.at);
      return net.lanePoint(c.plan.road, c.plan.dir, c.plan.s + c.plan.dir * rem, _lp);
    }
    return net.lanePoint(c.road, c.dir, sA, _lp);
  }

  _chase(c, dt, pp, pv, player) {
    const input = c.input;
    const ph = c.physics;
    const p = c.pos;
    const d = Math.hypot(pp.x - p.x, pp.z - p.z);
    // progrès : si la distance ne baisse plus pendant un moment, change de méthode
    c.bestT += dt;
    if (d < c.best - 10) {
      c.best = d;
      c.bestT = 0;
    }
    if (c.bestT > 7) {
      c.direct = c.direct > 0 ? 0 : 8; // bascule route ↔ tout droit
      c.best = d;
      c.bestT = 0;
    }
    c.direct = Math.max(0, c.direct - dt);
    if (ph.speed < 2) c.blocked += dt;
    else c.blocked = Math.max(0, c.blocked - dt);
    // vise un peu devant le joueur, ou suit la route quand il est loin
    const lead = Math.min(1.1, d / 40);
    let tx = pp.x + pv.x * lead;
    let tz = pp.z + pv.z * lead;
    let onRoad = false;
    if (d > 80 && c.direct <= 0 && c.road) {
      const t = this._roadTarget(c, pp);
      if (t) {
        tx = t.x;
        tz = t.z;
        onRoad = true;
      }
    }
    input.handbrake = false;
    input.nitro = false;

    // coincée : marche arrière en braquant à l'opposé
    if (c.reverse > 0) {
      c.reverse -= dt;
      input.throttle = 0;
      input.brake = 1;
      input.steer = -c.reverseSteer;
      return;
    }
    if (ph.speed < 1.2 && c.age > 2 && d > 16) {
      c.stuck += dt;
      if (c.stuck > 1.2) {
        c.reverse = 1.3;
        c.reverseSteer = Math.sign(input.steer || 1);
        c.stuck = 0;
      }
    } else c.stuck = Math.max(0, c.stuck - dt * 0.5);

    const angle = c.steerTo(tx, tz, onRoad ? 1.7 : 2.2);
    const a = Math.abs(angle);
    const playerSpeed = Math.hypot(pv.x, pv.z);
    if (d < 14 && playerSpeed < 4) {
      // au contact : vient se coller au joueur pour l'arrêter
      input.throttle = d > 6 ? 0.45 : 0;
      input.brake = d <= 6 && ph.forwardSpeed > 1 ? 0.8 : 0;
    } else if (onRoad && a > 0.5 && ph.speed > 16) {
      input.throttle = 0.2;
      input.brake = 0.4;
    } else if (a > 1.1 && ph.speed > 14) {
      input.throttle = 0;
      input.brake = 0.7;
    } else {
      input.throttle = 1;
      input.brake = 0;
      // distancée : nitro dans les lignes droites
      input.nitro = d > 45 && a < 0.25;
    }
    // demi-tour serré au frein à main quand le joueur est derrière
    if (a > 1.9 && ph.speed > 6) input.handbrake = true;
  }

  _leave(c) {
    c.input.throttle = 0.4;
    c.input.brake = 0;
    c.input.steer = 0;
    c.input.nitro = false;
  }

  render(alpha, dt) {
    const t = this.game.elapsed;
    let nearest = Infinity;
    const cam = this.game.camera.position;
    for (const c of this.cars) {
      if (!c.active) continue;
      c.render(alpha, dt, this.game.camera.position);
      // gyrophares : bleu / rouge en alternance
      const on = this.stars > 0;
      const phase = Math.floor(t * 6) % 2;
      c.lights.blue.material.color.setScalar(0).setRGB(0.2, 0.45, 1).multiplyScalar(on && phase ? 4 : 0.25);
      c.lights.red.material.color.setRGB(1, 0.15, 0.15).multiplyScalar(on && !phase ? 4 : 0.25);
      if (on) nearest = Math.min(nearest, cam.distanceTo(c.pos));
    }
    this._siren(this.game.ui.blocking ? Infinity : nearest); // muette dans les menus
  }

  /** Sirène deux tons (« pin-pon »), plus forte quand la police est proche. */
  _siren(dist) {
    const audio = this.game.audio;
    if (!audio.ctx) return;
    if (!this.siren) {
      const ctx = audio.ctx;
      const osc = ctx.createOscillator();
      osc.type = 'square';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1500;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(audio.sfxBus);
      osc.start();
      this.siren = { osc, gain, t: 0 };
    }
    const s = this.siren;
    const ctx = audio.ctx;
    const vol = dist < Infinity ? 0.09 * Math.max(0, Math.min(1, 1 - (dist - 25) / 260)) : 0;
    s.gain.gain.setTargetAtTime(vol, ctx.currentTime, 0.15);
    const hi = Math.floor(ctx.currentTime / 0.55) % 2 === 0;
    s.osc.frequency.setTargetAtTime(hi ? 585 : 440, ctx.currentTime, 0.01);
  }

  /** Positions des voitures de police (mini-carte). */
  positions() {
    return this.cars.filter((c) => c.active).map((c) => ({ x: c.pos.x, z: c.pos.z }));
  }
}

/** Rampe de gyrophares sur le toit (un feu bleu, un feu rouge). */
function addLightBar(view) {
  const root = view.model.root;
  const body = root.children[0] || root;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body);
  const top = box.max.y - root.position.y;
  const w = (box.max.x - box.min.x) * 0.5;
  const base = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.08, 0.32), new THREE.MeshStandardMaterial({ color: '#202124', roughness: 0.6 }));
  base.position.set(0, top + 0.03, 0.15);
  const mk = (x) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w * 0.4, 0.14, 0.28), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
    m.position.set(x, top + 0.13, 0.15);
    return m;
  };
  const blue = mk(-w * 0.22);
  const red = mk(w * 0.22);
  body.add(base, blue, red);
  return { blue, red };
}
