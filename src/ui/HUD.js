// HUD de conduite (Frontend Design + Game Forge · threejs-game-ui-designer) :
// - vitesse en grands chiffres fins, rapport et jauge en tirets de marquage routier ;
// - score de drift et multiplicateur de combo, au centre en haut ;
// - NeoCoins en haut à droite, mini-carte en bas à gauche ;
// - en course : chrono à la milliseconde, tour, point de passage et écart (vert en avance, rouge en retard).
// Le DOM n'est modifié que lorsqu'une valeur affichée change.

import { h, coinIcon } from './dom.js';
import { Minimap } from './Minimap.js';
import { formatTime, formatDelta, formatNumber } from '../utils/math.js';

const DASHES = 16;

export class HUD {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.cache = {};
    this.el = this._build();
    ui.hudLayer.append(this.el);
    this.minimap = new Minimap(this.mapCanvas, this.game.world.data, { structures: this.game.world.props.layout.structures });
    this.minimap.markers = this.game.race.entries.markers;
    this._resize();
    window.addEventListener('resize', () => this._resize());
    this.flashTimer = 0;
    this.gapTimer = 0;
    this.visible = false;
    this.el.classList.add('hidden'); // affiché seulement en conduite
    this._bind();
  }

  _build() {
    this.speedValue = h('span.speed-value', '0');
    this.gearValue = h('span.gear-value', 'N');
    this.nitroFill = h('i.nitro-fill');
    this.stars = Array.from({ length: 5 }, () => h('span.star', '★'));
    this.starsEl = h('div.hud-wanted', { 'aria-label': 'Niveau de recherche' }, this.stars);
    this.nitroBar = h('div.nitro', { title: 'Nitro (Maj)' }, h('span.nitro-label', 'Nitro'), h('span.nitro-track', this.nitroFill));
    this.dashes = Array.from({ length: DASHES }, (_, i) => h('i', { style: { height: `${8 + i * 1.6}px` } }));
    this.coinValue = h('span', '0');
    this.coinPop = h('span.coin-pop');
    this.driftPoints = h('span.drift-points');
    this.driftMult = h('span.drift-mult');
    this.driftGrace = h('span.drift-grace-fill');
    this.driftBox = h('div.hud-drift', { 'aria-hidden': 'true' }, h('div.drift-row', this.driftPoints, this.driftMult), h('div.drift-grace', this.driftGrace), h('div.drift-note'));
    this.driftNote = this.driftBox.querySelector('.drift-note');
    this.timer = h('span.race-timer', '0:00.000');
    this.raceInfo = h('span.race-info');
    this.gap = h('span.race-gap');
    this.racePos = h('span.race-pos');
    this.racePanel = h('div.hud-race', h('div.race-name'), this.timer, h('div.race-sub', this.racePos, this.raceInfo, this.gap));
    this.roomChip = h('div.hud-room');
    this.raceName = this.racePanel.querySelector('.race-name');
    this.center = h('div.hud-center', { 'aria-live': 'assertive' });
    this.hint = h('div.hud-hint');
    this.fps = import.meta.env.DEV ? h('div.hud-fps') : null;
    this.mapCanvas = h('canvas.hud-map', { title: 'Carte complète (M)', onclick: () => this.ui.open('map') });
    return h(
      'div.hud',
      h('div.hud-coins', coinIcon(18), this.coinValue, this.coinPop),
      this.starsEl,
      this.racePanel,
      this.roomChip,
      this.driftBox,
      this.center,
      this.hint,
      this.mapCanvas,
      h('div.hud-speed', this.nitroBar, h('div.speed-dashes', this.dashes), h('div.speed-row', this.speedValue, h('span.speed-unit', 'km/h'), this.gearValue)),
      this.fps,
    );
  }

  _resize() {
    const small = Math.min(window.innerWidth, window.innerHeight) < 520;
    this.minimap.resize(small ? 112 : 168);
  }

  _bind() {
    const g = this.game;
    g.wallet.onChange((balance, delta) => {
      if (delta > 0) this._coinPop(delta);
    });
    g.drift.on('bank', (points) => this._driftNote(`+${formatNumber(points)}`, 'bank'));
    g.drift.on('crash', (lost) => lost > 0 && this._driftNote('Combo perdu', 'lost'));
    g.drift.on('combo', (m) => {
      this.driftMult.classList.remove('bump');
      void this.driftMult.offsetWidth;
      this.driftMult.classList.add('bump');
      if (m >= 4) g.cameraRig.punchFov(1.5);
    });
    const r = g.race;
    r.on('start', ({ race, laps }) => {
      this.raceName.textContent = race.name;
      this.laps = laps;
      this._setGap(null);
      this.center.textContent = '';
    });
    r.on('countdown', (n) => this._big(String(n), 'count'));
    r.on('go', () => this._big('Partez', 'go', 900));
    r.on('split', (e) => {
      if (e.delta !== null && e.delta !== undefined) this._setGap(e.delta);
    });
    r.on('lap', (e) => {
      if (e.delta !== null && e.delta !== undefined) this._setGap(e.delta);
      if (e.lap <= e.laps) this._big(e.lap === e.laps ? 'Dernier tour' : `Tour ${e.lap}`, 'lap', 1400);
    });
    r.on('finish', (res) => this._big(res.isBest ? 'Nouveau record' : 'Arrivée', 'finish', 2200));
    r.on('abort', () => this._setGap(null));
  }

  _coinPop(amount) {
    this.coinPop.textContent = `+${amount}`;
    this.coinPop.classList.remove('show');
    void this.coinPop.offsetWidth;
    this.coinPop.classList.add('show');
  }

  _driftNote(text, kind) {
    this.driftNote.textContent = text;
    this.driftNote.className = `drift-note ${kind}`;
    void this.driftNote.offsetWidth;
    this.driftNote.classList.add('show');
  }

  /** Annonce d'une cascade à l'atterrissage. */
  stunt(title, detail, coins, kind) {
    const lines = [h(`span.stunt-title.${kind}`, title)];
    if (detail) lines.push(h('span.stunt-detail', detail));
    if (coins) lines.push(h('span.stunt-coins', `+${coins} NeoCoins`));
    this.center.replaceChildren(h('div.stunt', lines));
    clearTimeout(this._bigTimer);
    this._bigTimer = setTimeout(() => this.center.replaceChildren(), 2600);
  }

  /** Niveau de recherche en hausse. */
  wanted(stars, reason) {
    this.starsEl.classList.remove('bump');
    void this.starsEl.offsetWidth;
    this.starsEl.classList.add('bump');
    if (reason) this.game.ui.toast?.(`${reason} : ${stars} étoile${stars > 1 ? 's' : ''}`);
  }

  /** Rappel des commandes en l'air (les deux premiers sauts). */
  airHint() {
    const touch = this.game.input.lastDevice === 'touch';
    const pad = this.game.input.lastDevice === 'gamepad';
    this.hint.textContent = touch
      ? 'En l’air : pédales pour les saltos, direction pour tourner, frein à main + direction pour un tonneau'
      : pad
        ? 'En l’air : gâchettes pour les saltos, stick pour tourner, A + stick pour un tonneau'
        : 'En l’air : Z / S saltos · Q / D rotation · Espace + Q / D tonneau';
    this.hint.classList.add('show');
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => {
      if (!this.cache.zoneShown) this.hint.classList.remove('show');
    }, 3500);
  }

  _big(text, kind, duration = 0) {
    this.center.replaceChildren(h(`span.big.${kind}`, text));
    clearTimeout(this._bigTimer);
    if (duration) this._bigTimer = setTimeout(() => this.center.replaceChildren(), duration);
  }

  _setGap(delta) {
    if (delta === null) {
      this.gap.textContent = '';
      this.gap.className = 'race-gap';
      return;
    }
    this.gap.textContent = formatDelta(delta);
    this.gap.className = `race-gap ${delta <= 0 ? 'ahead' : 'behind'}`;
    this.gapTimer = 4;
  }

  setVisible(v) {
    if (v === this.visible) return;
    this.visible = v;
    this.el.classList.toggle('hidden', !v);
  }

  _set(key, el, value, prop = 'textContent') {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    el[prop] = value;
  }

  update(dt) {
    const g = this.game;
    const car = g.carPhysics;
    // NeoCoins (toujours à jour, même quand le HUD est masqué derrière un menu)
    this._set('coins', this.coinValue, formatNumber(g.wallet.balance));
    if (!this.visible) return;

    // vitesse, rapport et jauge
    const kmh = Math.round(car.speed * 3.6);
    this._set('speed', this.speedValue, String(kmh));
    const gear = car.gear < 0 ? 'R' : car.speed < 0.6 && g.input.state.throttle === 0 ? 'N' : String(car.gear);
    this._set('gear', this.gearValue, gear);
    // jauge de nitro (largeur par pas de 1 %)
    const tank = Math.round(car.nitro * 100);
    if (this.cache.nitro !== tank) {
      this.cache.nitro = tank;
      this.nitroFill.style.transform = `scaleX(${tank / 100})`;
      this.nitroBar.classList.toggle('empty', tank < 3);
      this.nitroBar.classList.toggle('full', tank >= 100);
    }
    if (this.cache.nitroOn !== car.nitroOn) {
      this.cache.nitroOn = car.nitroOn;
      this.nitroBar.classList.toggle('on', car.nitroOn);
    }
    const lit = Math.round(Math.min(1, car.speed / car.p.topSpeed) * DASHES);
    const red = car.rpm > 6600;
    const gaugeKey = `${lit}${red}`;
    if (this.cache.gauge !== gaugeKey) {
      this.cache.gauge = gaugeKey;
      this.dashes.forEach((d, i) => {
        d.className = i < lit ? (red && i >= lit - 3 ? 'on red' : 'on') : '';
      });
    }

    // drift
    const d = g.drift;
    const pending = d.pending;
    const showDrift = d.inCombo && pending > 0;
    this._set('driftOn', this.driftBox, showDrift ? 'hud-drift on' : 'hud-drift', 'className');
    if (showDrift) {
      this._set('driftPts', this.driftPoints, formatNumber(pending));
      this._set('driftMult', this.driftMult, d.multiplier > 1 ? `×${d.multiplier}` : '');
      const grace = d.active ? 1 : Math.max(0, d.grace / 1.8);
      this.driftGrace.style.transform = `scaleX(${grace.toFixed(3)})`;
    }
    if (d.inZone && !this.cache.zoneShown) {
      this.cache.zoneShown = true;
      this.hint.textContent = 'Zone de drift : points doublés';
      this.hint.classList.add('show');
    } else if (!d.inZone && this.cache.zoneShown) {
      this.cache.zoneShown = false;
      this.hint.classList.remove('show');
    }

    // course
    const r = g.race;
    const racing = r.active;
    this._set('racing', this.racePanel, racing ? 'hud-race on' : 'hud-race', 'className');
    if (racing) {
      this._set('timer', this.timer, formatTime(r.state === 'countdown' ? 0 : r.time));
      const total = r.gates ? r.gates.length : 0;
      const passed = r.checkpoints.next;
      const perLap = total / (r.track.laps || 1);
      const info =
        r.track.laps > 1
          ? `Tour ${Math.min(r.lap, r.track.laps)}/${r.track.laps}   Point ${Math.min(passed - (r.lap - 1) * perLap + 1, perLap)}/${perLap}`
          : `Point ${Math.min(passed + 1, total)}/${total}`;
      this._set('raceInfo', this.raceInfo, info);
      if (this.gapTimer > 0) {
        this.gapTimer -= dt;
        if (this.gapTimer <= 0) this._setGap(null);
      }
      // course à plusieurs : place en direct
      let pos = '';
      if (r.multi && g.multi.race?.id === r.multi) {
        const list = g.multi.standings();
        const i = list.findIndex((e) => e.me);
        if (i >= 0 && list.length > 1) pos = `${i + 1}${i ? 'e' : 'er'}/${list.length}`;
      }
      this._set('racePos', this.racePos, pos);
      const next = r.checkpoints.nextGate;
      this.minimap.target = next && r.state !== 'finished' ? { x: next.x, z: next.z } : null;
    } else {
      this.minimap.target = null;
    }

    // salon multijoueur : code et nombre de pilotes, autres voitures sur la mini-carte
    const m = g.multi;
    const n = m.connected ? m.room.players.length : 0;
    this._set('room', this.roomChip, m.connected ? `Salon ${m.code}  ·  ${n} pilote${n > 1 ? 's' : ''}` : '');
    this.minimap.others = m.connected ? m.remote.positions() : [];
    this.minimap.police = g.city ? g.city.police.positions() : [];

    // étoiles de recherche (elles clignotent quand la police a perdu la trace)
    const police = g.city?.police;
    const lvl = police ? police.stars : 0;
    const wantedKey = `${lvl}${police?.searching ? 's' : ''}`;
    if (this.cache.wanted !== wantedKey) {
      this.cache.wanted = wantedKey;
      this.stars.forEach((st, i) => st.classList.toggle('on', i < lvl));
      this.starsEl.classList.toggle('show', lvl > 0);
      this.starsEl.classList.toggle('searching', Boolean(police?.searching));
    }

    // mini-carte (avant de la voiture vers le haut)
    const p = car.currPos;
    const f = car.heading(this._fwd || (this._fwd = car.heading()));
    this.minimap.draw(p, -Math.atan2(f.x, -f.z));

    if (this.fps) this._set('fps', this.fps, `${Math.round(g.loop.fps)} i/s`);
  }
}
