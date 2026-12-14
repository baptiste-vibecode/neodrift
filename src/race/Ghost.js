// Fantôme du meilleur temps personnel.
// Enregistrement à 20 images/s : position au centimètre (entiers 32 bits) et orientation
// (quaternion en entiers 16 bits), encodés en base64 pour tenir dans le localStorage
// (environ 100 Ko pour 3 minutes). La relecture interpole entre deux images.

import * as THREE from 'three';
import { CarView } from '../vehicle/Car.js';
import { getCar } from '../config/cars.js';

const RATE = 20; // images par seconde
const FRAME_MS = 1000 / RATE;

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(str) {
  const s = atob(str);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

export class GhostRecorder {
  constructor() {
    this.reset();
  }

  reset() {
    this.pos = [];
    this.rot = [];
    this.nextT = 0;
  }

  /** À appeler à chaque pas de physique avec le temps de course (ms). */
  sample(timeMs, p, q) {
    if (timeMs < this.nextT) return;
    this.nextT += FRAME_MS;
    this.pos.push(Math.round(p.x * 100), Math.round(p.y * 100), Math.round(p.z * 100));
    this.rot.push(Math.round(q.x * 32767), Math.round(q.y * 32767), Math.round(q.z * 32767), Math.round(q.w * 32767));
  }

  /** Données compactes, prêtes à sauvegarder. */
  export(carId, look, timeMs) {
    const frames = this.pos.length / 3;
    const pos = new Int32Array(this.pos);
    const rot = new Int16Array(this.rot);
    return {
      v: 1,
      car: carId,
      look,
      timeMs,
      frames,
      pos: toBase64(new Uint8Array(pos.buffer)),
      rot: toBase64(new Uint8Array(rot.buffer)),
    };
  }
}

export class GhostPlayer {
  constructor(scene) {
    this.scene = scene;
    this.view = null;
    this.data = null;
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
  }

  /** Charge un fantôme sauvegardé (ou rien). */
  load(saved) {
    this.unload();
    if (!saved || saved.v !== 1 || !saved.frames) return false;
    try {
      this.pos = new Int32Array(fromBase64(saved.pos).buffer);
      this.rot = new Int16Array(fromBase64(saved.rot).buffer);
    } catch {
      return false;
    }
    if (this.pos.length < saved.frames * 3 || this.rot.length < saved.frames * 4) return false;
    this.data = saved;
    const car = getCar(saved.car);
    this.view = new CarView(this.scene, car, saved.look || {}, { ghost: true });
    this.view.setVisible(false);
    return true;
  }

  unload() {
    if (this.view) this.view.dispose();
    this.view = null;
    this.data = null;
  }

  get loaded() {
    return !!this.data;
  }

  /** Place le fantôme au temps de course `timeMs`. */
  update(timeMs, visible) {
    if (!this.view) return;
    const n = this.data.frames;
    const f = timeMs / FRAME_MS;
    if (!visible || f >= n - 1 || timeMs < 0) {
      // le fantôme reste visible à l'arrivée quelques instants, puis disparaît
      this.view.setVisible(visible && f < n + RATE && timeMs >= 0);
      if (f >= n - 1 && visible) this._frame(n - 1, 0);
      return;
    }
    const i = Math.floor(f);
    this._frame(i, f - i);
    this.view.setVisible(true);
  }

  _frame(i, t) {
    const P = this.pos;
    const R = this.rot;
    const j = Math.min(i + 1, this.data.frames - 1);
    this._p.set(
      (P[i * 3] + (P[j * 3] - P[i * 3]) * t) / 100,
      (P[i * 3 + 1] + (P[j * 3 + 1] - P[i * 3 + 1]) * t) / 100,
      (P[i * 3 + 2] + (P[j * 3 + 2] - P[i * 3 + 2]) * t) / 100,
    );
    this._q.set(R[i * 4], R[i * 4 + 1], R[i * 4 + 2], R[i * 4 + 3]).normalize();
    this._q2.set(R[j * 4], R[j * 4 + 1], R[j * 4 + 2], R[j * 4 + 3]).normalize();
    this._q.slerp(this._q2, t);
    this.view.setPose(this._p, this._q);
  }
}
