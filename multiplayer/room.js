// Salon multijoueur : un Durable Object par code de salon (4 joueurs au plus).
//
// Le serveur ne simule rien : il relaie les positions des voitures entre les joueurs,
// tient la liste des pilotes et l'hôte, et lance les courses (départ commun, arrivées).
// Il utilise l'API WebSocket « hibernation » : quand personne ne roule, le salon dort
// sans rien coûter, et les « ping » du jeu sont répondus sans le réveiller.
//
// Messages du jeu → serveur (JSON) :
//   { t: 'hello', pseudo, car, look }      présentation, juste après la connexion
//   { t: 's', p: [x,y,z], q: [x,y,z,w], b, g }  position (≈ 10 fois par seconde en roulant)
//   { t: 'car', car, look }                changement de voiture ou de cosmétiques
//   { t: 'race', track }                   (hôte) lancer une course pour tout le salon
//   { t: 'fin', race, time }               arrivée (temps en ms)
//   { t: 'dnf', race }                     abandon
//   { t: 'lobby' }                         (hôte) fin de la course, retour à la balade
// Messages serveur → jeu :
//   { t: 'welcome', id, room, race }  { t: 'room', room }  { t: 's', id, … }
//   { t: 'race', race, in }  { t: 'fin', id, time }  { t: 'dnf', id }  { t: 'lobby' }
//   { t: 'err', code, message } puis fermeture (salon introuvable, complet, code pris…)

import { DurableObject } from 'cloudflare:workers';
import { checkPseudo } from '../src/net/pseudoRules.js';

export const MAX_PLAYERS = 4;
const TRACKS = new Set(['col', 'lac']);
const START_DELAY_MS = 5000; // temps entre le lancement par l'hôte et le « Partez »
const MAX_MESSAGE = 1024;
const ID_RE = /^[a-z0-9-]{1,32}$/i;

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, k) => Math.round(v * k) / k;

/** Petit objet de cosmétiques : uniquement des identifiants courts. */
function cleanLook(look) {
  const out = {};
  if (!look || typeof look !== 'object') return out;
  for (const [k, v] of Object.entries(look).slice(0, 12)) {
    if (ID_RE.test(k) && typeof v === 'string' && ID_RE.test(v)) out[k] = v;
  }
  return out;
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // le jeu envoie « ping » toutes les 20 s : réponse automatique, le salon n'est pas réveillé
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = url.pathname.split('/').pop().toUpperCase();
    const create = url.searchParams.get('create') === '1';
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const present = this._players();

    let error = null;
    if (create && present.length) error = ['taken', 'Ce code est déjà utilisé.'];
    else if (!create && !present.length) error = ['notfound', 'Aucun salon avec ce code. Vérifie le code ou crée un salon.'];
    else if (present.length >= MAX_PLAYERS) error = ['full', `Ce salon est complet (${MAX_PLAYERS} joueurs).`];

    if (error) {
      server.accept();
      server.send(JSON.stringify({ t: 'err', code: error[0], message: error[1] }));
      server.close(4000, error[0]);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (create) await this.ctx.storage.deleteAll(); // ancienne course éventuelle d'un salon fermé

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID().slice(0, 8), code, joined: Date.now(), pseudo: null, car: null, look: {} });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) return;
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const me = ws.deserializeAttachment();
    if (!me) return;

    if (msg.t === 'hello') return this._hello(ws, me, msg);
    if (!me.pseudo) return; // rien avant la présentation

    switch (msg.t) {
      case 's':
        return this._state(ws, me, msg);
      case 'car':
        me.car = typeof msg.car === 'string' && ID_RE.test(msg.car) ? msg.car : me.car;
        me.look = cleanLook(msg.look);
        ws.serializeAttachment(me);
        return this._broadcast({ t: 'room', room: this._roomInfo() });
      case 'race':
        return this._startRace(me, msg);
      case 'fin':
        return this._finish(me, msg);
      case 'dnf':
        return this._dnf(me, msg);
      case 'lobby':
        return this._lobby(me);
    }
  }

  async webSocketClose(ws, code, reason) {
    const me = ws.deserializeAttachment();
    try {
      ws.close(code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000, 'bye');
    } catch {
      // déjà fermée
    }
    await this._left(ws, me);
  }

  async webSocketError(ws) {
    await this._left(ws, ws.deserializeAttachment());
  }

  // --- Joueurs --------------------------------------------------------------------------------

  /** Joueurs connectés (sockets ouvertes), dans l'ordre d'arrivée. */
  _players(except = null) {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN)
      .map((ws) => ({ ws, me: ws.deserializeAttachment() }))
      .filter((p) => p.me)
      .sort((a, b) => a.me.joined - b.me.joined);
  }

  /** L'hôte est le premier arrivé encore présent. */
  _roomInfo(except = null) {
    const players = this._players(except).filter((p) => p.me.pseudo);
    return {
      code: players[0]?.me.code || null,
      host: players[0]?.me.id || null,
      players: players.map(({ me }) => ({ id: me.id, pseudo: me.pseudo, car: me.car, look: me.look })),
    };
  }

  _broadcast(msg, except = null) {
    const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const { ws } of this._players(except)) {
      try {
        ws.send(text);
      } catch {
        // socket en cours de fermeture
      }
    }
  }

  async _hello(ws, me, msg) {
    if (me.pseudo) return;
    const check = checkPseudo(String(msg.pseudo || ''));
    if (!check.ok) {
      ws.send(JSON.stringify({ t: 'err', code: 'pseudo', message: check.reason }));
      ws.close(4000, 'pseudo');
      return;
    }
    me.pseudo = check.pseudo;
    me.car = typeof msg.car === 'string' && ID_RE.test(msg.car) ? msg.car : 'pulse';
    me.look = cleanLook(msg.look);
    ws.serializeAttachment(me);
    const room = this._roomInfo();
    ws.send(JSON.stringify({ t: 'welcome', id: me.id, room, race: await this._race() }));
    this._broadcast({ t: 'room', room }, ws);
  }

  async _left(ws, me) {
    if (!me) return;
    const rest = this._players(ws);
    if (!rest.length) {
      // dernier joueur parti : le salon se vide et son code redevient libre
      await this.ctx.storage.deleteAll();
      return;
    }
    const race = await this._race();
    if (race && race.players.includes(me.id) && !(me.id in race.fin) && !race.dnf.includes(me.id)) {
      race.dnf.push(me.id);
      await this.ctx.storage.put('race', race);
      this._broadcast({ t: 'dnf', id: me.id }, ws);
    }
    if (me.pseudo) this._broadcast({ t: 'room', room: this._roomInfo(ws) }, ws);
  }

  // --- Positions ------------------------------------------------------------------------------

  _state(ws, me, msg) {
    const p = msg.p;
    const q = msg.q;
    if (!Array.isArray(p) || p.length !== 3 || !p.every(num)) return;
    if (!Array.isArray(q) || q.length !== 4 || !q.every(num)) return;
    const out = { t: 's', id: me.id, p: p.map((v) => round(v, 100)), q: q.map((v) => round(v, 10000)), b: msg.b ? 1 : 0 };
    if (Number.isInteger(msg.g) && msg.g >= 0 && msg.g < 100) out.g = msg.g;
    this._broadcast(out, ws);
  }

  // --- Courses --------------------------------------------------------------------------------

  async _race() {
    return (await this.ctx.storage.get('race')) || null;
  }

  _isHost(me) {
    return this._roomInfo().host === me.id;
  }

  async _startRace(me, msg) {
    if (!this._isHost(me) || !TRACKS.has(msg.track)) return;
    const prev = await this._race();
    const race = {
      id: (prev?.id || 0) + 1,
      track: msg.track,
      startAt: Date.now() + START_DELAY_MS,
      // ordre de la grille : ordre d'arrivée dans le salon
      players: this._roomInfo().players.map((p) => p.id),
      fin: {},
      dnf: [],
    };
    await this.ctx.storage.put('race', race);
    this._broadcast({ t: 'race', race, in: START_DELAY_MS });
  }

  async _finish(me, msg) {
    const race = await this._race();
    if (!race || msg.race !== race.id || !race.players.includes(me.id) || me.id in race.fin) return;
    const time = msg.time;
    if (!Number.isInteger(time) || time < 10_000 || time > 30 * 60_000) return;
    race.fin[me.id] = time;
    race.dnf = race.dnf.filter((id) => id !== me.id);
    await this.ctx.storage.put('race', race);
    this._broadcast({ t: 'fin', id: me.id, time });
  }

  async _dnf(me, msg) {
    const race = await this._race();
    if (!race || msg.race !== race.id || !race.players.includes(me.id) || me.id in race.fin || race.dnf.includes(me.id)) return;
    race.dnf.push(me.id);
    await this.ctx.storage.put('race', race);
    this._broadcast({ t: 'dnf', id: me.id });
  }

  async _lobby(me) {
    if (!this._isHost(me)) return;
    await this.ctx.storage.delete('race');
    this._broadcast({ t: 'lobby' });
  }
}
