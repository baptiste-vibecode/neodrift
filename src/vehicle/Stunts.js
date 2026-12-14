// Cascades : pendant un saut, on compte la rotation de la voiture autour de ses trois axes
// (salto avant/arrière, rotation à plat, tonneau), la durée en l'air et la longueur du saut.
// À l'atterrissage sur les roues, le saut est annoncé et rapporte quelques NeoCoins.

import * as THREE from 'three';

const TURN = Math.PI * 2;
const COUNT_AT = 0.82; // part d'un tour qui compte comme un tour complet (≈ 295°)
const MIN_AIR = 0.9; // s en l'air pour que le saut compte

const _q = new THREE.Quaternion();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();

export class Stunts {
  constructor(game) {
    this.game = game;
    this.air = null;
    this.hintShown = 0;
    this.best = 0;
  }

  reset() {
    this.air = null;
  }

  /** Après chaque pas de physique. */
  update(dt) {
    const car = this.game.carPhysics;
    if (!car.body) return;
    const inAir = car.groundedCount === 0;
    const p = car.currPos;
    // téléportation (réapparition, changement de mode) : le saut en cours ne compte pas
    if (this.air && Math.hypot(p.x - this.air.lx, p.z - this.air.lz) > 8) this.air = null;
    if (this.air) {
      this.air.lx = p.x;
      this.air.lz = p.z;
    }
    if (inAir) {
      if (!this.air) {
        this.air = { x: p.x, z: p.z, lx: p.x, lz: p.z, time: 0, pitch: 0, yaw: 0, roll: 0, height: 0 };
      }
      const a = this.air;
      a.time += dt;
      const r = car.body.rotation();
      _q.set(r.x, r.y, r.z, r.w);
      _right.set(1, 0, 0).applyQuaternion(_q);
      _up.set(0, 1, 0).applyQuaternion(_q);
      _fwd.set(0, 0, -1).applyQuaternion(_q);
      const w = car.body.angvel();
      a.pitch += (w.x * _right.x + w.y * _right.y + w.z * _right.z) * dt;
      a.yaw += (w.x * _up.x + w.y * _up.y + w.z * _up.z) * dt;
      a.roll += (w.x * _fwd.x + w.y * _fwd.y + w.z * _fwd.z) * dt;
      a.height = Math.max(a.height, p.y - this.game.world.data.heightAt(p.x, p.z));
      if (a.time > 0.7 && this.hintShown < 2 && !a.hinted) {
        a.hinted = true;
        this.hintShown++;
        this.game.hud.airHint?.();
      }
      return;
    }
    if (!this.air) return;
    const a = this.air;
    this.air = null;
    if (a.time < MIN_AIR) return;
    const r = car.body.rotation();
    _up.set(0, 1, 0).applyQuaternion(_q.set(r.x, r.y, r.z, r.w));
    if (_up.y < 0.45) {
      this.game.hud.stunt?.('Atterrissage raté', '', 0, 'fail');
      return;
    }
    const n = (v) => Math.floor(Math.abs(v) / TURN + (1 - COUNT_AT));
    const flips = n(a.pitch);
    const spins = n(a.yaw);
    const rolls = n(a.roll);
    const tricks = [];
    if (flips) tricks.push(`${flips > 1 ? `${flips} ` : ''}salto${flips > 1 ? 's' : ''} ${a.pitch > 0 ? 'arrière' : 'avant'}`);
    if (spins) tricks.push(`${spins * 360}°`);
    if (rolls) tricks.push(`${rolls > 1 ? `${rolls} ` : ''}tonneau${rolls > 1 ? 'x' : ''}`);
    const dist = Math.hypot(car.currPos.x - a.x, car.currPos.z - a.z);
    const count = flips + spins + rolls;
    const coins = Math.min(120, Math.round(a.time * 3 + dist / 12 + count * 15));
    const record = dist > this.best && dist > 40;
    if (record) this.best = dist;
    const title = count ? tricks.join(' + ') : dist > 60 ? 'Grand saut' : 'Saut';
    const detail = `${Math.round(dist)} m · ${a.time.toFixed(1).replace('.', ',')} s en l’air${record ? ' · record de la session' : ''}`;
    const got = coins > 0 ? this.game.wallet.add(coins, 'Cascade') : 0;
    car.nitro = Math.min(1, car.nitro + 0.15 + count * 0.1); // une cascade réussie recharge le nitro
    this.game.hud.stunt?.(title, detail, got, count ? 'trick' : 'jump');
    if (got) this.game.audio.play('coin', { rate: count ? 1.15 : 1 });
  }
}
