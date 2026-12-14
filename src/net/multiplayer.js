// Multijoueur : connexion à un salon (4 joueurs au plus) par un code de 4 caractères.
// Le serveur (multiplayer/room.js) relaie les positions ; chaque jeu simule sa propre voiture
// et affiche les autres (RemoteCars). Pas de collisions entre joueurs : on se traverse.
//
// Événements : 'room' (liste des joueurs), 'race' (départ commun), 'fin', 'dnf', 'lobby',
// 'closed' (connexion perdue ou salon quitté).

import { RemoteCars } from './RemoteCars.js';
import { ROOM_CODE } from '../../multiplayer/route.js';

export { ROOM_CODE };
export const MAX_PLAYERS = 4;
const SEND_MS = 100; // 10 positions par seconde en roulant
const IDLE_SEND_MS = 2000; // à l'arrêt : une position toutes les 2 s
const PING_MS = 20000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function roomUrl(code, create) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/api/multi/room/${code}${create ? '?create=1' : ''}`;
}

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

/** Lien à partager : ouvre le jeu et rejoint le salon. */
export function inviteLink(code) {
  return `${location.origin}${location.pathname}?salon=${code}`;
}

export class Multiplayer {
  constructor(game) {
    this.game = game;
    this.remote = new RemoteCars(game.scene);
    this.listeners = {};
    this.ws = null;
    this.id = null;
    this.room = null; // { code, host, players: [{ id, pseudo, car, look }] }
    this.race = null; // { id, track, players, fin: { id: ms }, dnf: [id] }
    this._sendTimer = 0;
    this._last = null;
  }

  on(event, fn) {
    (this.listeners[event] ||= new Set()).add(fn);
    return () => this.listeners[event].delete(fn);
  }

  _emit(event, payload) {
    for (const fn of this.listeners[event] || []) fn(payload);
  }

  get connected() {
    return !!this.room;
  }

  get isHost() {
    return !!this.room && this.room.host === this.id;
  }

  get code() {
    return this.room?.code || null;
  }

  player(id) {
    return this.room?.players.find((p) => p.id === id) || null;
  }

  // --- Connexion ----------------------------------------------------------------------------

  /** Crée un salon avec un code libre. */
  async create() {
    for (let i = 0; i < 5; i++) {
      try {
        return await this._connect(randomCode(), true);
      } catch (err) {
        if (err.code !== 'taken') throw err;
      }
    }
    throw new Error('Impossible de créer un salon pour le moment. Réessaie.');
  }

  /** Rejoint un salon existant. */
  join(code) {
    code = String(code || '').trim().toUpperCase();
    if (!ROOM_CODE.test(code)) return Promise.reject(new Error('Le code fait 4 caractères (lettres et chiffres).'));
    return this._connect(code, false);
  }

  _connect(code, create) {
    this.leave();
    const g = this.game;
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(roomUrl(code, create));
      } catch {
        reject(new Error('Connexion impossible.'));
        return;
      }
      this.ws = ws;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        if (this.ws === ws) this.ws = null;
        try {
          ws.close();
        } catch {
          // déjà fermée
        }
        reject(err);
      };
      const timeout = setTimeout(() => fail(new Error('Le serveur ne répond pas. Vérifie ta connexion et réessaie.')), 8000);
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: 'hello', pseudo: g.saves.data.pseudo, car: g.carId, look: g.look }));
      };
      ws.onmessage = (e) => {
        let msg;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return; // « pong »
        }
        if (msg.t === 'err') {
          clearTimeout(timeout);
          const err = new Error(msg.message);
          err.code = msg.code;
          return fail(err);
        }
        if (msg.t === 'welcome') {
          clearTimeout(timeout);
          settled = true;
          this.id = msg.id;
          this._setRoom(msg.room);
          this.race = msg.race && this._raceOpen(msg.race) ? msg.race : null;
          this._ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), PING_MS);
          this._last = null;
          resolve(this.room);
          return;
        }
        if (settled) this._onMessage(msg);
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (!settled) return fail(new Error('Connexion au salon impossible. Réessaie dans un instant.'));
        if (this.ws !== ws) return;
        this._reset();
        this._emit('closed', { lost: true });
      };
    });
  }

  /** Quitte le salon (volontairement). */
  leave() {
    if (!this.ws) return;
    const ws = this.ws;
    const was = this.connected;
    this.ws = null;
    try {
      ws.close(1000, 'leave');
    } catch {
      // déjà fermée
    }
    this._reset();
    if (was) this._emit('closed', { lost: false });
  }

  _reset() {
    clearInterval(this._ping);
    this.room = null;
    this.race = null;
    this.id = null;
    this.remote.clear();
  }

  _send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  // --- Messages -----------------------------------------------------------------------------

  _onMessage(msg) {
    switch (msg.t) {
      case 's':
        this.remote.push(msg);
        break;
      case 'room':
        this._setRoom(msg.room);
        this._emit('room', this.room);
        break;
      case 'race':
        this.race = msg.race;
        this._emit('race', { race: msg.race, inMs: msg.in });
        break;
      case 'fin':
        if (this.race) {
          this.race.fin[msg.id] = msg.time;
          this.race.dnf = this.race.dnf.filter((id) => id !== msg.id);
        }
        this._emit('fin', msg);
        break;
      case 'dnf':
        if (this.race && !this.race.dnf.includes(msg.id)) this.race.dnf.push(msg.id);
        this._emit('dnf', msg);
        break;
      case 'lobby':
        this.race = null;
        this._emit('lobby');
        break;
    }
  }

  _setRoom(room) {
    this.room = room;
    this.remote.sync(room.players.filter((p) => p.id !== this.id));
  }

  /** Une course reçue en arrivant est-elle encore en cours ? */
  _raceOpen(race) {
    return race.players.some((id) => !(id in race.fin) && !race.dnf.includes(id));
  }

  // --- Actions ------------------------------------------------------------------------------

  /** (Hôte) lance une course pour tout le salon. */
  startRace(track) {
    if (this.isHost) this._send({ t: 'race', track });
  }

  /** (Hôte) termine la course en cours : tout le monde revient en balade. */
  endRace() {
    if (this.isHost) this._send({ t: 'lobby' });
  }

  finish(raceId, timeMs) {
    this._send({ t: 'fin', race: raceId, time: Math.round(timeMs) });
  }

  abandon(raceId) {
    if (this.race && this.race.id === raceId && !(this.id in this.race.fin)) this._send({ t: 'dnf', race: raceId });
  }

  /** Voiture ou cosmétiques changés. */
  sendCar() {
    const g = this.game;
    this._send({ t: 'car', car: g.carId, look: g.look });
  }

  /** Fait partie de la course multijoueur en cours ? */
  inRace(raceId) {
    return !!this.race && this.race.id === raceId && this.race.players.includes(this.id);
  }

  // --- Chaque image -------------------------------------------------------------------------

  update(dt) {
    if (!this.connected) return;
    const g = this.game;
    this.remote.update(g.camera);
    this._sendTimer -= dt * 1000;
    if (this._sendTimer > 0) return;
    const car = g.carPhysics;
    const p = car.currPos;
    const q = car.currQuat;
    const moved = !this._last || Math.abs(this._last.x - p.x) + Math.abs(this._last.y - p.y) + Math.abs(this._last.z - p.z) > 0.02;
    const r = g.race;
    const gates = r.active && r.multi ? r.checkpoints.next : undefined;
    if (!moved && this._last.g === gates && this._sendTimer > -IDLE_SEND_MS) return;
    this._sendTimer = SEND_MS;
    this._last = { x: p.x, y: p.y, z: p.z, g: gates };
    const input = g.input.state;
    this._send({
      t: 's',
      p: [p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100),
      q: [q.x, q.y, q.z, q.w].map((v) => Math.round(v * 10000) / 10000),
      b: input.brake > 0.1 || input.handbrake ? 1 : 0,
      g: gates,
    });
  }

  /**
   * Classement en direct de la course multijoueur : arrivés (au temps), puis en course
   * (points de passage franchis, puis distance au suivant), puis abandons.
   */
  standings() {
    const race = this.race;
    if (!race) return [];
    const g = this.game;
    const gates = g.race.gates || [];
    const list = race.players.map((id) => {
      const me = id === this.id;
      const info = me ? { pseudo: g.saves.data.pseudo } : this.player(id);
      const rc = me ? null : this.remote.cars.get(id);
      const passed = me ? (g.race.multi === race.id ? g.race.checkpoints.next : 0) : rc?.gates || 0;
      const pos = me ? g.carPhysics.currPos : rc?.pos;
      const gate = gates[passed];
      const dist = gate && pos ? Math.hypot(gate.x - pos.x, gate.z - pos.z) : 1e9;
      const time = race.fin[id];
      const out = race.dnf.includes(id) || (!me && !info);
      return { id, me, pseudo: info?.pseudo || 'Parti', time: time ?? null, out, passed, dist };
    });
    const rank = (e) => (e.time !== null ? 0 : e.out ? 2 : 1);
    list.sort((a, b) => rank(a) - rank(b) || (a.time ?? 0) - (b.time ?? 0) || b.passed - a.passed || a.dist - b.dist);
    return list;
  }
}
