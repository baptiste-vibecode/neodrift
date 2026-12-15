// Mini-carte du HUD : la map est dessinée une seule fois dans une grande image (relief, lac, routes),
// puis chaque image n'en copie qu'un morceau, tourné pour que l'avant de la voiture pointe vers le haut.

import { WORLD } from '../config/settings.js';
import { KIT_SPECS, footprintCorners } from '../world/kitSpecs.js';

const BASE = 1024; // taille de l'image de la map (px)
const COLORS = { grass: [88, 120, 78], sand: [176, 148, 102], rock: [110, 110, 116], snow: [210, 212, 218], ice: [150, 196, 222] };
// couleurs des mondes de course (le sol de base change de teinte)
const STAGE_COLORS = {
  neige: { grass: [214, 222, 232], rock: [118, 126, 140] },
  automne: { grass: [150, 128, 70], sand: [176, 156, 118], rock: [128, 116, 100] },
  reve: { grass: [150, 214, 190], sand: [236, 186, 168], rock: [150, 132, 196] },
};
const WATER = [52, 86, 120];

export function renderMapBase(data, structures = [], BASE = 1024) {
    const half = data.half;
    const size = half * 2;
    // origine du monde (les mondes de course hors map sont décalés) et niveau de l'eau
    const ox = data.cx || 0;
    const oz = data.cz || 0;
    const water = data.waterLevel ?? WORLD.waterLevel;
    const palette = { ...COLORS, ...(data.stage ? STAGE_COLORS[data.stage.id] : null) };
    const GRID = Math.min(512, BASE / 4); // échantillons de relief par côté
    // relief : petite image agrandie avec lissage
    const small = document.createElement('canvas');
    small.width = GRID;
    small.height = GRID;
    const sctx = small.getContext('2d');
    const img = sctx.createImageData(GRID, GRID);
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const x = ox - half + ((i + 0.5) / GRID) * size;
        const z = oz - half + ((j + 0.5) / GRID) * size;
        const hgt = data.heightAt(x, z);
        let c = hgt < water + 0.05 ? (data.stage?.id === 'reve' ? [226, 200, 236] : WATER) : palette[data.surfaceAt(x, z)] || palette.grass;
        // ombrage léger selon la pente (lumière venant du nord-ouest)
        const dh = data.heightAt(x + 6, z + 6) - hgt;
        const shade = Math.max(0.65, Math.min(1.2, 1 - dh * 0.05));
        const k = (j * GRID + i) * 4;
        img.data[k] = c[0] * shade;
        img.data[k + 1] = c[1] * shade;
        img.data[k + 2] = c[2] * shade;
        img.data[k + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    const base = document.createElement('canvas');
    base.width = BASE;
    base.height = BASE;
    const ctx = base.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 0, 0, BASE, BASE);
    // routes
    const k = BASE / size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const pass of [
      { color: 'rgba(17,17,17,0.55)', extra: 3 },
      { color: '#ECE7DE', extra: 0 },
    ]) {
      for (const road of data.roads) {
        ctx.strokeStyle = pass.color;
        ctx.lineWidth = Math.max(2, road.width * k * 0.9) + pass.extra;
        ctx.beginPath();
        for (let i = 0; i < road.xs.length; i++) {
          const px = (road.xs[i] - ox + half) * k;
          const pz = (road.zs[i] - oz + half) * k;
          if (i === 0) ctx.moveTo(px, pz);
          else ctx.lineTo(px, pz);
        }
        if (road.closed) ctx.closePath();
        ctx.stroke();
      }
    }
    // bâtiments (vus de dessus)
    for (const s of structures) {
      const spec = KIT_SPECS[s.asset];
      if (!spec || spec.small || spec.water) continue;
      const pts = footprintCorners(s.asset, s.x, s.z, s.rot);
      ctx.beginPath();
      pts.forEach(([x, z], i) => {
        const px = (x + half) * k;
        const pz = (z + half) * k;
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      });
      ctx.closePath();
      ctx.fillStyle = s.colors?.roof || ROOF_TONE[s.asset] || '#B8AE9F';
      ctx.fill();
      ctx.lineWidth = Math.max(0.6, BASE / 1600);
      ctx.strokeStyle = 'rgba(17,17,17,0.6)';
      ctx.stroke();
    }
    return base;
}

const ROOF_TONE = { church: '#A84B3A', townhall: '#4A4F5E', garage: '#F26B3A', station_canopy: '#E8E4DC', turbine: '#F4F1EC', silo: '#C7C3BC', tank: '#E6E2DA', warehouse: '#7B7F86', container: '#B44A35', barn: '#8E3B2F' };

export class Minimap {
  /**
   * @param {HTMLCanvasElement} canvas  canvas affiché dans le HUD
   * @param {object} data  données de la map (World.data)
   */
  constructor(canvas, data, { range = 230, structures = [] } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.range = range; // rayon affiché en mètres
    this.setData(data, structures);
    this.markers = []; // entrées de course
    this.others = []; // autres joueurs du salon multijoueur
    this.police = []; // voitures de police en poursuite
    this.target = null; // prochain point de passage
  }

  /** Change de map (map principale ou monde d'une course hors map). Image gardée en cache. */
  setData(data, structures = []) {
    this.data = data;
    this.half = data.half;
    this.ox = data.cx || 0;
    this.oz = data.cz || 0;
    this._bases ||= new Map();
    const key = data.stage?.id || 'main';
    if (!this._bases.has(key)) this._bases.set(key, renderMapBase(data, structures, BASE));
    this.base = this._bases.get(key);
  }

  /** Taille d'affichage (appelée au redimensionnement). */
  resize(cssSize) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(cssSize * dpr);
    this.canvas.height = Math.round(cssSize * dpr);
    this.canvas.style.width = `${cssSize}px`;
    this.canvas.style.height = `${cssSize}px`;
  }

  /**
   * @param {{x:number,z:number}} pos  position de la voiture
   * @param {number} heading  cap de la voiture (rad, 0 = nord / -Z)
   */
  draw(pos, heading) {
    const { ctx, canvas } = this;
    const W = canvas.width;
    const r = W / 2;
    const k = BASE / (this.half * 2); // px de l'image de base par mètre
    const scale = r / (this.range * k); // px affichés par px de base
    ctx.save();
    ctx.clearRect(0, 0, W, W);
    ctx.beginPath();
    ctx.arc(r, r, r - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#2A2C30';
    ctx.fillRect(0, 0, W, W);
    // la map tourne autour de la voiture (avant vers le haut)
    ctx.translate(r, r);
    ctx.rotate(heading);
    ctx.scale(scale, scale);
    ctx.translate(-(pos.x - this.ox + this.half) * k, -(pos.z - this.oz + this.half) * k);
    ctx.globalAlpha = 0.92;
    ctx.drawImage(this.base, 0, 0);
    ctx.globalAlpha = 1;
    // repères dans le repère de la map
    const dot = (x, z, color, size, ring) => {
      const px = (x - this.ox + this.half) * k;
      const pz = (z - this.oz + this.half) * k;
      ctx.beginPath();
      ctx.arc(px, pz, size / scale, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (ring) {
        ctx.lineWidth = 2 / scale;
        ctx.strokeStyle = '#111111';
        ctx.stroke();
      }
    };
    for (const m of this.markers) dot(m.x, m.z, '#F26B3A', 5 * (W / 160), true);
    for (const o of this.others) dot(o.x, o.z, '#8FD3FF', 4.5 * (W / 160), true);
    const flash = Math.floor(performance.now() / 250) % 2;
    for (const o of this.police) dot(o.x, o.z, flash ? '#3D7BFF' : '#FF3B3B', 4.5 * (W / 160), true);
    if (this.target) dot(this.target.x, this.target.z, '#F5D94A', 5.5 * (W / 160), true);
    ctx.restore();

    // repère vers le prochain point de passage quand il est hors de la carte
    if (this.target) {
      const dx = this.target.x - pos.x;
      const dz = this.target.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > this.range * 0.92) {
        const a = Math.atan2(dz, dx) + heading;
        const ex = r + Math.cos(a) * (r - 9 * (W / 160));
        const ey = r + Math.sin(a) * (r - 9 * (W / 160));
        ctx.beginPath();
        ctx.arc(ex, ey, 4.5 * (W / 160), 0, Math.PI * 2);
        ctx.fillStyle = '#F5D94A';
        ctx.fill();
      }
    }
    // la voiture : flèche fixe au centre
    const s = W / 160;
    ctx.save();
    ctx.translate(r, r);
    ctx.beginPath();
    ctx.moveTo(0, -8 * s);
    ctx.lineTo(6 * s, 7 * s);
    ctx.lineTo(0, 3.5 * s);
    ctx.lineTo(-6 * s, 7 * s);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    // bord
    ctx.beginPath();
    ctx.arc(r, r, r - 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5 * s;
    ctx.stroke();
  }
}
