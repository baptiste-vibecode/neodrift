// Score de drift.
// - Pendant un drift, les points montent selon la durée, l'angle et la vitesse.
// - Enchaîner les drifts (moins de 1,8 s entre deux) augmente le multiplicateur de combo (×1 à ×8).
// - Quand le combo se termine, ses points sont « encaissés » (multipliés).
// - Un choc annule le combo en cours : les points non encaissés sont perdus.
// - Dans les zones de drift de la plaine de sable, les points comptent double.

import { DRIFT_ZONES } from '../world/propLayout.js';

export const DRIFT = {
  minSpeed: 8, // m/s
  minAngleDeg: 12,
  maxAngleDeg: 75,
  basePerSecond: 60, // points/s à 30° et 20 m/s
  chainGrace: 1.8, // secondes pour enchaîner
  comboStep: 1, // +1 au multiplicateur à chaque drift enchaîné
  comboMax: 8,
  zoneBonus: 2,
};

export class DriftScore {
  constructor() {
    this.reset();
    this.listeners = { bank: [], crash: [], combo: [] };
  }

  on(event, fn) {
    this.listeners[event].push(fn);
  }

  _emit(event, ...args) {
    for (const fn of this.listeners[event]) fn(...args);
  }

  reset() {
    this.chain = 0; // points du combo en cours (non multipliés)
    this.current = 0; // points du drift en cours
    this.multiplier = 1;
    this.grace = 0;
    this.active = false; // un drift est en cours
    this.inCombo = false;
    this.driftTime = 0;
    this.inZone = false;
    this.total = 0; // points encaissés depuis le début de la session/course
    this.bestCombo = 0; // meilleur combo encaissé (points)
    this.bestMultiplier = 1;
  }

  /** Points affichés pour le combo en cours. */
  get pending() {
    return Math.round(this.chain * this.multiplier);
  }

  update(dt, car) {
    const speed = car.speed;
    const angle = Math.abs(car.driftAngle) * (180 / Math.PI);
    const drifting = car.drifting && speed > DRIFT.minSpeed && angle > DRIFT.minAngleDeg && car.groundedCount >= 2;
    const p = car.currPos;
    this.inZone = DRIFT_ZONES.some((z) => (p.x - z.x) ** 2 + (p.z - z.z) ** 2 < z.r * z.r * 1.4);
    if (drifting) {
      if (!this.active) {
        // nouveau drift : enchaînement ?
        if (this.inCombo && this.grace > 0) {
          this.multiplier = Math.min(DRIFT.comboMax, this.multiplier + DRIFT.comboStep);
          this.bestMultiplier = Math.max(this.bestMultiplier, this.multiplier);
          this._emit('combo', this.multiplier);
        }
        this.active = true;
        this.inCombo = true;
        this.driftTime = 0;
      }
      this.driftTime += dt;
      const a = Math.min(angle, DRIFT.maxAngleDeg) / 30;
      const v = speed / 20;
      // la durée fait monter le rythme (jusqu'à ×2 après 4 s de drift continu)
      const dur = 1 + Math.min(1, this.driftTime / 4);
      const pts = DRIFT.basePerSecond * a * v * dur * dt * (this.inZone ? DRIFT.zoneBonus : 1);
      this.chain += pts;
      this.grace = DRIFT.chainGrace;
    } else {
      this.active = false;
      if (this.inCombo) {
        this.grace -= dt;
        if (this.grace <= 0) this.bank();
      }
    }
  }

  /** Encaisse le combo en cours. */
  bank() {
    if (!this.inCombo) return 0;
    const points = Math.round(this.chain * this.multiplier);
    const multiplier = this.multiplier;
    this.total += points;
    this.bestCombo = Math.max(this.bestCombo, points);
    this.chain = 0;
    this.multiplier = 1;
    this.inCombo = false;
    this.active = false;
    this.grace = 0;
    if (points > 0) this._emit('bank', points, multiplier);
    return points;
  }

  /** Un choc annule le combo en cours. */
  crash() {
    if (!this.inCombo) return;
    const lost = Math.round(this.chain * this.multiplier);
    this.chain = 0;
    this.multiplier = 1;
    this.inCombo = false;
    this.active = false;
    this.grace = 0;
    this._emit('crash', lost);
  }
}
