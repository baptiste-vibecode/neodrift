// Entrées du joueur : clavier, manette et écran tactile.
// Tout est converti en « intentions » communes (accélérer, freiner, tourner…), si bien que
// le reste du jeu ne sait jamais d'où vient la commande.

const KEY_BINDINGS = {
  throttle: ['KeyW', 'KeyZ', 'ArrowUp'], // Z (AZERTY) ; W couvre aussi les claviers QWERTY
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'KeyQ', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  handbrake: ['Space'],
  reset: ['KeyR'],
  camera: ['KeyC'],
  pause: ['Escape', 'KeyP'],
  horn: ['KeyH'],
  map: ['KeyM'],
  nitro: ['ShiftLeft', 'ShiftRight', 'KeyN'],
};

// Boutons de la manette au format « standard » du navigateur
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const STICK_DEADZONE = 0.16;

/** Intentions ponctuelles (déclenchées une fois par appui). */
const ACTIONS = ['reset', 'camera', 'pause', 'horn', 'map'];

export class Input {
  constructor() {
    // Valeurs continues de conduite
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    this.keys = new Set();
    this.pressed = new Set(); // actions déclenchées depuis la dernière lecture
    this.touch = { throttle: false, brake: false, handbrake: false, nitro: false, steer: 0, auto: false };
    this.haptics = true; // vibrations du téléphone (option)
    this.padPrev = [];
    this.lastDevice = 'keyboard'; // 'keyboard' | 'gamepad' | 'touch'
    this.enabled = true; // désactivé pendant le compte à rebours et dans les menus
    this.menuListeners = new Set(); // navigation dans les menus (flèches, validation, retour)
    this.isTouchDevice = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = () => this.releaseAll();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.releaseAll();
    });
  }

  releaseAll() {
    this.keys.clear();
    this.touch.throttle = false;
    this.touch.brake = false;
    this.touch.handbrake = false;
    this.touch.nitro = false;
    this.touch.steer = 0;
  }

  _onKeyDown(e) {
    // On ne capture pas les touches quand le joueur écrit dans un champ (pseudo, code de sauvegarde)
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    this.lastDevice = 'keyboard';
    if (!e.repeat) {
      for (const action of ACTIONS) {
        if (KEY_BINDINGS[action].includes(e.code)) this.pressed.add(action);
      }
      const nav = keyToMenu(e.code);
      if (nav) this._emitMenu(nav, e);
    }
    if (isGameKey(e.code)) e.preventDefault(); // évite le défilement de la page (espace, flèches)
    this.keys.add(e.code);
  }

  _onKeyUp(e) {
    this.keys.delete(e.code);
  }

  _emitMenu(action, event) {
    for (const fn of this.menuListeners) fn(action, event);
  }

  /** Abonnement à la navigation de menu : 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back'. */
  onMenu(fn) {
    this.menuListeners.add(fn);
    return () => this.menuListeners.delete(fn);
  }

  _keyActive(action) {
    return KEY_BINDINGS[action].some((code) => this.keys.has(code));
  }

  /** À appeler une fois par image : lit la manette et combine toutes les sources. */
  update() {
    let throttle = this._keyActive('throttle') ? 1 : 0;
    let brake = this._keyActive('brake') ? 1 : 0;
    let steer = (this._keyActive('right') ? 1 : 0) - (this._keyActive('left') ? 1 : 0);
    let handbrake = this._keyActive('handbrake');
    let nitro = this._keyActive('nitro');

    // Manette
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const b = pad.buttons;
      const val = (i) => (b[i] ? b[i].value : 0);
      const down = (i) => Boolean(b[i] && b[i].pressed);
      const prev = this.padPrev[pad.index] || [];
      const justDown = (i) => down(i) && !prev[i];

      const rt = val(PAD.RT);
      const lt = val(PAD.LT);
      let sx = pad.axes[0] || 0;
      if (Math.abs(sx) < STICK_DEADZONE) sx = 0;
      else sx = Math.sign(sx) * ((Math.abs(sx) - STICK_DEADZONE) / (1 - STICK_DEADZONE));

      if (rt > 0.05 || lt > 0.05 || sx !== 0 || down(PAD.A)) this.lastDevice = 'gamepad';
      throttle = Math.max(throttle, rt);
      brake = Math.max(brake, lt);
      if (sx !== 0) steer = sx;
      handbrake = handbrake || down(PAD.A);
      nitro = nitro || down(PAD.RB) || down(PAD.LB);

      if (justDown(PAD.Y)) this.pressed.add('reset');
      if (justDown(PAD.B)) this.pressed.add('camera');
      if (justDown(PAD.START)) this.pressed.add('pause');
      if (justDown(PAD.X)) this.pressed.add('horn');
      if (justDown(PAD.SELECT)) this.pressed.add('map');

      // Navigation dans les menus à la manette (croix, stick, A pour valider, B pour revenir)
      const stickDir = (axis, neg, pos) => {
        const key = `axis${axis}`;
        const v = pad.axes[axis] || 0;
        const state = v < -0.6 ? neg : v > 0.6 ? pos : null;
        const before = prev[key];
        prev[key] = state;
        return state && state !== before ? state : null;
      };
      const navs = [
        justDown(PAD.UP) && 'up',
        justDown(PAD.DOWN) && 'down',
        justDown(PAD.LEFT) && 'left',
        justDown(PAD.RIGHT) && 'right',
        justDown(PAD.A) && 'confirm',
        justDown(PAD.B) && 'back',
        justDown(PAD.START) && 'start',
        stickDir(1, 'up', 'down'),
        stickDir(0, 'left', 'right'),
      ].filter(Boolean);
      for (const n of navs) this._emitMenu(n, null);

      const snapshot = b.map((btn) => btn.pressed);
      snapshot.axis0 = prev.axis0;
      snapshot.axis1 = prev.axis1;
      this.padPrev[pad.index] = snapshot;
    }

    // Commandes tactiles
    if (this.touch.throttle || this.touch.brake || this.touch.handbrake || this.touch.steer !== 0) {
      this.lastDevice = 'touch';
    }
    if (this.touch.throttle) throttle = 1;
    // accélération auto (téléphone) : coupée tant que le frein est appuyé (freinage, marche arrière)
    if (this.touch.auto && !this.touch.brake && this.enabled) throttle = Math.max(throttle, 1);
    if (this.touch.brake) brake = 1;
    if (this.touch.handbrake) handbrake = true;
    if (this.touch.nitro) nitro = true;
    if (this.touch.steer !== 0) steer = this.touch.steer;

    if (!this.enabled) {
      throttle = 0;
      brake = 0;
      steer = 0;
      handbrake = false;
      nitro = false;
    }
    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.steer = Math.max(-1, Math.min(1, steer));
    this.state.handbrake = handbrake;
    this.state.nitro = nitro;
  }

  /** Renvoie vrai une seule fois après un appui sur l'action demandée. */
  consume(action) {
    if (this.pressed.has(action)) {
      this.pressed.delete(action);
      return true;
    }
    return false;
  }

  clearActions() {
    this.pressed.clear();
  }

  /** Vibration de la manette (si disponible). */
  rumble(durationMs, strong = 0.6, weak = 0.3) {
    // téléphone : vibration courte pour les chocs (Android ; l'iPhone l'ignore)
    if (this.lastDevice === 'touch' && this.haptics && navigator.vibrate && strong >= 0.3) navigator.vibrate(Math.min(120, durationMs * 0.5));
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      const actuator = pad && pad.vibrationActuator;
      if (!actuator || !actuator.playEffect) continue;
      actuator
        .playEffect('dual-rumble', { duration: durationMs, strongMagnitude: strong, weakMagnitude: weak })
        .catch(() => {});
    }
  }
}

function isGameKey(code) {
  return (
    code === 'Space' ||
    code === 'ArrowUp' ||
    code === 'ArrowDown' ||
    code === 'ArrowLeft' ||
    code === 'ArrowRight'
  );
}

function keyToMenu(code) {
  switch (code) {
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    case 'Enter':
      return 'confirm';
    case 'Escape':
      return 'back';
    default:
      return null;
  }
}
