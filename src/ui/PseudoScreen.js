// Choix du pseudo : affiché au premier lancement, puis depuis les options pour le modifier.
// Le pseudo est vérifié tout de suite (longueur, caractères, mots refusés),
// puis réservé sur le serveur du classement s'il est joignable.

import { Screen } from './UIManager.js';
import { h } from './dom.js';
import { checkPseudo, PSEUDO_MAX, PSEUDO_MIN } from '../net/pseudoRules.js';

export class PseudoScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = 'home';
  }

  build(params) {
    const g = this.game;
    const first = !params.edit;
    const current = g.saves.data.pseudo || '';
    this.input = h('input.field', {
      type: 'text',
      id: 'pseudo-input',
      value: current,
      maxLength: PSEUDO_MAX + 4,
      autocomplete: 'nickname',
      autocapitalize: 'off',
      spellcheck: false,
      'aria-describedby': 'pseudo-help pseudo-error',
      'data-autofocus': !g.input.isTouchDevice,
    });
    this.error = h('p.form-error#pseudo-error', { role: 'alert' });
    this.submit = h('button.btn.primary', { type: 'submit' }, first ? 'Commencer' : 'Enregistrer');
    const form = h(
      'form.pseudo-form',
      { onsubmit: (e) => this._submit(e), novalidate: true },
      h('label.field-label', { for: 'pseudo-input' }, 'Pseudo'),
      this.input,
      h('p.form-help#pseudo-help', `De ${PSEUDO_MIN} à ${PSEUDO_MAX} caractères. Il apparaîtra dans le classement en ligne.`),
      this.error,
      h('div.form-actions', first ? null : h('button.btn.ghost', { type: 'button', onclick: () => this.ui.close() }, 'Annuler'), this.submit),
    );
    this.input.addEventListener('input', () => {
      this.error.textContent = '';
    });
    // Entrée valide le formulaire, Échap quitte le champ (sans ouvrir la pause)
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !first) {
        e.preventDefault();
        this.ui.close();
      }
    });
    return h(
      'section.pseudo',
      h('div.panel.pseudo-panel', h('h1.screen-title', first ? 'Bienvenue sur NeoDrift' : 'Changer de pseudo'), first ? h('p.lead', 'Choisis le nom qui apparaîtra à côté de tes temps.') : null, form),
    );
  }

  async _submit(e) {
    e.preventDefault();
    const g = this.game;
    const check = checkPseudo(this.input.value);
    if (!check.ok) {
      this.error.textContent = check.reason;
      this.input.focus();
      return;
    }
    this.submit.disabled = true;
    this.submit.textContent = 'Vérification…';
    try {
      await g.leaderboard.claimPseudo(check.pseudo);
    } catch (err) {
      this.submit.disabled = false;
      this.submit.textContent = this.params.edit ? 'Enregistrer' : 'Commencer';
      this.error.textContent = err.code === 'pseudo_taken' ? 'Ce pseudo est déjà pris. Choisis-en un autre.' : err.message;
      this.input.focus();
      return;
    }
    g.saves.data.pseudo = check.pseudo;
    g.saves.saveNow();
    g.leaderboard.flush();
    if (this.params.edit) {
      this.ui.close();
      this.ui.toast(`Pseudo enregistré : ${check.pseudo}`);
    } else {
      this.ui.reset('home');
      g.openPendingRoom(); // arrivé par un lien d'invitation
    }
  }

  back() {
    // au premier lancement, le pseudo est obligatoire
    return !this.params.edit;
  }
}
