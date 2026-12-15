// Vie de la map : circulation, piétons et police, actifs en balade libre et en multijoueur
// (mis en pause pendant les courses chronométrées, pour que les temps restent comparables).

import { RoadNet } from './RoadNet.js';
import { Traffic } from './Traffic.js';
import { Police } from './Police.js';
import { Pedestrians } from './Pedestrians.js';

const COUNTS = {
  low: { traffic: 7, peds: 24 },
  medium: { traffic: 11, peds: 36 },
  high: { traffic: 14, peds: 48 },
  ultra: { traffic: 16, peds: 56 },
};


/** Nombre de piétons renversés avant que la police n'intervienne. */
const VICTIMS_BEFORE_POLICE = 4;

export class CityLife {
  constructor(game, qualityKey = 'medium') {
    this.game = game;
    let n = COUNTS[qualityKey] || COUNTS.medium;
    // téléphone : un peu moins de monde, pour garder un jeu fluide
    if (game.input.isTouchDevice) n = { traffic: Math.min(n.traffic, 6), peds: Math.min(n.peds, 20) };
    this.net = new RoadNet(game.world.data.roads);
    this.traffic = new Traffic(game, this.net, n.traffic);
    this.police = new Police(game, this.traffic);
    this.peds = new Pedestrians(game, n.peds);
    this.byHandle = new Map();
    for (const c of [...this.traffic.cars, ...this.police.cars]) this.byHandle.set(c.handle, c);
    this.vehicles = [];
    this._plv = { x: 0, z: 0 };
    this.enabled = true;
    // La police n'intervient qu'à partir de la 4e victime (le compte retombe à zéro au bout de
    // 3 minutes sans piéton renversé, ou quand une poursuite se termine)
    this.victims = 0;
    this.victimTimer = 0;
    game.onPedestrianHit = () => {
      if (!this.enabled) return;
      this.victims += 1;
      this.victimTimer = 0;
      if (this.victims >= VICTIMS_BEFORE_POLICE) this.police.crime(1, 'Piétons renversés');
      else if (this.police.stars === 0) game.ui.toast?.(`Piéton renversé · ${this.victims}/${VICTIMS_BEFORE_POLICE} avant la police`);
    };
  }

  /** Actif seulement hors course chronométrée. */
  _updateEnabled() {
    const on = this.game.race.state === 'idle';
    if (on === this.enabled) return;
    this.enabled = on;
    this.traffic.setEnabled(on);
    this.police.setEnabled(on);
    this.peds.setVisible(on);
    if (on) this.peds.reset();
  }

  isVehicle(handle) {
    return this.byHandle.has(handle);
  }

  /** La voiture du joueur a heurté une voiture de l'IA (appelé par la détection de chocs). */
  playerHit(handle, lost) {
    const c = this.byHandle.get(handle);
    if (!c) return;
    const g = this.game;
    // vitesses juste avant le choc (après, les deux voitures ont déjà échangé leur élan)
    const lv = this._plv;
    const ov = c._pv || c.physics.body.linvel();
    const rel = Math.hypot(lv.x - ov.x, lv.z - ov.z);
    // le joueur est-il l'agresseur ? (il fonce vers l'autre voiture)
    const dx = c.pos.x - g.carPhysics.currPos.x;
    const dz = c.pos.z - g.carPhysics.currPos.z;
    const dl = Math.hypot(dx, dz) || 1;
    const attack = (lv.x * dx + lv.z * dz) / dl - (ov.x * dx + ov.z * dz) / dl;
    const playerFault = attack > 5 && (lv.x * dx + lv.z * dz) / dl > 5;
    if (c.kind === 'traffic') {
      this.traffic.hit(c, rel);
      // percuter une voiture sous les yeux de la police
      if (playerFault && rel > 8 && this.police.positions().some((p) => Math.hypot(p.x - c.pos.x, p.z - c.pos.z) < 60)) this.police.crime(1, 'Accident');
    } else if (c.kind === 'police' && playerFault) {
      this.police.crime(1, 'Police percutée');
    }
    return rel;
  }

  fixedUpdate(dt) {
    this._updateEnabled();
    if (this.victims > 0 && this.police.stars === 0) {
      this.victimTimer += dt;
      if (this.victimTimer > 180 || this._hadChase) {
        this.victims = 0;
        this._hadChase = false;
      }
    }
    if (this.police.stars > 0) this._hadChase = true;
    // ce que chaque conducteur voit : positions et vitesses de toutes les voitures
    const v = this.vehicles;
    v.length = 0;
    const g = this.game;
    const pl = g.carPhysics;
    const plv = pl.body.linvel();
    v.push({ x: pl.currPos.x, z: pl.currPos.z, vx: plv.x, vz: plv.z, ref: null });
    this._plv = { x: plv.x, z: plv.z };
    for (const c of this.traffic.cars) if (c.active) v.push(vehicleInfo(c));
    for (const c of this.police.cars) if (c.active) v.push(vehicleInfo(c));
    this.traffic.fixedUpdate(dt, v);
    this.police.fixedUpdate(dt, v);
    if (this.enabled) this.peds.fixedUpdate(dt);
  }

  afterStep() {
    this.traffic.afterStep();
    this.police.afterStep();
  }

  render(alpha, dt) {
    this.traffic.render(alpha, dt);
    this.police.render(alpha, dt);
    if (this.enabled) this.peds.render();
  }

  reset() {
    this.peds.reset();
  }
}

function vehicleInfo(c) {
  const lv = c.physics.body.linvel();
  c._pv = { x: lv.x, z: lv.z };
  return { x: c.pos.x, z: c.pos.z, vx: lv.x, vz: lv.z, ref: c };
}
