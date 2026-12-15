// Déroulement d'une course contre la montre (Game Forge · threejs-gameplay-systems) :
// placement sur la grille → compte à rebours 3-2-1 → chronomètre à la milliseconde →
// points de passage dans l'ordre (écart vert/rouge avec le record) → tours → arrivée.
// « Recommencer » relance instantanément. Le meilleur temps est rejoué par un fantôme.
// Le chronomètre avance au pas fixe de la physique : il ne dépend pas des images par seconde.

import { RACES, medalFor } from '../config/races.js';
import { TRACKS, buildGates, buildRoute } from './trackUtils.js';
import { Checkpoints, RaceEntries, routeFrame } from './Checkpoints.js';
import { GhostPlayer, GhostRecorder } from './Ghost.js';
import { getStageData } from '../stages/stageData.js';

const COUNTDOWN = 3; // secondes

export class RaceManager {
  /**
   * @param {object} game  le jeu (monde, voiture, son, caméra…)
   */
  constructor(game) {
    this.game = game;
    this.checkpoints = new Checkpoints(game.scene, game.world);
    // parcours de chaque course (routes mises bout à bout), calculés une fois
    // (les courses hors map, dans leur propre monde, sont calculées au premier départ)
    const local = Object.fromEntries(Object.values(TRACKS).filter((t) => !t.stage).map((t) => [t.id, t]));
    this.routes = Object.fromEntries(Object.values(local).map((t) => [t.id, buildRoute(t, game.world.data.roads)]));
    this.entries = new RaceEntries(game.scene, this.routes, local);
    this.ghost = new GhostPlayer(game.scene);
    this.recorder = new GhostRecorder();
    this.state = 'idle'; // 'idle' | 'countdown' | 'running' | 'finished'
    this.listeners = {};
    this.time = 0;
    this._prev = { x: 0, y: 0, z: 0 };
  }

  on(event, fn) {
    (this.listeners[event] ||= []).push(fn);
  }

  _emit(event, payload) {
    for (const fn of this.listeners[event] || []) fn(payload);
  }

  get active() {
    return this.state !== 'idle';
  }

  get race() {
    return this.trackId ? RACES[this.trackId] : null;
  }

  /**
   * Lance une course.
   * @param {string} trackId
   * @param {object} opts  { best: { timeMs, splits } | null, ghost: données | null, showGhost: bool,
   *                         multi: n° de course multijoueur | null, slot: place sur la grille, countdown: s }
   */
  start(trackId, opts = {}) {
    const g = this.game;
    this.trackId = trackId;
    this.track = TRACKS[trackId];
    this.route = this.routeFor(trackId);
    this.gates = buildGates(this.track, this.route.length);
    this.best = opts.best || null;
    this.showGhost = opts.showGhost !== false;
    this.ghost.load(opts.ghost || null);
    this.multi = opts.multi || null;
    this.checkpoints.setup(this.track, this.gates, this.route);
    this.entries.setVisible(false);
    this._placeOnGrid(opts.slot || 0);
    this.splits = [];
    this.lap = 1;
    this.time = 0; // ms de course
    // en multijoueur, le départ est commun : le compte à rebours dure jusqu'au « Partez » du salon
    this.countdown = opts.countdown ?? COUNTDOWN;
    this.lastBeep = COUNTDOWN + 1;
    this.lastGateIndex = -1;
    this.recorder.reset();
    this.state = 'countdown';
    g.drift.reset();
    g.carPhysics.nitro = 1; // nitro plein à chaque départ de course
    g.effects.clear();
    g.world.props.resetCones();
    this._emit('start', { trackId, race: this.race, gates: this.gates.length, laps: this.track.laps });
  }

  /** Parcours d'une course (celles des mondes hors map sont construites à la demande). */
  routeFor(trackId) {
    const t = TRACKS[trackId];
    if (!this.routes[trackId]) this.routes[trackId] = buildRoute(t, getStageData(t.stage).roads);
    return this.routes[trackId];
  }

  /** Recommence immédiatement la même course. */
  restart() {
    if (!this.trackId || this.multi) return;
    this.start(this.trackId, { best: this.best, ghost: this.ghost.data, showGhost: this.showGhost });
  }

  /** Quitte la course et revient en balade libre. */
  abort() {
    if (this.state === 'idle') return;
    const multi = this.multi;
    this.state = 'idle';
    this.multi = null;
    this.checkpoints.clear();
    this.ghost.unload();
    this.entries.setVisible(true);
    this.entries.disarmAll();
    this.trackId = null;
    this._emit('abort', { multi });
  }

  /** Place sur la grille : 2 voitures par rangée, rangées espacées de 7 m (multijoueur). */
  _placeOnGrid(slot = 0) {
    const g = this.game;
    let f = routeFrame(this.route, this.track.start - this.track.gridBack - Math.floor(slot / 2) * 7);
    if (slot > 0 || this.multi) {
      // décalage sur le côté de la route (perpendiculaire au sens de la course)
      const side = (slot % 2 ? 1 : -1) * Math.min(2.4, f.width / 4);
      const x = f.x - f.dz * side;
      const z = f.z + f.dx * side;
      f = { ...f, x, z }; // même hauteur que le centre de la route (2,4 m plus loin au plus)
    }
    const car = g.carPhysics;
    car.place(f.x, f.y + car.rideHeight + 0.15, f.z, f.dx, f.dz);
    g.cameraRig.snap();
    this._prev = { x: f.x, y: f.y, z: f.z };
  }

  /** Point de réapparition pendant la course : le dernier point de passage franchi. */
  respawnPoint() {
    const idx = this.checkpoints.next - 1;
    const s = idx >= 0 ? this.gates[idx].s : this.track.start - this.track.gridBack;
    const f = routeFrame(this.route, s + 2);
    return { x: f.x, y: f.y, z: f.z, dx: f.dx, dz: f.dz };
  }

  /** Commandes de la voiture pendant le compte à rebours : immobile. */
  filterInput(input) {
    if (this.state === 'countdown') return { throttle: 0, brake: 1, steer: input.steer, handbrake: true };
    if (this.state === 'finished') return { throttle: 0, brake: 0.6, steer: 0, handbrake: false };
    return input;
  }

  /** Pas de physique (après world.step). */
  fixedUpdate(dt) {
    const g = this.game;
    const car = g.carPhysics;
    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n < this.lastBeep && n > 0) {
        this.lastBeep = n;
        g.audio.play('countdown');
        this._emit('countdown', n);
      }
      if (this.countdown <= 0) {
        this.state = 'running';
        this.time = 0;
        g.audio.play('go');
        this._emit('go');
      }
      this._prev = { x: car.currPos.x, y: car.currPos.y, z: car.currPos.z };
      return;
    }
    if (this.state !== 'running') return;
    const prevTime = this.time;
    this.time += dt * 1000;
    const p = car.currPos;
    const frac = this.checkpoints.test(this._prev, p);
    this._prev = { x: p.x, y: p.y, z: p.z };
    this.recorder.sample(this.time, p, car.currQuat);
    if (frac < 0) return;
    // temps exact du franchissement, à la milliseconde
    const t = Math.round(prevTime + (this.time - prevTime) * frac);
    const index = this.checkpoints.next;
    const gate = this.gates[index];
    this.splits.push(t);
    const bestSplit = this.best?.splits?.[index];
    const delta = Number.isFinite(bestSplit) ? t - bestSplit : null;
    this.checkpoints.advance();
    if (gate.kind === 'finish') {
      this._finish(t);
      return;
    }
    if (gate.kind === 'lap') {
      this.lap++;
      g.audio.play('checkpoint', { rate: 1.12 });
      this._emit('lap', { lap: this.lap, laps: this.track.laps, timeMs: t, delta });
    } else {
      g.audio.play('checkpoint');
    }
    this._emit('split', { index, timeMs: t, delta, total: this.gates.length, lap: this.lap });
  }

  _finish(timeMs) {
    const g = this.game;
    this.time = timeMs;
    this.state = 'finished';
    g.audio.play('finish');
    const medal = medalFor(this.trackId, timeMs);
    const isBest = !this.best || timeMs < this.best.timeMs;
    const ghostData = isBest ? this.recorder.export(g.carId, g.look, timeMs) : null;
    const result = {
      trackId: this.trackId,
      race: this.race,
      timeMs,
      splits: [...this.splits],
      medal,
      isBest,
      previousBest: this.best ? this.best.timeMs : null,
      ghost: ghostData,
      driftPoints: g.drift.total + g.drift.pending,
      car: g.carId,
      multi: this.multi,
    };
    if (isBest) this.best = { timeMs, splits: [...this.splits] };
    this.checkpoints.clear();
    this._emit('finish', result);
  }

  /** Mise à jour à chaque image (fantôme, flèche, entrées de course). */
  frameUpdate(dt, elapsed, carPos, camera) {
    if (this.state === 'idle') {
      const hit = this.entries.update(elapsed, carPos, camera);
      if (hit) this._emit('entry', hit);
      return;
    }
    if (this.state === 'running' || this.state === 'countdown') this.checkpoints.updateArrow(carPos, elapsed);
    this.ghost.update(this.state === 'countdown' ? 0 : this.time, this.showGhost && this.state !== 'finished');
  }

  setGhostVisible(v) {
    this.showGhost = v;
  }
}
