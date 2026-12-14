// Portes de course (points de passage, fins de tour, arrivée), flèche vers la prochaine porte
// et entrées de course marquées sur la map.
// Le franchissement est détecté géométriquement : la voiture traverse le plan de la porte
// (dans le bon sens) entre deux pas de physique, à moins d'une demi-largeur de route du centre.
// La fraction du pas où le plan est franchi donne un temps précis à la milliseconde.

import * as THREE from 'three';
import { pointAt } from '../world/roadData.js';
import { routeWidthAt } from './trackUtils.js';
import { PALETTE } from '../config/settings.js';

function bannerTexture(text, kind) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  if (kind === 'finish') {
    // damier noir et blanc
    const sq = 24;
    for (let y = 0; y < c.height; y += sq) for (let x = 0; x < c.width; x += sq) {
      g.fillStyle = ((x + y) / sq) % 2 === 0 ? '#111111' : '#f4f1ec';
      g.fillRect(x, y, sq, sq);
    }
    g.fillStyle = 'rgba(17,17,17,0.72)';
    g.fillRect(96, 14, 320, 68);
  } else {
    g.fillStyle = '#111111';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = PALETTE.orange;
    g.fillRect(0, c.height - 10, c.width, 10);
  }
  g.fillStyle = '#ffffff';
  g.font = '500 56px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Position, direction, altitude et largeur du parcours à l'abscisse s. */
export function routeFrame(route, s) {
  const p = pointAt(route, s);
  return { x: p.x, y: p.y, z: p.z, dx: p.dx, dz: p.dz, width: routeWidthAt(route, s) };
}

export class Checkpoints {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.group = new THREE.Group();
    this.group.name = 'checkpoints';
    scene.add(this.group);
    this.gates = [];
    this.next = 0;
    this.postGeo = new THREE.BoxGeometry(0.4, 5.2, 0.4);
    this.postGeo.translate(0, 2.6, 0);
    this.postMat = new THREE.MeshLambertMaterial({ color: '#2a2a30' });
    this.glowMat = new THREE.MeshBasicMaterial({ color: PALETTE.orange, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
    this.textures = {
      checkpoint: bannerTexture('Point de passage', 'checkpoint'),
      lap: bannerTexture('Tour suivant', 'checkpoint'),
      finish: bannerTexture('Arrivée', 'finish'),
    };
    this.arrow = this._buildArrow();
    this.arrow.visible = false;
    scene.add(this.arrow);
  }

  _buildArrow() {
    const shape = new THREE.Shape();
    shape.moveTo(0, -1.1);
    shape.lineTo(0.75, 0.1);
    shape.lineTo(0.28, 0.1);
    shape.lineTo(0.28, 0.95);
    shape.lineTo(-0.28, 0.95);
    shape.lineTo(-0.28, 0.1);
    shape.lineTo(-0.75, 0.1);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false });
    geo.translate(0, 0, -0.09);
    geo.rotateX(-Math.PI / 2); // la pointe vers -Z
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: PALETTE.orange, transparent: true, opacity: 0.92, depthTest: false }));
    mesh.renderOrder = 10;
    mesh.name = 'nextArrow';
    return mesh;
  }

  /** Prépare les portes d'une course. */
  setup(track, gates, route) {
    this.clear();
    this.track = track;
    this.gates = gates.map((gate) => {
      const f = routeFrame(route, gate.s);
      const halfWidth = f.width / 2 + 2.5;
      const group = new THREE.Group();
      const rx = -f.dz;
      const rz = f.dx;
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(this.postGeo, this.postMat);
        post.position.set(f.x + rx * side * halfWidth, f.y - 0.2, f.z + rz * side * halfWidth);
        post.castShadow = true;
        group.add(post);
      }
      const banner = new THREE.Mesh(
        new THREE.PlaneGeometry(halfWidth * 2 + 0.4, 1.4),
        new THREE.MeshBasicMaterial({ map: this.textures[gate.kind], side: THREE.DoubleSide }),
      );
      banner.position.set(f.x, f.y + 5.4, f.z);
      banner.rotation.y = Math.atan2(f.dx, f.dz);
      group.add(banner);
      // voile lumineux dans l'ouverture (visible seulement sur la prochaine porte)
      const veil = new THREE.Mesh(new THREE.PlaneGeometry(halfWidth * 2, 4.6), this.glowMat);
      veil.position.set(f.x, f.y + 2.3, f.z);
      veil.rotation.y = banner.rotation.y;
      veil.visible = false;
      group.add(veil);
      group.visible = false;
      this.group.add(group);
      return { ...gate, x: f.x, y: f.y, z: f.z, dx: f.dx, dz: f.dz, halfWidth, group, veil };
    });
    this.next = 0;
    this._refreshVisibility();
    this.arrow.visible = true;
  }

  clear() {
    for (const g of this.gates) {
      g.group.traverse((o) => {
        if (o.isMesh && o.geometry !== this.postGeo) o.geometry.dispose();
        if (o.isMesh && o.material !== this.postMat && o.material !== this.glowMat) o.material.dispose();
      });
      this.group.remove(g.group);
    }
    this.gates = [];
    this.arrow.visible = false;
  }

  /** Affiche la prochaine porte (et celle d'après, plus discrète). */
  _refreshVisibility() {
    this.gates.forEach((g, i) => {
      // sur un circuit, la même ligne sert à plusieurs tours : on n'affiche que la porte attendue
      g.group.visible = i === this.next || i === this.next + 1;
      g.veil.visible = i === this.next;
    });
  }

  get nextGate() {
    return this.gates[this.next] || null;
  }

  /**
   * Teste le franchissement de la prochaine porte entre prev et curr (positions de la voiture).
   * Renvoie la fraction [0, 1] du pas à laquelle la porte est franchie, ou -1.
   */
  test(prev, curr) {
    const g = this.nextGate;
    if (!g) return -1;
    const d0 = (prev.x - g.x) * g.dx + (prev.z - g.z) * g.dz;
    const d1 = (curr.x - g.x) * g.dx + (curr.z - g.z) * g.dz;
    if (!(d0 < 0 && d1 >= 0)) return -1;
    const t = d0 / (d0 - d1);
    const x = prev.x + (curr.x - prev.x) * t;
    const z = prev.z + (curr.z - prev.z) * t;
    const y = prev.y + (curr.y - prev.y) * t;
    const lateral = Math.abs((x - g.x) * -g.dz + (z - g.z) * g.dx);
    if (lateral > g.halfWidth + 1.5 || Math.abs(y - g.y) > 8) return -1;
    return t;
  }

  advance() {
    this.next++;
    this._refreshVisibility();
  }

  /** Flèche au-dessus de la voiture, orientée vers la prochaine porte. */
  updateArrow(carPos, time) {
    const g = this.nextGate;
    if (!g) {
      this.arrow.visible = false;
      return;
    }
    this.arrow.visible = true;
    this.arrow.position.set(carPos.x, carPos.y + 2.35 + Math.sin(time * 3) * 0.08, carPos.z);
    const yaw = Math.atan2(-(g.x - carPos.x), -(g.z - carPos.z));
    // inclinée vers l'arrière pour être lisible depuis la caméra de poursuite
    this.arrow.rotation.set(0.75, yaw, 0, 'YXZ');
  }
}

/**
 * Entrées des courses sur la map : un anneau orange au sol et un panneau.
 * Passer dans l'anneau en balade lance directement la course.
 */
export class RaceEntries {
  constructor(scene, routes, tracks) {
    this.group = new THREE.Group();
    this.group.name = 'raceEntries';
    scene.add(this.group);
    this.entries = Object.values(tracks).map((track) => {
      const f = routeFrame(routes[track.id], track.start + track.entry.offset);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(5.2, 6, 48),
        new THREE.MeshBasicMaterial({ color: PALETTE.orange, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(f.x, f.y + 0.12, f.z);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(5.6, 5.6, 7, 32, 1, true),
        new THREE.MeshBasicMaterial({ color: PALETTE.orange, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
      );
      beam.position.set(f.x, f.y + 3.5, f.z);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.5), new THREE.MeshBasicMaterial({ map: bannerTexture(track.entry.label, 'checkpoint'), side: THREE.DoubleSide, transparent: true }));
      sign.position.set(f.x, f.y + 8, f.z);
      this.group.add(ring, beam, sign);
      return { track, x: f.x, y: f.y, z: f.z, ring, beam, sign, armed: true };
    });
  }

  setVisible(v) {
    this.group.visible = v;
  }

  /** Renvoie la course dont l'entrée vient d'être franchie (ou null). */
  update(time, carPos, camera) {
    let hit = null;
    for (const e of this.entries) {
      e.sign.quaternion.copy(camera.quaternion);
      e.beam.material.opacity = 0.1 + Math.sin(time * 2.5) * 0.04;
      const d = Math.hypot(carPos.x - e.x, carPos.z - e.z);
      if (d > 16) e.armed = true; // il faut ressortir de la zone pour pouvoir y rentrer à nouveau
      if (e.armed && d < 5.6 && Math.abs(carPos.y - e.y) < 4 && this.group.visible) {
        e.armed = false;
        hit = e.track.id;
      }
    }
    return hit;
  }

  disarmAll() {
    for (const e of this.entries) e.armed = false;
  }

  /** Positions pour la mini-carte. */
  get markers() {
    return this.entries.map((e) => ({ id: e.track.id, x: e.x, z: e.z, label: e.track.entry.label }));
  }
}
