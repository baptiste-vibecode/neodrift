// Les 30 NeoCoins dorés cachés sur la map. Chacun ne se ramasse qu'une fois (sauvegardé).
// Une pièce tourne lentement au-dessus du sol ; on la ramasse en passant dessus.
// Un éclat doré et un petit rebond confirment la prise (le son est joué par le jeu).

import * as THREE from 'three';
import { COLLECTIBLE_SPOTS } from './collectibleSpots.js';
import { PALETTE } from '../config/settings.js';

const PICK_RADIUS = 3.2;

export class Collectibles {
  /**
   * @param {object} data  données du relief
   * @param {Set<string>} collected  identifiants déjà ramassés
   */
  constructor(data, collected) {
    this.group = new THREE.Group();
    this.group.name = 'collectibles';
    this.spots = COLLECTIBLE_SPOTS.map((s) => ({ ...s, y: data.heightAt(s.x, s.z) + 1.3 }));
    this.collected = new Set(collected);
    this.time = 0;
    this.bursts = [];

    // Pièce : disque épais avec un liseré et une face en relief
    const coinGeo = new THREE.CylinderGeometry(0.75, 0.75, 0.16, 20);
    coinGeo.rotateX(Math.PI / 2);
    const faceGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.2, 6);
    faceGeo.rotateX(Math.PI / 2);
    const gold = new THREE.MeshStandardMaterial({ color: PALETTE.jaune, emissive: '#c98a12', emissiveIntensity: 0.55, metalness: 0.85, roughness: 0.28 });
    const face = new THREE.MeshStandardMaterial({ color: '#ffe68a', emissive: '#e8a514', emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.3, flatShading: true });
    // Les 30 pièces sont dessinées en 2 appels (InstancedMesh) au lieu de 60 maillages séparés
    const n = this.spots.length;
    this.rims = new THREE.InstancedMesh(coinGeo, gold, n);
    this.faces = new THREE.InstancedMesh(faceGeo, face, n);
    for (const m of [this.rims, this.faces]) {
      m.castShadow = true;
      m.frustumCulled = false; // les positions changent à chaque image
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
    }
    // état de chaque pièce (même interface qu'avant : position, rotation, visibilité, identifiant)
    this.coins = this.spots.map((s) => {
      const o = new THREE.Object3D();
      o.position.set(s.x, s.y, s.z);
      o.visible = !this.collected.has(s.id);
      o.userData.id = s.id;
      return o;
    });
    this._writeMatrices();
    // Éclat (anneau qui s'agrandit)
    this.burstGeo = new THREE.RingGeometry(0.6, 0.9, 24);
    this.burstMat = new THREE.MeshBasicMaterial({ color: PALETTE.jaune, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  }

  get total() {
    return this.spots.length;
  }

  get count() {
    return this.collected.size;
  }

  /** Copie position et rotation de chaque pièce dans les instances (taille nulle si ramassée). */
  _writeMatrices() {
    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      c.scale.setScalar(c.visible ? 1 : 0);
      c.updateMatrix();
      this.rims.setMatrixAt(i, c.matrix);
      this.faces.setMatrixAt(i, c.matrix);
    }
    this.rims.instanceMatrix.needsUpdate = true;
    this.faces.instanceMatrix.needsUpdate = true;
  }

  /** Remet l'état ramassé (chargement d'une sauvegarde). */
  setCollected(ids) {
    this.collected = new Set(ids);
    this.coins.forEach((c) => {
      c.visible = !this.collected.has(c.userData.id);
    });
    this._writeMatrices();
  }

  /**
   * Teste le ramassage autour de la voiture. Renvoie l'identifiant ramassé ou null.
   */
  update(dt, carPos) {
    this.time += dt;
    let picked = null;
    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      if (!c.visible) continue;
      c.rotation.y = this.time * 2.2 + i;
      c.position.y = this.spots[i].y + Math.sin(this.time * 2 + i) * 0.15;
      const dx = carPos.x - c.position.x;
      const dz = carPos.z - c.position.z;
      const dy = carPos.y - c.position.y;
      if (!picked && dx * dx + dz * dz < PICK_RADIUS * PICK_RADIUS && Math.abs(dy) < 3.5) {
        c.visible = false;
        this.collected.add(c.userData.id);
        picked = c.userData.id;
        this._burst(c.position);
      }
    }
    this._writeMatrices();
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.t += dt;
      const k = b.t / 0.5;
      b.mesh.scale.setScalar(1 + k * 5);
      b.mesh.material.opacity = Math.max(0, 1 - k);
      b.mesh.position.y += dt * 2;
      if (k >= 1) {
        this.group.remove(b.mesh);
        b.mesh.material.dispose();
        this.bursts.splice(i, 1);
      }
    }
    return picked;
  }

  _burst(pos) {
    const mesh = new THREE.Mesh(this.burstGeo, this.burstMat.clone());
    mesh.position.copy(pos);
    mesh.rotation.x = -Math.PI / 2;
    this.group.add(mesh);
    this.bursts.push({ mesh, t: 0 });
  }

  /** Pièce non ramassée la plus proche (pour l'indice du défi et la mini-carte). */
  nearestRemaining(x, z) {
    let best = null;
    let bestD = Infinity;
    this.spots.forEach((s) => {
      if (this.collected.has(s.id)) return;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bestD) {
        bestD = d;
        best = { ...s, d };
      }
    });
    return best;
  }
}
