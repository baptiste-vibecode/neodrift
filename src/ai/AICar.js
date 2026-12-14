// Voiture pilotée par l'IA (circulation ou police) : la même physique que la voiture du joueur
// (suspension, adhérence, dérapage), commandée par des « pédales » et un volant virtuels.

import * as THREE from 'three';
import { CarPhysics, GROUPS } from '../vehicle/CarPhysics.js';
import { CarView } from '../vehicle/Car.js';

const _fwd = new THREE.Vector3();

export const AI_FILTER = GROUPS.TERRAIN | GROUPS.ROAD | GROUPS.OBSTACLE | GROUPS.CONE | GROUPS.CAR | GROUPS.VEHICLE;

export class AICar {
  constructor(game, carDef, stats, look) {
    this.game = game;
    const env = game.carPhysics.env;
    this.physics = new CarPhysics(game.carPhysics.RAPIER, game.physics, carDef, stats, 1, env, { member: GROUPS.VEHICLE, filter: AI_FILTER });
    this.view = new CarView(game.scene, carDef, look);
    this.view.setShadowBlob(true);
    // économie de rendu : roues sans ombre, détails des jantes masqués de loin
    this.wheelDetail = [];
    for (const w of this.view.model.wheels) {
      const meshes = [];
      w.group.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false;
          meshes.push(o);
        }
      });
      // garde le plus gros maillage (le pneu), le reste n'est visible que de près
      meshes.sort((a, b) => (b.geometry.attributes.position?.count || 0) - (a.geometry.attributes.position?.count || 0));
      this.wheelDetail.push(...meshes.slice(1));
    }
    this.detail = true;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    this.active = false;
    this.physics.body.setEnabled(false);
    this.view.setVisible(false);
    this.stuck = 0;
    this.age = 0;
  }

  get handle() {
    return this.physics.collider.handle;
  }

  get pos() {
    return this.physics.currPos;
  }

  /** Pose la voiture sur la route (x, z), capot vers (dx, dz), lancée à `speed` m/s. */
  spawn(x, y, z, dx, dz, speed = 0) {
    const ph = this.physics;
    ph.body.setEnabled(true);
    ph.reset();
    ph.place(x, y + ph.rideHeight + 0.15, z, dx, dz);
    ph.body.setLinvel({ x: dx * speed, y: 0, z: dz * speed }, true);
    ph.nitro = 1;
    this.active = true;
    this.stuck = 0;
    this.age = 0;
    this.view.setVisible(true);
    Object.assign(this.input, { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
  }

  despawn() {
    this.active = false;
    this.physics.body.setEnabled(false);
    this.view.setVisible(false);
  }

  step(dt) {
    if (!this.active) return;
    this.age += dt;
    this.physics.step(dt, this.input);
  }

  afterStep() {
    if (this.active) this.physics.afterStep();
  }

  render(alpha, dt, camPos) {
    if (!this.active) return;
    const d = camPos ? camPos.distanceTo(this.physics.currPos) : 0;
    const visible = d < 240;
    this.view.model.root.visible = visible;
    if (!visible) return;
    const detail = d < 55;
    if (detail !== this.detail) {
      this.detail = detail;
      for (const m of this.wheelDetail) m.visible = detail;
    }
    this.view.update(this.physics, alpha, dt, this.input);
  }

  heading() {
    return this.physics.heading(_fwd);
  }

  /**
   * Volant vers un point (x, z) : renvoie l'angle (rad, positif = à droite) entre le capot et la cible.
   * Ne touche pas aux pédales.
   */
  steerTo(x, z, gain = 1.8) {
    const p = this.physics.currPos;
    const f = this.physics.heading(_fwd);
    const dx = x - p.x;
    const dz = z - p.z;
    const lx = dx * -f.z + dz * f.x; // vers la droite
    const lz = dx * f.x + dz * f.z; // vers l'avant
    const angle = Math.atan2(lx, lz);
    this.input.steer = Math.max(-1, Math.min(1, angle * (gain + this.physics.speed * 0.04)));
    return angle;
  }

  dispose() {
    this.physics.dispose?.();
    this.view.dispose();
  }
}
