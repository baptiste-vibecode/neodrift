// Gestion des écrans (Game Forge · game-ui-ux : pile d'écrans, HUD piloté par événements).
// - Pile d'écrans : l'écran du dessus reçoit la navigation ; « retour » le ferme.
// - Navigation identique à la souris, au clavier, à la manette et au toucher : flèches / croix /
//   stick déplacent le focus vers l'élément le plus proche dans la direction demandée,
//   Entrée / A valident, Échap / B reviennent.
// - Fenêtre de confirmation (avant chaque achat) et messages brefs (gains de NeoCoins).

import { h } from './dom.js';

const FOCUSABLE = 'button:not([disabled]), [data-focus]:not([aria-disabled="true"]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]';

/** Écran de base : chaque écran du jeu en hérite. */
export class Screen {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.el = null;
    // Vue caméra pendant cet écran : 'home' | 'showroom' | null (caméra de conduite)
    this.view = 'home';
    // true : la conduite est suspendue (menus) ; false : la voiture reste pilotable
    this.blocksDriving = true;
  }

  /** Construit l'élément racine. */
  build() {
    return h('section.screen');
  }

  onShow() {}
  onHide() {}
  update() {}
  /** Retour (Échap / B). Renvoie true si l'écran a géré lui-même le retour. */
  back() {
    return false;
  }
}

export class UIManager {
  constructor(game, root) {
    this.game = game;
    this.root = root;
    this.screens = {};
    this.stack = [];
    this.hudLayer = h('div.layer.hud-layer');
    this.screenLayer = h('div.layer.screen-layer');
    this.toastLayer = h('div.layer.toast-layer', { 'aria-live': 'polite' });
    this.modalLayer = h('div.layer.modal-layer');
    root.append(this.hudLayer, this.screenLayer, this.toastLayer, this.modalLayer);
    this.modal = null;
    this.listeners = new Set();

    // Le contour de focus ne s'affiche que pour une navigation au clavier ou à la manette
    window.addEventListener('pointermove', () => root.classList.remove('nav-keys'), { passive: true });
    window.addEventListener('pointerdown', () => root.classList.remove('nav-keys'), { passive: true });
    game.input.onMenu((action, event) => this._onMenu(action, event));
  }

  register(name, screen) {
    this.screens[name] = screen;
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  get top() {
    return this.stack[this.stack.length - 1] || null;
  }

  /** Un menu bloque-t-il la conduite ? */
  get blocking() {
    return this.stack.some((s) => s.blocksDriving) || !!this.modal;
  }

  /** Vue caméra demandée par l'écran du dessus. */
  get view() {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      if (this.stack[i].view) return this.stack[i].view;
      if (!this.stack[i].blocksDriving) return null;
    }
    return null;
  }

  _changed() {
    this.game.input.clearActions();
    for (const fn of this.listeners) fn(this.top);
  }

  /** Ouvre un écran par-dessus les autres. */
  open(name, params) {
    const screen = this.screens[name];
    if (!screen) throw new Error(`Écran inconnu : ${name}`);
    if (this.stack.includes(screen)) this._remove(screen);
    const prev = this.top;
    if (prev) prev.el.classList.add('covered');
    screen.params = params || {};
    screen.el = screen.build(screen.params);
    screen.el.classList.add('screen');
    this.screenLayer.append(screen.el);
    this.stack.push(screen);
    screen.onShow(screen.params);
    this._focusFirst(screen.el);
    this._changed();
    return screen;
  }

  /** Remplace toute la pile par un écran (ou la vide si `name` est absent). */
  reset(name, params) {
    while (this.stack.length) this._remove(this.top);
    if (name) return this.open(name, params);
    this._changed();
    return null;
  }

  /** Ferme l'écran du dessus. */
  close() {
    const s = this.top;
    if (!s) return;
    this._remove(s);
    const next = this.top;
    if (next) {
      next.el.classList.remove('covered');
      next.onReturn?.();
      this._focusFirst(next.el, next.lastFocus);
    }
    this._changed();
  }

  _remove(screen) {
    const i = this.stack.indexOf(screen);
    if (i < 0) return;
    this.stack.splice(i, 1);
    screen.onHide();
    screen.el.remove();
  }

  /** Reconstruit l'écran du dessus (après un achat, un changement d'option…). */
  refresh(screen = this.top) {
    if (!screen || !screen.el) return;
    const active = document.activeElement;
    const key = active && screen.el.contains(active) ? active.dataset.key : null;
    const scrollers = [...screen.el.querySelectorAll('[data-scroll]')].map((e) => e.scrollTop);
    const el = screen.build(screen.params);
    el.classList.add('screen');
    if (screen !== this.top) el.classList.add('covered');
    screen.el.replaceWith(el);
    screen.el = el;
    [...el.querySelectorAll('[data-scroll]')].forEach((e, i) => (e.scrollTop = scrollers[i] || 0));
    const target = key ? el.querySelector(`[data-key="${CSS.escape(key)}"]`) : null;
    if (target && !this.modal) target.focus({ preventScroll: true });
  }

  update(dt) {
    for (const s of this.stack) s.update(dt);
  }

  // --- Focus et navigation -------------------------------------------------------------------

  _scope() {
    if (this.modal) return this.modal;
    return this.top ? this.top.el : null;
  }

  _focusables(scope) {
    return [...scope.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
  }

  _focusFirst(scope, preferred) {
    requestAnimationFrame(() => {
      if (!scope.isConnected) return;
      if (preferred && preferred.isConnected) return preferred.focus({ preventScroll: true });
      const auto = scope.querySelector('[data-autofocus]');
      // focus initial sur le contenu, pas sur le bouton « Retour » (Entrée ne doit pas faire reculer)
      const list = this._focusables(scope);
      const el = auto || list.find((e) => !e.classList.contains('back')) || list[0];
      // pas de clavier virtuel ouvert d'office sur téléphone
      if (el && !(this.game.input.isTouchDevice && el.tagName === 'INPUT' && el.type === 'text')) el.focus({ preventScroll: true });
    });
  }

  _onMenu(action, event) {
    const scope = this._scope();
    if (!scope) return;
    this.root.classList.add('nav-keys');
    const active = document.activeElement;
    const inside = active && scope.contains(active) ? active : null;
    if (action === 'back') {
      event?.preventDefault();
      if (this.modal) return this.modal.cancel();
      const top = this.top;
      if (top && !top.back()) this.close();
      return;
    }
    if (action === 'start') return; // Start ouvre la pause (géré par le jeu)
    if (action === 'confirm') {
      if (!inside) return this._focusFirst(scope);
      event?.preventDefault();
      if (inside.type === 'checkbox') inside.click();
      else if (inside.tagName !== 'INPUT' && inside.tagName !== 'TEXTAREA') inside.click();
      return;
    }
    // Curseurs : gauche / droite changent la valeur
    if (inside && inside.type === 'range' && (action === 'left' || action === 'right')) {
      const step = Number(inside.step) || 1;
      inside.value = String(Number(inside.value) + (action === 'right' ? step : -step));
      inside.dispatchEvent(new Event('input', { bubbles: true }));
      inside.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (!inside) return this._focusFirst(scope);
    const next = this._spatial(inside, action, this._focusables(scope));
    if (next) {
      next.focus({ preventScroll: false });
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (this.top) this.top.lastFocus = next;
    }
  }

  /** Élément focusable le plus proche dans une direction (navigation spatiale). */
  _spatial(from, dir, list) {
    const a = from.getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    const v = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
    let best = null;
    let bestScore = Infinity;
    for (const el of list) {
      if (el === from) continue;
      const b = el.getBoundingClientRect();
      if (!b.width && !b.height) continue;
      // distance entre les bords les plus proches selon l'axe demandé
      const bx = b.left + b.width / 2;
      const by = b.top + b.height / 2;
      const along = v[0] ? (v[0] > 0 ? b.left - a.right : a.left - b.right) : v[1] > 0 ? b.top - a.bottom : a.top - b.bottom;
      const centerAlong = (bx - ax) * v[0] + (by - ay) * v[1];
      if (centerAlong <= 4 || along < -Math.min(a.width, a.height) * 0.5) continue;
      const across = v[0] ? Math.max(0, Math.abs(by - ay) - (a.height + b.height) / 2) : Math.max(0, Math.abs(bx - ax) - (a.width + b.width) / 2);
      const score = Math.max(0, along) + across * 3 + Math.abs(v[0] ? by - ay : bx - ax) * 0.1;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }

  // --- Confirmation et messages -------------------------------------------------------------

  /**
   * Fenêtre de confirmation.
   * @returns {Promise<boolean>}
   */
  confirm({ title, text, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false, extra = null }) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const done = (value) => {
        if (!this.modal) return;
        this.modal.remove();
        this.modal = null;
        this.modalLayer.classList.remove('open');
        this.game.input.clearActions();
        if (prevFocus && prevFocus.isConnected) prevFocus.focus({ preventScroll: true });
        resolve(value);
      };
      const titleId = `dlg-${Math.random().toString(36).slice(2)}`;
      const dlg = h(
        'div.dialog',
        { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
        h(`h2#${titleId}`, title),
        text ? h('p', text) : null,
        extra,
        h(
          'div.dialog-actions',
          h('button.btn.ghost', { type: 'button', onclick: () => done(false) }, cancelLabel),
          h(`button.btn${danger ? '.danger' : '.primary'}`, { type: 'button', 'data-autofocus': true, onclick: () => done(true) }, confirmLabel),
        ),
      );
      dlg.cancel = () => done(false);
      this.modal = dlg;
      this.modalLayer.append(dlg);
      this.modalLayer.classList.add('open');
      this._focusFirst(dlg);
    });
  }

  /** Message bref en haut de l'écran. `amount` : gain de NeoCoins affiché avec la pièce. */
  toast(text, { amount = 0, kind = 'info', duration = 2600 } = {}) {
    const el = h(`div.toast.${kind}`, amount ? h('strong.toast-amount', `+${amount}`) : null, h('span', text));
    this.toastLayer.append(el);
    // au plus 4 messages à la fois
    while (this.toastLayer.children.length > 4) this.toastLayer.firstChild.remove();
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 400);
    }, duration);
  }
}
