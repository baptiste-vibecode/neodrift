// Commandes tactiles (téléphone, tablette).
// - Direction, au choix dans les options :
//   « stick »   joystick flottant : il apparaît sous le pouce, n'importe où dans la moitié gauche ;
//   « buttons » deux grosses flèches gauche / droite ;
//   « tilt »    inclinaison du téléphone, comme un volant (accéléromètre).
// - Pédales à droite : gaz, frein, frein à main, nitro (avec sa jauge). On peut glisser le pouce
//   d'une pédale à l'autre sans le lever, comme sur une vraie console.
// - Option « accélération auto » : la voiture accélère seule, le pouce droit sert à freiner/drifter.
// - Boutons du haut : replacer, caméra, carte, pause.
// - Petite vibration à l'appui (Android) et invitation à tourner le téléphone en portrait.

import { h } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';

/** Garde le doigt attaché à la zone même s'il en sort (sans planter si le pointeur a disparu). */
function capture(el, e) {
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    /* pointeur déjà relâché */
  }
}

/** Petite icône SVG (chemins dans un carré de 24). */
function icon(paths, cls = '') {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', `ti ${cls}`);
  for (const d of paths) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}

const ICONS = {
  gas: ['M12 4 L19 12 H15 V20 H9 V12 H5 Z'],
  brake: ['M5 7 H19 V17 H5 Z', 'M8 10 H16 M8 14 H16'],
  handbrake: ['M7 20 L15 6', 'M12.5 4 L17.5 7 L16 9.5 L11 6.5 Z', 'M5 20 H11'],
  nitro: ['M12 2 C13 7 18 9 18 14 A6 6 0 0 1 6 14 C6 11 8 9 9 7 C9.5 9.5 11 10.5 12 10.5 C12.5 8 11.5 5 12 2 Z'],
  left: ['M15 4 L7 12 L15 20'],
  right: ['M9 4 L17 12 L9 20'],
  reset: ['M5 12 A7 7 0 1 0 8 6.3', 'M4 4 V9 H9'],
  camera: ['M3 8 H7 L9 5 H15 L17 8 H21 V19 H3 Z', 'M12 10 A3.5 3.5 0 1 0 12 17 A3.5 3.5 0 1 0 12 10 Z'],
  map: ['M3 6 L9 4 L15 6 L21 4 V18 L15 20 L9 18 L3 20 Z', 'M9 4 V18 M15 6 V20'],
  pause: ['M8 5 V19 M16 5 V19'],
  rotate: ['M7 3 H17 V21 H7 Z', 'M20 9 A8 8 0 0 1 20 15', 'M18.5 14 L20 15.5 L21.5 13.5'],
};

const PEDALS = [
  ['nitro', 'Nitro'],
  ['handbrake', 'Frein à main'],
  ['brake', 'Frein'],
  ['throttle', 'Gaz'],
];

export class TouchControls {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.input = ui.game.input;
    this.visible = false;
    this.stickId = null;
    this.stickX = 0;
    this.stickY = 0;
    this.pedalPointers = new Map(); // pointeur → touche de pédale sous le doigt
    this.steerPointers = new Map(); // pointeur → -1 / +1 (flèches)
    this.tilt = { on: false, zero: null, value: 0 };
    this.rotateDismissed = false;
    this.el = this._build();
    ui.hudLayer.append(this.el);
    this.applyOptions();
    window.addEventListener('devicemotion', (e) => this._onMotion(e));
  }

  get opts() {
    return this.game.saves.data.options;
  }

  _build() {
    // joystick flottant
    this.knob = h('span.stick-knob');
    this.stickBase = h('span.stick-base', this.knob);
    this.stickZone = h('div.touch-stick', { 'aria-label': 'Direction' }, this.stickBase);
    this._bindStick(this.stickZone);

    // flèches
    const arrow = (dir, label) => h(`button.touch-btn.arrow.${dir < 0 ? 'left' : 'right'}`, { type: 'button', 'aria-label': label, 'data-dir': dir }, icon(ICONS[dir < 0 ? 'left' : 'right']));
    this.arrows = h('div.touch-arrows', arrow(-1, 'Tourner à gauche'), arrow(1, 'Tourner à droite'));
    this._bindArrows(this.arrows);

    // pédales
    this.pedalEls = {};
    this.nitroRing = h('span.nitro-ring');
    for (const [key, label] of PEDALS) {
      const glyph = icon(ICONS[key === 'throttle' ? 'gas' : key]);
      this.pedalEls[key] = h(`button.touch-btn.${key}`, { type: 'button', 'aria-label': label, 'data-key': key }, key === 'nitro' ? this.nitroRing : null, glyph, h('span.tb-label', label === 'Frein à main' ? 'Drift' : label));
    }
    this.pedals = h('div.touch-pedals', Object.values(this.pedalEls));
    this._bindPedals(this.pedals);

    // boutons du haut
    const tap = (label, name, action) => {
      const b = h(`button.touch-mini.${name}`, { type: 'button', 'aria-label': label }, icon(ICONS[name]));
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this._buzz(6);
        if (action === 'map') this.ui.open('map');
        else this.input.pressed.add(action);
      });
      return b;
    };

    // invitation à passer en paysage
    this.rotateHint = h(
      'button.rotate-hint',
      { type: 'button', onclick: () => {
        this.rotateDismissed = true;
        this.rotateHint.classList.add('gone');
      } },
      icon(ICONS.rotate),
      h('span', 'Tourne ton téléphone pour mieux voir la route'),
    );

    return h(
      'div.touch.hidden',
      this.stickZone,
      this.arrows,
      this.pedals,
      h('div.touch-top', tap('Replacer la voiture', 'reset', 'reset'), tap('Changer de caméra', 'camera', 'camera'), tap('Carte', 'map', 'map'), tap('Pause', 'pause', 'pause')),
      this.rotateHint,
    );
  }

  /** Réglages des options (mode de direction, taille, accélération auto). */
  applyOptions() {
    const o = this.opts;
    const mode = o.steering || 'stick';
    this.el.dataset.steer = mode;
    this.el.dataset.size = o.touchSize || 'm';
    this.el.classList.toggle('auto-gas', !!o.autoThrottle);
    this.tilt.on = mode === 'tilt';
    this.tilt.zero = null; // recalibré à la prochaine mesure
    this._releaseSteer();
  }

  /** Inclinaison : l'iPhone demande la permission (à appeler depuis un appui). */
  static async askTiltPermission() {
    const DM = window.DeviceMotionEvent;
    if (DM && typeof DM.requestPermission === 'function') {
      try {
        return (await DM.requestPermission()) === 'granted';
      } catch {
        return false;
      }
    }
    return 'DeviceMotionEvent' in window;
  }

  /** Recentre le volant inclinable sur la position actuelle du téléphone. */
  recenterTilt() {
    this.tilt.zero = null;
  }

  _onMotion(e) {
    if (!this.tilt.on || !this.visible) return;
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    // composante de la gravité le long de l'écran (gauche-droite), selon l'orientation
    const angle = (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0;
    const a = ((angle % 360) + 360) % 360;
    let v = a === 90 ? g.y : a === 270 ? -g.y : a === 180 ? g.x : -g.x;
    if (/iphone|ipad|ipod|macintosh/i.test(navigator.userAgent)) v = -v; // iOS inverse le signe
    if (this.tilt.zero === null) this.tilt.zero = v;
    // ±25° environ pour un braquage complet, petite zone morte
    const raw = (v - this.tilt.zero) / 4.1;
    const dead = 0.06;
    const s = Math.abs(raw) < dead ? 0 : Math.sign(raw) * Math.min(1, (Math.abs(raw) - dead) / (1 - dead));
    this.tilt.value += (s - this.tilt.value) * 0.5; // lissage
    this.input.touch.steer = Math.abs(this.tilt.value) < 0.02 ? 0 : this.tilt.value;
  }

  _buzz(ms) {
    if (this.opts.haptics !== false && navigator.vibrate) navigator.vibrate(ms);
  }

  // --- Joystick flottant --------------------------------------------------------------------

  _bindStick(zone) {
    const radius = 54;
    const move = (e) => {
      if (e.pointerId !== this.stickId) return;
      const dx = Math.max(-radius, Math.min(radius, e.clientX - this.stickX));
      this.knob.style.transform = `translate(${dx}px, 0)`;
      const v = dx / radius;
      // petite zone morte, puis réponse progressive (plus précise près du centre)
      const m = Math.abs(v) < 0.07 ? 0 : (Math.abs(v) - 0.07) / 0.93;
      this.input.touch.steer = Math.sign(v) * Math.min(1, m * (0.55 + 0.45 * m));
    };
    const end = (e) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      this.input.touch.steer = 0;
      this.knob.style.transform = '';
      zone.classList.remove('active');
      this.stickBase.style.left = '';
      this.stickBase.style.top = '';
    };
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.stickId !== null) return;
      this.stickId = e.pointerId;
      capture(zone, e);
      const r = zone.getBoundingClientRect();
      // la base vient se placer sous le pouce
      this.stickX = e.clientX;
      this.stickY = e.clientY;
      this.stickBase.style.left = `${e.clientX - r.left}px`;
      this.stickBase.style.top = `${e.clientY - r.top}px`;
      zone.classList.add('active');
      move(e);
    });
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
  }

  // --- Flèches gauche / droite --------------------------------------------------------------

  _bindArrows(box) {
    const btns = [...box.children];
    const update = () => {
      let s = 0;
      for (const d of this.steerPointers.values()) s += d;
      this.input.touch.steer = Math.max(-1, Math.min(1, s));
      for (const b of btns) b.classList.toggle('down', [...this.steerPointers.values()].includes(Number(b.dataset.dir)));
    };
    const pick = (e) => {
      for (const b of btns) {
        const r = b.getBoundingClientRect();
        if (e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 30 && e.clientY <= r.bottom + 30) return Number(b.dataset.dir);
      }
      return 0;
    };
    box.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(box, e);
      const d = pick(e);
      if (d) this._buzz(8);
      this.steerPointers.set(e.pointerId, d);
      update();
    });
    box.addEventListener('pointermove', (e) => {
      if (!this.steerPointers.has(e.pointerId)) return;
      const d = pick(e);
      if (d !== this.steerPointers.get(e.pointerId)) {
        this.steerPointers.set(e.pointerId, d);
        update();
      }
    });
    const up = (e) => {
      if (!this.steerPointers.delete(e.pointerId)) return;
      update();
    };
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);
    box.addEventListener('lostpointercapture', up);
    box.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _releaseSteer() {
    this.steerPointers.clear();
    this.stickId = null;
    this.input.touch.steer = 0;
    this.tilt.value = 0;
    this.knob.style.transform = '';
    this.stickZone.classList.remove('active');
    for (const b of this.arrows.children) b.classList.remove('down');
  }

  // --- Pédales (le pouce peut glisser d'une pédale à l'autre) -------------------------------

  _bindPedals(box) {
    const keyAt = (x, y) => {
      let best = null;
      let bestD = 46; // tolérance autour des boutons
      for (const [key, b] of Object.entries(this.pedalEls)) {
        if (b.offsetParent === null) continue;
        const r = b.getBoundingClientRect();
        const dx = Math.max(r.left - x, 0, x - r.right);
        const dy = Math.max(r.top - y, 0, y - r.bottom);
        const d = Math.hypot(dx, dy);
        if (d < bestD) {
          bestD = d;
          best = key;
        }
      }
      return best;
    };
    const sync = () => {
      const held = new Set(this.pedalPointers.values());
      for (const [key] of PEDALS) {
        const on = held.has(key);
        this.input.touch[key] = on;
        this.pedalEls[key].classList.toggle('down', on);
      }
    };
    box.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(box, e);
      const key = keyAt(e.clientX, e.clientY);
      this.pedalPointers.set(e.pointerId, key);
      if (key) this._buzz(key === 'nitro' ? 14 : 8);
      sync();
    });
    box.addEventListener('pointermove', (e) => {
      if (!this.pedalPointers.has(e.pointerId)) return;
      const key = keyAt(e.clientX, e.clientY);
      if (key !== this.pedalPointers.get(e.pointerId)) {
        this.pedalPointers.set(e.pointerId, key);
        if (key) this._buzz(5);
        sync();
      }
    });
    const up = (e) => {
      if (!this.pedalPointers.delete(e.pointerId)) return;
      sync();
    };
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);
    box.addEventListener('lostpointercapture', up);
    box.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Chaque image : jauge de nitro, accélération auto. */
  update() {
    if (!this.visible) return;
    const car = this.game.carPhysics;
    const n = Math.round(car.nitro * 100);
    if (n !== this._nitro) {
      this._nitro = n;
      this.nitroRing.style.setProperty('--fill', `${n}%`);
      this.pedalEls.nitro.classList.toggle('empty', n < 8);
    }
    this.input.touch.auto = !!this.opts.autoThrottle;
  }

  setVisible(v) {
    v = v && this.input.isTouchDevice;
    if (v === this.visible) return;
    this.visible = v;
    this.el.classList.toggle('hidden', !v);
    document.documentElement.classList.toggle('touch-ui', v);
    if (!v) {
      this.pedalPointers.clear();
      this._releaseSteer();
      this.input.touch.auto = false;
      this.input.releaseAll();
    } else {
      this.tilt.zero = null;
    }
  }
}
