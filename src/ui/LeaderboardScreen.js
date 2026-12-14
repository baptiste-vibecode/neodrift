// Classement en ligne : top 50 par course, la ligne du joueur toujours visible
// (même hors du top 50), et les temps en attente d'envoi quand le réseau manque.

import { Screen } from './UIManager.js';
import { h } from './dom.js';
import { RACES } from '../config/races.js';
import { getCar } from '../config/cars.js';
import { formatTime } from '../utils/math.js';

export class LeaderboardScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'home';
    this.trackId = 'col';
    this.state = { status: 'loading' };
    this.cache = {};
  }

  onShow(params) {
    this.trackId = params.track || this.trackId;
    this._load();
  }

  async _load(force = false) {
    const id = this.trackId;
    const cached = this.cache[id];
    if (cached && !force && Date.now() - cached.at < 20000) {
      this.state = { status: 'ok', data: cached.data };
      this.ui.refresh(this);
      return;
    }
    this.state = { status: 'loading' };
    if (this.el) this.ui.refresh(this);
    try {
      const data = await this.game.leaderboard.fetch(id);
      this.cache[id] = { at: Date.now(), data };
      if (this.trackId !== id) return;
      this.state = { status: 'ok', data };
    } catch (err) {
      if (this.trackId !== id) return;
      this.state = { status: 'error', message: err.message };
    }
    if (this.ui.stack.includes(this)) this.ui.refresh(this);
  }

  build() {
    const g = this.game;
    const pending = g.saves.data.pendingScores.filter((e) => e.track === this.trackId);
    return h(
      'section.board',
      h('header.screen-head', h('button.btn.back', { type: 'button', onclick: () => this.ui.close() }, 'Retour'), h('h1.screen-title', 'Classement')),
      h(
        'div.panel.board-panel',
        h(
          'div.tabs',
          { role: 'tablist' },
          Object.values(RACES).map((r) =>
            h(`button.tab${r.id === this.trackId ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(r.id === this.trackId), 'data-key': `tab-${r.id}`, onclick: () => this._tab(r.id) }, r.name),
          ),
        ),
        pending.length ? h('p.panel-note', `Ton temps de ${formatTime(pending[0].timeMs)} attend d’être envoyé. Il partira dès que le classement sera joignable.`) : null,
        h('div.panel-body', { 'data-scroll': true }, this._body()),
      ),
    );
  }

  _body() {
    const s = this.state;
    if (s.status === 'loading') return h('p.board-empty', 'Chargement du classement…');
    if (s.status === 'error') {
      return h('div.board-empty', h('p', s.message), h('button.btn.ghost', { type: 'button', onclick: () => this._load(true) }, 'Réessayer'));
    }
    const { top, me, total } = s.data;
    if (!top.length) return h('p.board-empty', 'Aucun temps pour l’instant. Le premier temps enregistré prendra la tête.');
    const row = (e, mine) =>
      h(
        `tr${mine ? '.mine' : ''}`,
        h('td.rank', String(e.rank)),
        h('td.pilot', e.pseudo),
        h('td.car', getCar(e.car)?.name || ''),
        h('td.time', formatTime(e.timeMs)),
      );
    // le serveur marque la ligne du joueur (mine) sans jamais exposer les identifiants
    const rows = top.map((e) => row(e, !!e.mine));
    const meInTop = top.some((e) => e.mine);
    return h(
      'div',
      h(
        'table.board-table',
        h('caption.sr-only', `Top 50, ${RACES[this.trackId].name}`),
        h('thead', h('tr', h('th', { scope: 'col' }, 'Rang'), h('th', { scope: 'col' }, 'Pilote'), h('th', { scope: 'col' }, 'Voiture'), h('th', { scope: 'col' }, 'Temps'))),
        h('tbody', rows, me && !meInTop ? [h('tr.gap', h('td', { colSpan: 4 }, '…')), row(me, true)] : null),
      ),
      h('p.board-total', `${total} pilote${total > 1 ? 's' : ''} classé${total > 1 ? 's' : ''}`),
    );
  }

  _tab(id) {
    if (id === this.trackId) return;
    this.trackId = id;
    this._load();
    this.el.querySelector(`[data-key="tab-${id}"]`)?.focus({ preventScroll: true });
  }
}
