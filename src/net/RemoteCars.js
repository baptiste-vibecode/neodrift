// Voitures des autres joueurs du salon : modèle, pseudo au-dessus, position lissée.
// Les positions arrivent environ 10 fois par seconde ; l'affichage a 120 ms de retard
// pour toujours interpoler entre deux positions reçues (mouvement fluide malgré le réseau).

import * as THREE from 'three';
import { CarView } from '../vehicle/Car.js';
import { getCar } from '../config/cars.js';

const DELAY_MS = 120;
const MAX_EXTRAPOLATE_MS = 250;
const STALE_MS = 15000; // plus de nouvelles depuis 15 s : voiture masquée

/** Étiquette du pseudo (texte blanc sur fond sombre), toujours face à la caméra. */
function nameTag(text) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = '600 44px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 40;
  canvas.width = w;
  canvas.height = 64;
  ctx.font = font;
  ctx.fillStyle = 'rgba(17,17,17,0.72)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 64, 10);
  ctx.fill();
  ctx.fillStyle = '#8FD3FF';
  ctx.fillRect(0, 58, w, 6);
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 20, 31);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set((w / 64) * 0.75, 0.75, 1);
  sprite.renderOrder = 10;
  return sprite;
}

class RemoteCar {
  constructor(scene, info) {
    this.scene = scene;
    this.id = info.id;
    this.snaps = []; // { t, p: Vector3, q: Quaternion, b }
    this.gates = 0;
    this.pos = null;
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this.view = null;
    this.tag = null;
    this.set(info);
  }

  /** Pseudo, voiture ou cosmétiques changés : reconstruit ce qui doit l'être. */
  set(info) {
    const lookKey = `${info.car}|${JSON.stringify(info.look || {})}`;
    if (lookKey !== this.lookKey) {
      this.lookKey = lookKey;
      const visible = this.view ? this.view.model.root.visible : false;
      this.view?.dispose();
      this.view = new CarView(this.scene, getCar(info.car), info.look || {});
      this.view.setShadowBlob(false);
      this.view.setVisible(visible);
    }
    if (info.pseudo !== this.pseudo) {
      this.pseudo = info.pseudo;
      if (this.tag) {
        this.scene.remove(this.tag);
        this.tag.material.map.dispose();
        this.tag.material.dispose();
      }
      this.tag = nameTag(info.pseudo);
      this.tag.visible = false;
      this.scene.add(this.tag);
    }
  }

  push(msg, now) {
    const s = { t: now, p: new THREE.Vector3(msg.p[0], msg.p[1], msg.p[2]), q: new THREE.Quaternion(msg.q[0], msg.q[1], msg.q[2], msg.q[3]).normalize(), b: msg.b };
    this.snaps.push(s);
    if (this.snaps.length > 12) this.snaps.shift();
    if (Number.isInteger(msg.g)) this.gates = msg.g;
    this.pos = s.p;
  }

  update(now) {
    const n = this.snaps.length;
    const visible = n > 0 && now - this.snaps[n - 1].t < STALE_MS;
    this.view.setVisible(visible);
    this.tag.visible = visible;
    if (!visible) return;
    const t = now - DELAY_MS;
    let a = this.snaps[0];
    let b = a;
    for (let i = n - 1; i >= 0; i--) {
      if (this.snaps[i].t <= t) {
        a = this.snaps[i];
        b = this.snaps[Math.min(i + 1, n - 1)];
        break;
      }
    }
    if (a === b) {
      // pas de position plus récente : on prolonge un peu le mouvement, puis on attend
      const prev = this.snaps[n - 2];
      a = this.snaps[n - 1];
      if (prev && a.t > prev.t && t > a.t) {
        const k = Math.min(t - a.t, MAX_EXTRAPOLATE_MS) / (a.t - prev.t);
        this._p.copy(a.p).sub(prev.p).multiplyScalar(k).add(a.p);
      } else this._p.copy(a.p);
      this._q.copy(a.q);
    } else {
      const k = Math.min(1, Math.max(0, (t - a.t) / Math.max(1, b.t - a.t)));
      this._p.copy(a.p).lerp(b.p, k);
      this._q.copy(a.q).slerp(b.q, k);
    }
    this.view.setPose(this._p, this._q);
    this.view.model.tailMat.emissiveIntensity = a.b ? 4.5 : 1.8;
    this.tag.position.set(this._p.x, this._p.y + 2.3, this._p.z);
  }

  dispose() {
    this.view.dispose();
    this.scene.remove(this.tag);
    this.tag.material.map.dispose();
    this.tag.material.dispose();
  }
}

export class RemoteCars {
  constructor(scene) {
    this.scene = scene;
    this.cars = new Map();
  }

  /** Aligne les voitures affichées sur la liste des autres joueurs. */
  sync(players) {
    const ids = new Set(players.map((p) => p.id));
    for (const [id, car] of this.cars) {
      if (!ids.has(id)) {
        car.dispose();
        this.cars.delete(id);
      }
    }
    for (const p of players) {
      const car = this.cars.get(p.id);
      if (car) car.set(p);
      else this.cars.set(p.id, new RemoteCar(this.scene, p));
    }
  }

  push(msg) {
    this.cars.get(msg.id)?.push(msg, performance.now());
  }

  update() {
    const now = performance.now();
    for (const car of this.cars.values()) car.update(now);
  }

  /** Positions pour la mini-carte. */
  positions() {
    const out = [];
    for (const car of this.cars.values()) if (car.view.model.root.visible) out.push(car.view.model.root.position);
    return out;
  }

  clear() {
    for (const car of this.cars.values()) car.dispose();
    this.cars.clear();
  }
}
