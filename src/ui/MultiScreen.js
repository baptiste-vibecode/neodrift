// Multijoueur : créer un salon ou en rejoindre un avec son code, puis le salon lui-même
// (code et lien à partager, pilotes présents, lancement des courses par l'hôte).

import { Screen } from './UIManager.js';
import { h } from './dom.js';
import { RACES } from '../config/races.js';
import { getCar } from '../config/cars.js';
import { MAX_PLAYERS, inviteLink } from '../net/multiplayer.js';

export class MultiScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'home';
    this.busy = false;
    this.error = '';
  }

  onShow(params) {
    const m = this.game.multi;
    this.busy = false;
    this.error = '';
    const refresh = () => this.ui.stack.includes(this) && this.ui.refresh(this);
    this.unsubs = ['room', 'race', 'lobby', 'fin', 'dnf', 'closed'].map((e) => m.on(e, refresh));
    if (params.join && !m.connected) this._join(params.join);
  }

  onHide() {
    for (const off of this.unsubs || []) off();
  }

  build() {
    const m = this.game.multi;
    return h(
      'section.multi',
      h('div.panel.multi-panel', m.connected ? this._buildRoom() : this._buildConnect()),
    );
  }

  _buildConnect() {
    const g = this.game;
    this.codeInput = h('input.field.code-field', {
      type: 'text',
      id: 'room-code',
      maxLength: 4,
      autocomplete: 'off',
      autocapitalize: 'characters',
      spellcheck: false,
      placeholder: 'ABCD',
      value: this.params.join || '',
      'aria-describedby': 'multi-error',
      disabled: this.busy,
    });
    this.codeInput.addEventListener('input', () => {
      this.codeInput.value = this.codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
    return [
      h('h1.screen-title', 'Multijoueur'),
      h('p.lead', `Joue avec tes amis, jusqu’à ${MAX_PLAYERS} dans un salon privé. Vous vous voyez rouler sur la map et l’hôte lance des courses avec départ commun.`),
      h(
        'div.multi-create',
        h('button.btn.primary', { type: 'button', 'data-autofocus': !g.input.isTouchDevice, disabled: this.busy, onclick: () => this._create() }, this.busy === 'create' ? 'Création…' : 'Créer un salon'),
      ),
      h(
        'form.multi-join',
        { novalidate: true, onsubmit: (e) => (e.preventDefault(), this._join(this.codeInput.value)) },
        h('label.field-label', { for: 'room-code' }, 'Rejoindre avec un code'),
        h('div.multi-join-row', this.codeInput, h('button.btn.ghost', { type: 'submit', disabled: this.busy }, this.busy === 'join' ? 'Connexion…' : 'Rejoindre')),
      ),
      h('p.form-error#multi-error', { role: 'alert' }, this.error),
      h('div.form-actions', h('button.btn.ghost.back', { type: 'button', onclick: () => this.ui.close() }, 'Retour')),
    ];
  }

  _buildRoom() {
    const g = this.game;
    const m = g.multi;
    const room = m.room;
    const race = m.race;
    const raceOpen = race && race.players.some((id) => !(id in race.fin) && !race.dnf.includes(id));
    const players = room.players.map((p) =>
      h(
        'li',
        h('span.room-pseudo', p.pseudo, p.id === m.id ? h('small', ' (toi)') : null),
        h('span.room-car', getCar(p.car).name),
        p.id === room.host ? h('span.room-host', 'Hôte') : null,
      ),
    );
    let raceBlock;
    if (m.isHost) {
      raceBlock = [
        h('p.panel-note', raceOpen ? 'Une course est en cours. Tu peux la terminer pour tout le monde ou en lancer une nouvelle.' : 'Choisis la course : tout le salon part en même temps dans 5 secondes.'),
        h(
          'div.room-races',
          Object.values(RACES).filter((r) => !r.world).map((r) => h('button.btn.primary', { type: 'button', 'data-key': `race-${r.id}`, onclick: (e) => this._launch(e, r.id) }, r.name)),
          raceOpen ? h('button.btn.ghost', { type: 'button', onclick: () => m.endRace() }, 'Terminer la course') : null,
        ),
      ];
    } else {
      raceBlock = h(
        'p.panel-note',
        raceOpen && !race.players.includes(m.id)
          ? 'Une course est en cours : tu pourras participer à la prochaine.'
          : 'L’hôte lance les courses. En attendant, roule avec les autres sur la map.',
      );
    }
    return [
      h('h1.screen-title', 'Salon'),
      h(
        'div.room-code-row',
        h('span.room-code', { 'aria-label': `Code du salon : ${room.code.split('').join(' ')}` }, room.code),
        h('button.btn.ghost', { type: 'button', onclick: () => this._copy() }, 'Copier le lien'),
      ),
      h('p.panel-note', 'Donne ce code à tes amis (Multijoueur, Rejoindre) ou envoie-leur le lien.'),
      h('h2.group-title', `Pilotes ${room.players.length}/${MAX_PLAYERS}`),
      h('ul.room-players', players),
      h('h2.group-title', 'Course'),
      raceBlock,
      h(
        'div.form-actions.room-actions',
        h('button.btn.ghost', { type: 'button', onclick: () => this._leave() }, 'Quitter le salon'),
        h('button.btn.ghost', { type: 'button', onclick: () => this.ui.open('garage') }, 'Garage'),
        h('button.btn.primary', { type: 'button', 'data-autofocus': true, onclick: () => this._drive() }, 'Rouler'),
      ),
    ];
  }

  async _create() {
    this.busy = 'create';
    this.error = '';
    this.ui.refresh(this);
    try {
      await this.game.multi.create();
    } catch (err) {
      this.error = err.message;
    }
    this.busy = false;
    this.ui.refresh(this);
  }

  async _join(code) {
    this.busy = 'join';
    this.error = '';
    this.params.join = String(code || '').toUpperCase();
    this.ui.refresh(this);
    try {
      await this.game.multi.join(code);
    } catch (err) {
      this.error = err.message;
    }
    this.busy = false;
    this.ui.refresh(this);
  }

  _launch(e, track) {
    // le départ arrive par le serveur (pour tout le salon en même temps)
    for (const b of this.el.querySelectorAll('.room-races button')) b.disabled = true;
    e.currentTarget.textContent = 'Lancement…';
    this.game.multi.startRace(track);
  }

  async _copy() {
    const link = inviteLink(this.game.multi.code);
    try {
      await navigator.clipboard.writeText(link);
      this.ui.toast('Lien copié : colle-le à tes amis.');
    } catch {
      this.ui.toast(link, { duration: 6000 });
    }
  }

  _drive() {
    const g = this.game;
    // depuis la pause pendant une course : on reprend simplement la course
    if (g.race.active) this.ui.reset();
    else g.startFreeRoam({ here: true });
  }

  async _leave() {
    const g = this.game;
    const ok = await this.ui.confirm({ title: 'Quitter le salon ?', text: 'Tu pourras revenir avec le même code tant que le salon est ouvert.', confirmLabel: 'Quitter' });
    if (!ok) return;
    if (g.race.multi) g.race.abort();
    g.multi.leave();
    this.ui.refresh(this);
  }
}
