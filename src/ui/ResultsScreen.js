// Résultats de course : temps, médaille, écart au record, position au classement,
// NeoCoins gagnés ; Rejouer (nouveau départ immédiat) ou Balade libre.

import { Screen } from './UIManager.js';
import { h, coins } from './dom.js';
import { MEDAL_LABELS } from '../config/races.js';
import { formatTime, formatDelta } from '../utils/math.js';

export class ResultsScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = null; // la voiture reste visible derrière, la caméra continue de la suivre
    this.board = { status: 'sending' };
  }

  onShow(params) {
    this.board = { status: params.result.boardStatus || 'sending' };
    // un temps mis en attente peut partir pendant que l'écran est affiché : on met à jour le rang
    this.unsub = this.game.leaderboard.onUpdate((e) => {
      const r = params.result;
      if (e.entry.track !== r.trackId || e.entry.timeMs !== r.timeMs || this.board.status !== 'queued') return;
      if (e.type === 'sent') {
        this.board = { status: 'sent', rank: e.result.rank, total: e.result.total, improved: e.result.improved, tiers: e.result.tiers || [] };
      } else if (e.type === 'rejected') {
        this.board = { status: 'rejected', reason: e.error.message };
      } else return;
      this._refresh();
    });
    this._send(params.result);
    // course à plusieurs : le classement du salon se met à jour à chaque arrivée
    this.standings = null;
    const refresh = () => this._refresh();
    this.multiUnsubs = params.result.multi ? ['fin', 'dnf', 'room'].map((e) => this.game.multi.on(e, refresh)) : [];
  }

  onHide() {
    this.unsub?.();
    for (const off of this.multiUnsubs || []) off();
  }

  /** Classement de la course à plusieurs (gardé tel quel si l'hôte termine la course). */
  _multiBlock(result) {
    const m = this.game.multi;
    if (m.race && m.race.id === result.multi) this.standings = m.standings();
    if (!this.standings) return null;
    return [
      h('h2.group-title', 'Course à plusieurs'),
      h(
        'ol.multi-standings',
        this.standings.map((e, i) =>
          h(
            `li${e.me ? '.me' : ''}`,
            h('span.ms-rank', e.time !== null ? String(i + 1) : '–'),
            h('span.ms-pseudo', e.pseudo),
            h('span.ms-time', e.time !== null ? formatTime(e.time) : e.out ? 'Abandon' : 'En course'),
          ),
        ),
      ),
    ];
  }

  async _send(result) {
    const g = this.game;
    if (!g.saves.data.pseudo) {
      this.board = { status: 'nopseudo' };
      return this._refresh();
    }
    if (!g.leaderboard.shouldSubmit(result.trackId, result.timeMs)) {
      // seul le meilleur temps de chaque pilote compte au classement
      this.board = { status: 'notbest' };
      return this._refresh();
    }
    const res = await g.leaderboard.submit({ track: result.trackId, timeMs: result.timeMs, splits: result.splits, car: result.car });
    if (res.status === 'sent') {
      // les primes de palier sont versées par le jeu à chaque temps accepté (voir Game.js)
      this.board = { status: 'sent', rank: res.rank, total: res.total, improved: res.improved, tiers: res.tiers || [] };
    } else {
      this.board = res;
    }
    this._refresh();
  }

  _refresh() {
    if (this.ui.stack.includes(this)) this.ui.refresh(this);
  }

  build({ result }) {
    const g = this.game;
    const medal = result.medal;
    const lines = [...result.gains.lines, ...(this.board.tiers || [])];
    const total = lines.reduce((s, l) => s + l.coins, 0);
    let deltaText = null;
    if (result.previousBest !== null) {
      const d = result.timeMs - result.previousBest;
      deltaText = h(`span.delta.${d <= 0 ? 'ahead' : 'behind'}`, `${formatDelta(d)} sur ton record`);
    }
    return h(
      'section.results',
      h(
        'div.results-main',
        h('p.results-race', result.race.name),
        h('h1.results-time', formatTime(result.timeMs)),
        h('div.results-tags', result.isBest ? h('span.tag.record', result.previousBest === null ? 'Premier temps' : 'Nouveau record') : null, deltaText),
        medal
          ? h(`div.results-medal.${medal}`, h('span.medal-disc'), h('span', `Médaille ${MEDAL_LABELS[medal].toLowerCase()}`))
          : h('div.results-medal.none', h('span', `Bronze en ${formatTime(result.race.medals.bronze)}`)),
        h('p.results-board', this._boardText()),
      ),
      h(
        'div.panel.results-side',
        this._multiBlock(result),
        h('h2.group-title', 'NeoCoins gagnés'),
        h(
          'ul.gains',
          lines.map((l) => h('li', h('span', l.label), coins(l.coins, { sign: true }))),
        ),
        h('div.gains-total', h('span', 'Total'), coins(total, { sign: true })),
        h(
          'div.results-actions',
          result.multi
            ? h('button.btn.primary', { type: 'button', 'data-autofocus': true, 'data-key': 'room', onclick: () => this.ui.open('multi') }, 'Salon')
            : h('button.btn.primary', { type: 'button', 'data-autofocus': true, 'data-key': 'replay', onclick: () => g.restart() }, 'Rejouer'),
          h('button.btn.ghost', { type: 'button', 'data-key': 'free', onclick: () => g.startFreeRoam({ here: true }) }, 'Balade libre'),
          h('button.btn.ghost', { type: 'button', 'data-key': 'board', onclick: () => this.ui.open('leaderboard', { track: result.trackId }) }, 'Classement'),
        ),
      ),
    );
  }

  _boardText() {
    const b = this.board;
    switch (b.status) {
      case 'sending':
        return 'Envoi de ton temps au classement…';
      case 'sent':
        return b.improved === false ? `Ton meilleur temps reste ${b.rank}e sur ${b.total}.` : `Classement : ${b.rank}e sur ${b.total}.`;
      case 'queued':
        return b.reason;
      case 'rejected':
        return `Temps non retenu au classement : ${b.reason}`;
      case 'notbest':
        return 'Seul ton meilleur temps compte au classement.';
      case 'nopseudo':
        return 'Choisis un pseudo dans les options pour apparaître au classement.';
      default:
        return '';
    }
  }

  back() {
    // Échap / B : retour à la balade libre
    this.game.startFreeRoam({ here: true });
    return true;
  }
}
