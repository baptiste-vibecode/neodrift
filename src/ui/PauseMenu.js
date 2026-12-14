// Menu pause : Reprendre, Recommencer, Options, Quitter. La simulation est figée tant qu'il est ouvert.

import { Screen } from './UIManager.js';
import { h } from './dom.js';
import { formatTime } from '../utils/math.js';

export class PauseMenu extends Screen {
  constructor(ui) {
    super(ui);
    this.view = null; // la scène reste visible derrière
  }

  onShow() {
    this.game.setPaused(true);
  }

  onHide() {
    this.game.setPaused(false);
  }

  build() {
    const g = this.game;
    const r = g.race;
    const racing = r.active;
    const m = g.multi;
    return h(
      'section.pause',
      h(
        'div.panel.pause-panel',
        h('h1.screen-title', 'Pause'),
        racing ? h('p.pause-sub', `${r.race.name}, ${formatTime(r.time)}`) : h('p.pause-sub', 'Balade libre'),
        h(
          'nav.pause-menu',
          h('button.menu-item', { type: 'button', 'data-autofocus': true, onclick: () => this.ui.close() }, h('span.menu-label', 'Reprendre')),
          r.multi
            ? null // course à plusieurs : départ commun, pas de nouveau départ en solo
            : h(
                'button.menu-item',
                { type: 'button', onclick: () => g.restart() },
                h('span.menu-label', 'Recommencer'),
                h('span.menu-desc', racing ? 'Nouveau départ arrêté' : 'Retour devant le garage'),
              ),
          m.connected
            ? h(
                'button.menu-item',
                { type: 'button', onclick: () => this.ui.open('multi') },
                h('span.menu-label', `Salon ${m.code}`),
                h('span.menu-desc', `${m.room.players.length} pilote${m.room.players.length > 1 ? 's' : ''}${m.isHost ? ', tu es l’hôte' : ''}`),
              )
            : null,
          h('button.menu-item', { type: 'button', onclick: () => this.ui.open('map') }, h('span.menu-label', 'Carte'), h('span.menu-desc', 'Toute la map (touche M)')),
          h('button.menu-item', { type: 'button', onclick: () => this.ui.open('options', { fromPause: true }) }, h('span.menu-label', 'Options')),
          h('button.menu-item', { type: 'button', onclick: () => g.goHome() }, h('span.menu-label', 'Quitter'), h('span.menu-desc', racing ? 'Abandonner la course' : 'Retour à l’accueil')),
        ),
      ),
    );
  }
}
