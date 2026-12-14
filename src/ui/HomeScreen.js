// Accueil : le titre posé sur la map en direct (la caméra survole la voiture),
// le menu principal à gauche, le solde de NeoCoins et le défi du jour.

import { Screen } from './UIManager.js';
import { h, coins } from './dom.js';
import { formatNumber } from '../utils/math.js';

/** Trajectoire de drift sous le titre (identique à l'écran de chargement). */
function traceLine() {
  const el = h('div.wordmark-trace', { 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 560 40"><path d="M4 30 C 120 6, 210 38, 330 20 S 500 4, 556 16" /></svg>';
  return el;
}

/** Avancement du défi, dans l'unité qui parle au joueur. */
function progressText(d) {
  if (d.type === 'distance') return `${(d.progress / 1000).toFixed(1).replace('.', ',')} / ${d.goal / 1000} km`;
  if (d.type === 'raceFinish') return 'Pas encore terminé';
  if (d.type === 'bestCombo') return d.progress > 1 ? `Meilleur combo ×${d.progress}` : 'Aucun combo';
  if (d.type === 'hiddenCoins') return `${d.progress} / ${d.goal} trouvés`;
  return `${formatNumber(d.progress)} / ${formatNumber(d.goal)} points`;
}

export class HomeScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'home';
    // le navigateur peut proposer l'installation après l'affichage de l'accueil
    this.game.app.onChange(() => {
      if (this.ui.top === this) this.ui.refresh(this);
    });
  }

  /** Installe l'appli, ou explique comment l'ajouter à l'écran d'accueil. */
  async install() {
    const app = this.game.app;
    if (await app.install()) return;
    await this.ui.confirm({
      title: 'Ajouter NeoDrift à l’écran d’accueil',
      text: 'Le jeu s’ouvrira en plein écran, comme une vraie appli, et se lancera même avec un mauvais réseau.',
      extra: h('ol.install-steps', app.instructions().map((t) => h('li', t))),
      confirmLabel: 'Compris',
      cancelLabel: 'Fermer',
    });
  }

  build() {
    const g = this.game;
    const d = g.rewards.daily;
    const pct = Math.round((d.progress / d.goal) * 100);
    const item = (label, desc, onclick, key) => h('button.menu-item', { type: 'button', onclick, 'data-key': key }, h('span.menu-label', label), h('span.menu-desc', desc));
    const pseudo = g.saves.data.pseudo;
    return h(
      'section.home',
      h(
        'header.home-head',
        h('h1.wordmark', 'NeoDrift'),
        traceLine(),
      ),
      h(
        'nav.menu',
        { 'aria-label': 'Menu principal' },
        item('Balade libre', 'La map entière, sans chrono', () => g.startFreeRoam(), 'free'),
        item('Courses', 'Sprint du Col, Circuit du Lac', () => this.ui.open('races'), 'races'),
        item(
          'Multijoueur',
          g.multi.connected ? `Salon ${g.multi.code}, ${g.multi.room.players.length} pilote${g.multi.room.players.length > 1 ? 's' : ''}` : 'Salon privé, jusqu’à 4 joueurs',
          () => this.ui.open('multi'),
          'multi',
        ),
        item('Garage', 'Améliorations et cosmétiques', () => this.ui.open('garage'), 'garage'),
        item('Boutique', 'Voitures, peintures, jantes', () => this.ui.open('shop'), 'shop'),
        item('Classement', 'Les meilleurs temps en ligne', () => this.ui.open('leaderboard'), 'board'),
        item('Options', g.input.isTouchDevice ? 'Commandes tactiles, qualité, son' : 'Qualité, son, caméra, sauvegarde', () => this.ui.open('options'), 'options'),
        g.app.canOffer(g.input.isTouchDevice) ? item('Installer l’appli', 'Sur ton écran d’accueil, en plein écran', () => this.install(), 'install') : null,
      ),
      h(
        'aside.home-side',
        h('div.home-wallet', coins(g.wallet.balance), h('span.home-wallet-label', 'NeoCoins')),
        h(
          'div.daily',
          h('span.daily-title', d.done ? 'Défi du jour réussi' : 'Défi du jour'),
          h('p.daily-text', d.text),
          h('div.daily-bar', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('span', { style: { width: `${pct}%` } })),
          h('div.daily-meta', h('span', d.done ? 'Réussi' : progressText(d)), h('span', d.done ? `+${d.reward} NeoCoins gagnés` : `${d.reward} NeoCoins à gagner`)),
        ),
        pseudo ? h('p.home-pseudo', 'Pilote ', h('strong', pseudo)) : null,
      ),
    );
  }

  /** Sur l'accueil, « retour » ne ferme rien. */
  back() {
    return true;
  }
}
