// Son de NeoDrift (Web Audio API).
// - Moteur synthétisé qui suit le régime (RPM) et la charge, avec une voix propre à chaque voiture.
// - Crissement des pneus en glisse, grondement hors route, souffle du vent avec la vitesse.
// - Musique synthwave calme générée en direct (aucun fichier : le jeu reste léger).
// - Effets courts (pièce, checkpoint, départ, choc, menus, klaxons) : fichiers WAV de public/audio.
// Le navigateur n'autorise le son qu'après une action du joueur : `unlock()` est appelé au premier clic/touche.

import { AUDIO } from '../config/settings.js';
import { findCosmetic } from '../config/cosmetics.js';

const SAMPLES = ['coin', 'checkpoint', 'countdown', 'go', 'crash', 'ui-click', 'ui-buy', 'medal', 'finish', 'horn-classic', 'horn-double', 'horn-truck', 'horn-melody'];

// Accords de la musique (fréquences en Hz) : la mineur, fa, do, sol puis fa, sol, mi mineur, la mineur
const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);
const PROGRESSIONS = [
  [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
  [[53, 57, 60], [55, 59, 62], [52, 55, 59], [57, 60, 64]],
];

export class Audio {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.buffers = new Map();
    this.musicVolume = 0.55;
    this.sfxVolume = 0.8;
    this.engineOn = false;
    this.musicOn = false;
    this.voice = AUDIO.engines.pulse;
  }

  /** Crée le contexte audio au premier geste du joueur. */
  unlock() {
    if (this.unlocked) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.unlocked = true;
    const c = this.ctx;
    this.master = c.createGain();
    this.master.connect(c.destination);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = this.musicVolume * AUDIO.musicLevel;
    this.musicBus.connect(this.master);
    this.sfxBus = c.createGain();
    this.sfxBus.gain.value = this.sfxVolume;
    this.sfxBus.connect(this.master);
    this.noise = this._noiseBuffer();
    this._buildEngine();
    this._buildMusic();
    this._loadSamples();
  }

  _noiseBuffer() {
    const c = this.ctx;
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _noiseSource() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start();
    return src;
  }

  async _loadSamples() {
    const base = import.meta.env.BASE_URL || './';
    await Promise.all(
      SAMPLES.map(async (name) => {
        try {
          const res = await fetch(`${base}audio/${name}.wav`);
          const arr = await res.arrayBuffer();
          this.buffers.set(name, await this.ctx.decodeAudioData(arr));
        } catch (err) {
          console.warn(`Son introuvable : ${name}`, err);
        }
      }),
    );
  }

  // --- Moteur, pneus, vent ------------------------------------------------------------------

  _buildEngine() {
    const c = this.ctx;
    this.engineOut = c.createGain();
    this.engineOut.gain.value = 0;
    this.engineOut.connect(this.sfxBus);
    this.engineFilter = c.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 900;
    this.engineFilter.Q.value = 1.2;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;
    shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineOut);
    this.oscMain = c.createOscillator();
    this.oscMain.type = 'sawtooth';
    this.oscSub = c.createOscillator();
    this.oscSub.type = 'square';
    this.oscHigh = c.createOscillator();
    this.oscHigh.type = 'sawtooth';
    this.gMain = c.createGain();
    this.gSub = c.createGain();
    this.gHigh = c.createGain();
    this.oscMain.connect(this.gMain).connect(shaper);
    this.oscSub.connect(this.gSub).connect(shaper);
    this.oscHigh.connect(this.gHigh).connect(shaper);
    // Bruit d'admission (souffle quand on accélère)
    this.intake = c.createBiquadFilter();
    this.intake.type = 'bandpass';
    this.intake.frequency.value = 700;
    this.intake.Q.value = 0.8;
    this.gIntake = c.createGain();
    this.gIntake.gain.value = 0;
    this._noiseSource().connect(this.intake).connect(this.gIntake).connect(this.engineOut);
    for (const o of [this.oscMain, this.oscSub, this.oscHigh]) o.start();

    // Crissement des pneus
    this.squealFilter = c.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1150;
    this.squealFilter.Q.value = 7;
    this.gSqueal = c.createGain();
    this.gSqueal.gain.value = 0;
    this._noiseSource().connect(this.squealFilter).connect(this.gSqueal).connect(this.sfxBus);
    // Grondement hors route
    const rumble = c.createBiquadFilter();
    rumble.type = 'lowpass';
    rumble.frequency.value = 320;
    this.gRumble = c.createGain();
    this.gRumble.gain.value = 0;
    this._noiseSource().connect(rumble).connect(this.gRumble).connect(this.sfxBus);
    // Vent
    const wind = c.createBiquadFilter();
    wind.type = 'bandpass';
    wind.frequency.value = 520;
    wind.Q.value = 0.4;
    this.gWind = c.createGain();
    this.gWind.gain.value = 0;
    this._noiseSource().connect(wind).connect(this.gWind).connect(this.sfxBus);
    this.setCar('pulse');
  }

  setCar(carId) {
    this.voice = AUDIO.engines[carId] || AUDIO.engines.pulse;
    if (!this.ctx) return;
    const v = this.voice;
    const t = this.ctx.currentTime;
    this.gMain.gain.setTargetAtTime(0.5, t, 0.05);
    this.gSub.gain.setTargetAtTime(0.25 + v.sub * 0.45, t, 0.05);
    this.gHigh.gain.setTargetAtTime(0.06 + v.rough * 0.18, t, 0.05);
  }

  /** Coupe/active les sons de la voiture (menus, pause). */
  setEngineActive(on) {
    this.engineOn = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!on) {
      for (const g of [this.engineOut, this.gSqueal, this.gRumble, this.gWind, this.gIntake]) g.gain.setTargetAtTime(0, t, 0.08);
    }
  }

  /**
   * Met à jour le son de la voiture.
   * @param {import('../vehicle/CarPhysics.js').CarPhysics} car
   * @param {{throttle:number}} input
   */
  updateCar(car, input) {
    if (!this.ctx || !this.engineOn) return;
    const t = this.ctx.currentTime;
    const v = this.voice;
    const rpm = car.rpm;
    const f = (rpm / 60) * 2 * v.pitch;
    this.oscMain.frequency.setTargetAtTime(f, t, 0.03);
    this.oscSub.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.oscHigh.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    const load = input.throttle;
    this.engineFilter.frequency.setTargetAtTime(380 + load * 1500 + (rpm / 7400) * 1300, t, 0.05);
    this.engineOut.gain.setTargetAtTime(AUDIO.engineVolume * (0.45 + 0.55 * load) * (0.7 + 0.3 * rpm / 7400), t, 0.06);
    this.gIntake.gain.setTargetAtTime(load * 0.05 * (rpm / 7400), t, 0.06);
    // Pneus : glisse sur l'asphalte
    let slip = 0;
    let off = 0;
    for (const w of car.wheels) {
      if (!w.grounded) continue;
      if (w.surface === 'road') slip = Math.max(slip, w.slip);
      else off += 0.25;
    }
    const squeal = Math.min(1, Math.max(0, (slip - 2.5) / 7)) * (car.speed > 3 ? 1 : 0);
    this.gSqueal.gain.setTargetAtTime(squeal * AUDIO.squealVolume, t, 0.05);
    this.squealFilter.frequency.setTargetAtTime(1000 + squeal * 400 + Math.sin(t * 9) * 60, t, 0.05);
    this.gRumble.gain.setTargetAtTime(off * Math.min(1, car.speed / 20) * 0.35, t, 0.08);
    const s = Math.min(1, car.speed / 60);
    this.gWind.gain.setTargetAtTime(s * s * AUDIO.windVolume, t, 0.1);
  }

  // --- Effets courts ------------------------------------------------------------------------

  play(name, { volume = 1, rate = 1 } = {}) {
    if (!this.ctx) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(this.sfxBus);
    src.start();
  }

  horn(hornId) {
    const h = findCosmetic('horns', hornId) || findCosmetic('horns', 'h-classic');
    this.play(h.file.replace('.wav', ''), { volume: 0.8 });
  }

  // --- Musique synthwave ------------------------------------------------------------------

  _buildMusic() {
    const c = this.ctx;
    this.musicFilter = c.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 5200;
    this.musicFilter.connect(this.musicBus);
    // écho (delay) pour l'arpège
    this.delay = c.createDelay(1);
    this.delay.delayTime.value = (60 / AUDIO.musicBpm) * 0.75;
    const fb = c.createGain();
    fb.gain.value = 0.32;
    this.delay.connect(fb).connect(this.delay);
    const wet = c.createGain();
    wet.gain.value = 0.35;
    this.delay.connect(wet).connect(this.musicFilter);
    this.step = 0;
    this.nextTime = 0;
  }

  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.step = 0;
    this._timer = setInterval(() => this._schedule(), 50);
  }

  stopMusic() {
    this.musicOn = false;
    clearInterval(this._timer);
  }

  /** Programme les notes des 0,2 prochaines secondes (doubles croches). */
  _schedule() {
    const sixteenth = 60 / AUDIO.musicBpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.2) {
      this._playStep(this.step, this.nextTime, sixteenth);
      this.nextTime += sixteenth;
      this.step++;
    }
  }

  _playStep(step, time, dur) {
    const bar = Math.floor(step / 16);
    const inBar = step % 16;
    const prog = PROGRESSIONS[Math.floor(bar / 8) % 2];
    const chord = prog[bar % 4];
    if (inBar === 0) this._pad(chord, time, dur * 16);
    // basse : croches sur la fondamentale, octave sur le contretemps
    if (inBar % 2 === 0) this._bass(NOTE(chord[0] - 24 + (inBar % 4 === 2 ? 12 : 0)), time, dur * 1.6);
    // arpège doux (à partir de la 3e mesure, pour une entrée progressive)
    if (bar >= 2) {
      const order = [0, 1, 2, 1, 2, 0, 2, 1];
      const n = chord[order[inBar % 8]] + 12 + (inBar >= 8 ? 12 : 0);
      this._arp(NOTE(n), time, dur * 0.9);
    }
    // batterie légère
    if (inBar === 0 || inBar === 8) this._kick(time);
    if (bar >= 1 && (inBar === 4 || inBar === 12)) this._snare(time);
    if (bar >= 1 && inBar % 4 === 2) this._hat(time);
  }

  _env(gain, time, attack, peak, release) {
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + release);
  }

  _pad(chord, time, len) {
    const c = this.ctx;
    const g = c.createGain();
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(700, time);
    f.frequency.linearRampToValueAtTime(1400, time + len * 0.5);
    f.frequency.linearRampToValueAtTime(800, time + len);
    g.connect(f).connect(this.musicFilter);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.06, time + 0.6);
    g.gain.setValueAtTime(0.06, time + len - 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, time + len + 0.4);
    for (const n of chord) {
      for (const det of [-7, 7]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = NOTE(n);
        o.detune.value = det;
        o.connect(g);
        o.start(time);
        o.stop(time + len + 0.5);
      }
    }
  }

  _bass(freq, time, len) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(900, time);
    f.frequency.exponentialRampToValueAtTime(220, time + len);
    const g = c.createGain();
    this._env(g, time, 0.01, 0.16, len);
    o.connect(f).connect(g).connect(this.musicFilter);
    o.start(time);
    o.stop(time + len + 0.05);
  }

  _arp(freq, time, len) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const g = c.createGain();
    this._env(g, time, 0.005, 0.05, len);
    o.connect(g);
    g.connect(this.musicFilter);
    g.connect(this.delay);
    o.start(time);
    o.stop(time + len + 0.05);
  }

  _kick(time) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(120, time);
    o.frequency.exponentialRampToValueAtTime(42, time + 0.18);
    const g = c.createGain();
    this._env(g, time, 0.003, 0.35, 0.25);
    o.connect(g).connect(this.musicFilter);
    o.start(time);
    o.stop(time + 0.32);
  }

  _snare(time) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.7;
    const g = c.createGain();
    this._env(g, time, 0.002, 0.12, 0.16);
    src.connect(f).connect(g).connect(this.musicFilter);
    g.connect(this.delay);
    src.start(time, Math.random());
    src.stop(time + 0.22);
  }

  _hat(time) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = c.createGain();
    this._env(g, time, 0.001, 0.04, 0.04);
    src.connect(f).connect(g).connect(this.musicFilter);
    src.start(time, Math.random());
    src.stop(time + 0.06);
  }

  // --- Volumes ------------------------------------------------------------------------------

  setMusicVolume(v) {
    this.musicVolume = v;
    if (this.ctx) this.musicBus.gain.setTargetAtTime(v * AUDIO.musicLevel, this.ctx.currentTime, 0.1);
  }

  setSfxVolume(v) {
    this.sfxVolume = v;
    if (this.ctx) this.sfxBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  /** Assourdit la musique (menus de résultat) ou la rétablit. */
  setMusicMuffled(on) {
    if (this.ctx) this.musicFilter.frequency.setTargetAtTime(on ? 900 : 5200, this.ctx.currentTime, 0.3);
  }
}
