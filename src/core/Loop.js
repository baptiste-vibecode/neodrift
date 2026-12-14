// Boucle de jeu : un seul requestAnimationFrame pour tout le jeu.
// La physique tourne à pas fixe (1/60 s) avec un accumulateur borné ;
// le rendu reçoit un facteur d'interpolation `alpha` pour rester fluide sur les écrans 120/144 Hz.

import { PHYSICS } from '../config/settings.js';

export class Loop {
  /**
   * @param {object} handlers
   * @param {(dt:number)=>void} handlers.fixedUpdate  appelée à pas fixe (simulation)
   * @param {(dt:number, alpha:number)=>void} handlers.frameUpdate  appelée une fois par image (rendu, caméra, UI)
   */
  constructor({ fixedUpdate, frameUpdate }) {
    this.fixedUpdate = fixedUpdate;
    this.frameUpdate = frameUpdate;
    this.fixedStep = PHYSICS.fixedStep;
    this.accumulator = 0;
    this.lastTime = 0;
    this.running = false;
    this.rafId = 0;
    this.simulationPaused = false; // pause : on continue d'afficher, sans simuler
    this.fps = 60;
    this.frameCount = 0;
    this.fpsTimer = 0;
    this._tick = this._tick.bind(this);
  }

  start() {
    if (this.running) return; // une seule boucle active
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  _tick(now) {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this._tick);

    // Delta réel en secondes, borné pour qu'un retour d'onglet ne fasse pas exploser la simulation
    let dt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (dt > 0.25) dt = 0.25;
    if (dt < 0) dt = 0;

    // Mesure des images par seconde (affichée seulement en développement)
    this.frameCount += 1;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fps = this.frameCount / this.fpsTimer;
      this.frameCount = 0;
      this.fpsTimer = 0;
    }

    if (!this.simulationPaused) {
      this.accumulator += Math.min(dt, this.fixedStep * PHYSICS.maxSubSteps);
      while (this.accumulator >= this.fixedStep) {
        this.fixedUpdate(this.fixedStep);
        this.accumulator -= this.fixedStep;
      }
    }
    const alpha = this.simulationPaused ? 1 : this.accumulator / this.fixedStep;
    this.frameUpdate(dt, alpha);
  }
}
