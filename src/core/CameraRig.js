// Caméra du jeu (Game Forge · camera-systems + game-feel).
// - Poursuite : derrière la voiture avec un léger retard, s'élargit avec la vitesse,
//   suit la direction du mouvement en drift pour garder la route visible.
// - Capot : vue depuis l'avant de la voiture.
// - Tremblement « trauma² » et coup de FOV, ajoutés APRÈS le suivi (jamais dans la cible).
// Tout le lissage est exponentiel (indépendant des images par seconde).

import * as THREE from 'three';
import { CAMERA } from '../config/settings.js';
import { clamp, damp, lerp, wrapAngle } from '../utils/math.js';

const TRAUMA_DECAY = 1.5;
const MAX_SHAKE = 0.42;
const MAX_ROLL = 0.06;

function noise(t, seed) {
  const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase';
    this.yaw = 0;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.trauma = 0;
    this.time = 0;
    this.fovPunch = 0;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.groundHeight = null; // fonction (x, z) → altitude, pour ne jamais passer sous le relief
    this._fwd = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this.initialized = false;
  }

  setMode(mode) {
    this.mode = mode;
    this.initialized = false;
  }

  toggleMode() {
    this.setMode(this.mode === 'chase' ? 'hood' : 'chase');
    return this.mode;
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  punchFov(degrees) {
    this.fovPunch = Math.min(10, this.fovPunch + degrees);
  }

  /** Coupe le lissage (téléportation, départ de course). */
  snap() {
    this.initialized = false;
  }

  /**
   * @param {number} dt  delta réel
   * @param {THREE.Vector3} carPos  position interpolée
   * @param {THREE.Quaternion} carQuat
   * @param {THREE.Vector3} velocity  vitesse (m/s)
   * @param {number} speed01  vitesse / vitesse max
   */
  update(dt, carPos, carQuat, velocity, speed01) {
    this.time += dt;
    const cam = this.camera;
    const fwd = this._fwd.set(0, 0, -1).applyQuaternion(carQuat);
    const carYaw = Math.atan2(-fwd.x, -fwd.z);
    const flatSpeed = Math.hypot(velocity.x, velocity.z);

    if (this.mode === 'hood') {
      const up = this._tmp.set(0, 1, 0).applyQuaternion(carQuat);
      cam.position.copy(carPos).addScaledVector(fwd, 0.4).addScaledVector(up, 0.95);
      this.look.copy(cam.position).addScaledVector(fwd, 20).addScaledVector(up, -0.6);
      cam.up.copy(up);
      cam.lookAt(this.look);
      cam.up.set(0, 1, 0);
      this._applyFov(dt, CAMERA.hood.fov, CAMERA.hood.fovAtSpeed, speed01);
      this._applyShake(dt);
      this.initialized = true;
      return;
    }

    const c = CAMERA.chase;
    // En glisse, on suit en partie la direction du mouvement plutôt que le capot
    let targetYaw = carYaw;
    if (flatSpeed > 6) {
      const moveYaw = Math.atan2(-velocity.x, -velocity.z);
      const diff = wrapAngle(moveYaw - carYaw);
      targetYaw = carYaw + diff * 0.55;
    }
    if (!this.initialized) {
      this.yaw = targetYaw;
    } else {
      this.yaw += wrapAngle(targetYaw - this.yaw) * (1 - Math.exp(-c.yawRate * dt));
    }
    const dist = lerp(c.distance, c.distanceAtSpeed, speed01);
    const height = c.height + speed01 * 0.4;
    const desired = this._tmp.set(
      carPos.x + Math.sin(this.yaw) * dist,
      carPos.y + height,
      carPos.z + Math.cos(this.yaw) * dist,
    );
    // ne jamais passer sous le sol
    if (this.groundHeight) {
      const g = this.groundHeight(desired.x, desired.z);
      if (desired.y < g + 1.2) desired.y = g + 1.2;
    }
    if (!this.initialized) {
      this.pos.copy(desired);
    } else {
      const k = 1 - Math.exp(-c.followRate * dt);
      this.pos.lerp(desired, k);
      // hauteur un peu plus réactive (relief)
      this.pos.y = damp(this.pos.y, desired.y, c.followRate * 1.4, dt);
    }
    cam.position.copy(this.pos);
    const ahead = lerp(c.lookAhead, c.lookAhead + 4, speed01);
    this.look.set(carPos.x - Math.sin(this.yaw) * ahead, carPos.y + 0.9, carPos.z - Math.cos(this.yaw) * ahead);
    cam.lookAt(this.look);
    this._applyFov(dt, c.fov, c.fovAtSpeed, speed01);
    this._applyShake(dt);
    this.initialized = true;
  }

  /** Caméra libre (menus) : survol lent de la map. */
  orbit(dt, center, radius, height, speed = 0.05) {
    this.time += dt;
    const a = this.time * speed;
    this.camera.position.set(center.x + Math.cos(a) * radius, center.y + height, center.z + Math.sin(a) * radius);
    this.camera.lookAt(center);
    this.camera.fov = 55;
    this.camera.updateProjectionMatrix();
    this.initialized = false;
  }

  _applyFov(dt, base, atSpeed, speed01) {
    const target = lerp(base, atSpeed, clamp(speed01, 0, 1) ** 1.3);
    if (this.fovPunch > 0.001) this.fovPunch *= Math.exp(-dt / 0.2);
    else this.fovPunch = 0;
    const fov = target + this.fovPunch;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = damp(this.camera.fov, fov, 6, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  _applyShake(dt) {
    this.trauma = Math.max(0, this.trauma - TRAUMA_DECAY * dt);
    if (this.trauma <= 0 || this.reducedMotion) return;
    const s = this.trauma * this.trauma;
    const f = this.time * 30;
    this.camera.position.x += MAX_SHAKE * s * noise(f, 1);
    this.camera.position.y += MAX_SHAKE * s * noise(f, 2);
    this.camera.rotation.z += MAX_ROLL * s * noise(f, 3);
  }
}
