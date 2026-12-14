// Commandes tactiles (téléphone, tablette) : joystick de direction à gauche,
// gaz / frein / frein à main à droite, et petits boutons reset, caméra, pause en haut.
// Plusieurs doigts à la fois : chaque zone suit son propre pointeur.

import { h } from './dom.js';

export class TouchControls {
  constructor(ui) {
    this.ui = ui;
    this.input = ui.game.input;
    this.visible = false;
    this.stickId = null;
    this.stickOrigin = 0;
    this.el = this._build();
    ui.hudLayer.append(this.el);
  }

  _build() {
    this.knob = h('span.stick-knob');
    this.stick = h('div.touch-stick', { 'aria-label': 'Direction' }, h('span.stick-base'), this.knob);
    this._bindStick(this.stick);
    const hold = (label, cls, key) => {
      const b = h(`button.touch-btn.${cls}`, { type: 'button', 'aria-label': label }, label);
      const on = (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        this.input.touch[key] = true;
        b.classList.add('down');
      };
      const off = (e) => {
        e.preventDefault();
        this.input.touch[key] = false;
        b.classList.remove('down');
      };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
      b.addEventListener('lostpointercapture', off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      return b;
    };
    const tap = (label, cls, action) => {
      const b = h(`button.touch-mini.${cls}`, { type: 'button', 'aria-label': label }, label);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.input.pressed.add(action);
      });
      return b;
    };
    return h(
      'div.touch.hidden',
      this.stick,
      h('div.touch-pedals', hold('Nitro', 'nitro', 'nitro'), hold('Frein à main', 'handbrake', 'handbrake'), hold('Frein', 'brake', 'brake'), hold('Gaz', 'throttle', 'throttle')),
      h('div.touch-top', tap('Replacer', 'reset', 'reset'), tap('Caméra', 'camera', 'camera'), tap('Pause', 'pause', 'pause')),
    );
  }

  _bindStick(zone) {
    const radius = 56;
    const move = (e) => {
      if (e.pointerId !== this.stickId) return;
      const dx = Math.max(-radius, Math.min(radius, e.clientX - this.stickOrigin));
      this.knob.style.transform = `translateX(${dx}px)`;
      const v = dx / radius;
      // petite zone morte au centre, puis réponse progressive
      this.input.touch.steer = Math.abs(v) < 0.08 ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - 0.08) / 0.92);
    };
    const end = (e) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      this.input.touch.steer = 0;
      this.knob.style.transform = '';
      zone.classList.remove('active');
    };
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.stickId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      const r = zone.getBoundingClientRect();
      this.stickOrigin = r.left + r.width / 2;
      zone.classList.add('active');
      move(e);
    });
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  setVisible(v) {
    v = v && this.input.isTouchDevice;
    if (v === this.visible) return;
    this.visible = v;
    this.el.classList.toggle('hidden', !v);
    if (!v) this.input.releaseAll();
  }
}
