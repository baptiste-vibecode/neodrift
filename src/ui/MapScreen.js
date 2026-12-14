// Carte complète de la map (touche M, bouton Select de la manette, ou menu pause).
// Relief, routes, bâtiments, lieux, entrées de course, autres pilotes et position du joueur.
// Molette ou boutons +/- pour zoomer, glisser pour se déplacer, « Centrer » revient sur la voiture.
// La simulation est figée tant que la carte est ouverte.

import { Screen } from './UIManager.js';
import { h } from './dom.js';
import { renderMapBase } from './Minimap.js';
import { LANDMARKS } from '../world/propLayout.js';
import { RAMPS } from '../world/rampData.js';

const BASE = 2048;
const PLACES = [
  { label: 'Village', x: -200, z: 330 },
  { label: 'Garage', x: LANDMARKS.garage.x, z: LANDMARKS.garage.z + 22 },
  { label: 'Station', x: LANDMARKS.station.x, z: LANDMARKS.station.z + 26 },
  { label: 'Lac', x: 470, z: 110 },
  { label: 'Phare', x: 318, z: 286 },
  { label: 'Ferme du sud', x: -262, z: 520 },
  { label: 'Ferme de l’est', x: 352, z: 520 },
  { label: 'Zone industrielle', x: -260, z: -160 },
  { label: 'Éoliennes', x: 690, z: -440 },
  { label: 'Plaine de sable', x: -560, z: -230 },
  { label: 'Montagne', x: -300, z: -700 },
];

export class MapScreen extends Screen {
  constructor(ui) {
    super(ui);
    this.view = null; // la scène reste derrière, la carte la recouvre
    this.base = null;
    this.zoom = 1;
    this.center = { x: 0, z: 0 };
  }

  onShow() {
    this.game.setPaused(true);
    this.center = { x: 0, z: 0 }; // toute la map à l'ouverture
    this.zoom = 1;
    this._resize();
    this._draw();
    this._onResize = () => {
      this._resize();
      this._draw();
    };
    window.addEventListener('resize', this._onResize);
  }

  onHide() {
    window.removeEventListener('resize', this._onResize);
    this.game.setPaused(false);
  }

  _ensureBase() {
    if (!this.base) this.base = renderMapBase(this.game.world.data, this.game.world.props.layout.structures, BASE);
    return this.base;
  }

  build() {
    this.canvas = h('canvas.map-canvas', { 'aria-label': 'Carte de la map' });
    this._bindPointer();
    return h(
      'section.map-screen',
      this.canvas,
      h(
        'div.map-top',
        h('h1.screen-title', 'Carte'),
        h(
          'div.map-legend',
          h('span.legend-item', h('i.lg-player'), 'Toi'),
          h('span.legend-item', h('i.lg-race'), 'Départ de course'),
          h('span.legend-item', h('i.lg-ramp'), 'Tremplin'),
          h('span.legend-item', h('i.lg-other'), 'Autres pilotes'),
          h('span.legend-item', h('i.lg-target'), 'Prochain point'),
        ),
      ),
      h(
        'div.map-controls',
        h('button.map-btn', { type: 'button', 'aria-label': 'Zoomer', onclick: () => this._zoomBy(1.4) }, '+'),
        h('button.map-btn', { type: 'button', 'aria-label': 'Dézoomer', onclick: () => this._zoomBy(1 / 1.4) }, '−'),
        h('button.map-btn.map-btn-wide', { type: 'button', onclick: () => this._recenter() }, 'Centrer'),
        h('button.map-btn.map-btn-wide', { type: 'button', 'data-autofocus': true, onclick: () => this.ui.close() }, 'Fermer'),
      ),
      h('p.map-help', 'Molette : zoom · Glisser : se déplacer · M ou Échap : fermer'),
    );
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(window.innerWidth * dpr);
    this.canvas.height = Math.round(window.innerHeight * dpr);
    this.dpr = dpr;
  }

  /** Mètres -> pixels écran. */
  get _scale() {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const fit = Math.min(W, H) / (this.game.world.data.half * 2 * 1.04);
    return fit * this.zoom;
  }

  _zoomBy(f, ax, ay) {
    const before = this._scale;
    const z = Math.max(1, Math.min(10, this.zoom * f));
    if (ax != null) {
      // garde le point sous le curseur à la même place
      const W = this.canvas.width;
      const H = this.canvas.height;
      const wx = this.center.x + (ax - W / 2) / before;
      const wz = this.center.z + (ay - H / 2) / before;
      this.zoom = z;
      const after = this._scale;
      this.center.x = wx - (ax - W / 2) / after;
      this.center.z = wz - (ay - H / 2) / after;
    } else {
      this.zoom = z;
    }
    this._clamp();
    this._draw();
  }

  _recenter() {
    const p = this.game.carPhysics.currPos;
    this.center = { x: p.x, z: p.z };
    if (this.zoom < 2.5) this.zoom = 2.5;
    this._clamp();
    this._draw();
  }

  _clamp() {
    const half = this.game.world.data.half;
    this.center.x = Math.max(-half, Math.min(half, this.center.x));
    this.center.z = Math.max(-half, Math.min(half, this.center.z));
  }

  _bindPointer() {
    const c = this.canvas;
    let drag = null;
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this._zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.offsetX * this.dpr, e.offsetY * this.dpr);
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, cx: this.center.x, cz: this.center.z };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const s = this._scale / this.dpr;
      this.center.x = drag.cx - (e.clientX - drag.x) / s;
      this.center.z = drag.cz - (e.clientY - drag.y) / s;
      this._clamp();
      this._draw();
    });
    const end = () => {
      drag = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  _draw() {
    const { canvas } = this;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const data = this.game.world.data;
    const half = data.half;
    const s = this._scale;
    const toX = (x) => W / 2 + (x - this.center.x) * s;
    const toY = (z) => H / 2 + (z - this.center.z) * s;
    const u = this.dpr; // unité d'interface

    ctx.fillStyle = '#1E2024';
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._ensureBase(), toX(-half), toY(-half), half * 2 * s, half * 2 * s);

    // lieux
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(14 * u)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    for (const p of PLACES) {
      const x = toX(p.x);
      const y = toY(p.z);
      ctx.lineWidth = 4 * u;
      ctx.strokeStyle = 'rgba(17,17,17,0.75)';
      ctx.strokeText(p.label.toUpperCase(), x, y);
      ctx.fillStyle = '#F5EBDD';
      ctx.fillText(p.label.toUpperCase(), x, y);
    }

    const dot = (x, z, color, r) => {
      ctx.beginPath();
      ctx.arc(toX(x), toY(z), r * u, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2 * u;
      ctx.strokeStyle = '#111111';
      ctx.stroke();
    };
    // rampes de saut : triangle jaune pointé dans le sens du saut
    for (const r of RAMPS) {
      const l = Math.hypot(r.dir[0], r.dir[1]);
      const dx = r.dir[0] / l;
      const dz = r.dir[1] / l;
      const cx = toX(r.x + (dx * r.length) / 2);
      const cy = toY(r.z + (dz * r.length) / 2);
      const k = (r.mega ? 10 : 7) * u;
      ctx.beginPath();
      ctx.moveTo(cx + dx * k * 1.2, cy + dz * k * 1.2);
      ctx.lineTo(cx - dx * k * 0.8 - dz * k, cy - dz * k * 0.8 + dx * k);
      ctx.lineTo(cx - dx * k * 0.8 + dz * k, cy - dz * k * 0.8 - dx * k);
      ctx.closePath();
      ctx.fillStyle = '#F5D94A';
      ctx.fill();
      ctx.lineWidth = 2 * u;
      ctx.strokeStyle = '#111111';
      ctx.stroke();
      if (r.mega && this.zoom >= 1.2) {
        ctx.lineWidth = 3 * u;
        ctx.strokeStyle = 'rgba(17,17,17,0.8)';
        ctx.strokeText(r.label, cx, cy + 18 * u);
        ctx.fillStyle = '#F5D94A';
        ctx.fillText(r.label, cx, cy + 18 * u);
      }
    }
    // entrées de course (avec leur nom)
    ctx.font = `500 ${Math.round(12 * u)}px "Barlow", "Arial", sans-serif`;
    for (const m of this.game.race.entries.markers) {
      dot(m.x, m.z, '#F26B3A', 7);
      if (m.label && this.zoom >= 1.6) {
        ctx.lineWidth = 3 * u;
        ctx.strokeStyle = 'rgba(17,17,17,0.8)';
        ctx.strokeText(m.label, toX(m.x), toY(m.z) - 16 * u);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(m.label, toX(m.x), toY(m.z) - 16 * u);
      }
    }
    // autres pilotes
    const multi = this.game.multi;
    if (multi?.connected) for (const o of multi.remote.positions()) dot(o.x, o.z, '#8FD3FF', 6);
    // prochain point de passage
    const hudTarget = this.game.hud?.minimap?.target;
    if (hudTarget) dot(hudTarget.x, hudTarget.z, '#F5D94A', 7);

    // le joueur : flèche orientée
    const p = this.game.carPhysics.currPos;
    const f = this.game.carPhysics.heading();
    const a = Math.atan2(f.x, -f.z);
    ctx.save();
    ctx.translate(toX(p.x), toY(p.z));
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -11 * u);
    ctx.lineTo(8 * u, 9 * u);
    ctx.lineTo(0, 4.5 * u);
    ctx.lineTo(-8 * u, 9 * u);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.5 * u;
    ctx.stroke();
    ctx.fill();
    ctx.restore();

    // échelle
    const meters = this.zoom > 4 ? 50 : this.zoom > 2 ? 100 : 250;
    const len = meters * s;
    const x0 = 24 * u;
    const y0 = H - 28 * u;
    ctx.fillStyle = '#F5EBDD';
    ctx.fillRect(x0, y0, len, 3 * u);
    ctx.fillRect(x0, y0 - 6 * u, 2 * u, 9 * u);
    ctx.fillRect(x0 + len - 2 * u, y0 - 6 * u, 2 * u, 9 * u);
    ctx.textAlign = 'left';
    ctx.fillText(`${meters} m`, x0 + len + 8 * u, y0);
  }
}
