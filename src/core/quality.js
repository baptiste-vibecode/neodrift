// Choix automatique de la qualité graphique (Game Forge · performance-optimization).
// Au premier lancement : estimation d'après l'appareil (écran tactile, mémoire, carte graphique).
// En jeu, si la qualité est « automatique », un suivi des images par seconde la baisse d'un cran
// quand l'appareil n'arrive pas à suivre.

import { QUALITY_AUTO } from '../config/settings.js';

/** Nom de la carte graphique, si le navigateur le donne. */
function gpuName() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return String(name || '');
  } catch {
    return '';
  }
}

/** Qualité de départ : 'low' | 'medium' | 'high'. */
export function detectQuality() {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const memory = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 4;
  const gpu = gpuName().toLowerCase();
  if (touch || memory <= 3 || cores <= 2) return 'low';
  if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'low';
  if (/nvidia|geforce|rtx|gtx|radeon rx|radeon pro|apple m\d|apple gpu/.test(gpu) && memory >= 8) return 'high';
  return 'medium';
}

/**
 * Suivi des images par seconde : renvoie la qualité inférieure quand la moyenne reste basse.
 */
export class QualityWatch {
  constructor() {
    this.reset();
  }

  reset() {
    this.time = 0;
    this.frames = 0;
    this.cooldown = QUALITY_AUTO.warmup;
  }

  /**
   * @param {number} dt
   * @param {string} current  qualité actuelle
   * @returns {string|null} nouvelle qualité, ou null si rien à changer
   */
  update(dt, current) {
    // onglet en arrière-plan ou fenêtre inactive : mesures faussées, on ignore
    if (document.hidden || !document.hasFocus()) {
      this.reset();
      return null;
    }
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return null;
    }
    this.time += dt;
    this.frames++;
    if (this.time < QUALITY_AUTO.window) return null;
    const fps = this.frames / this.time;
    this.time = 0;
    this.frames = 0;
    if (fps >= QUALITY_AUTO.minFps) return null;
    const lower = { high: 'medium', medium: 'low' }[current];
    if (!lower) return null;
    this.cooldown = QUALITY_AUTO.warmup;
    return lower;
  }
}
