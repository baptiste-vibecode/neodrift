// Effets visuels de conduite (Game Forge · threejs-aaa-graphics-builder + game-feel) :
// - traces de pneus (tampon circulaire, couleur de la trace choisie au garage pendant les drifts) ;
// - fumée blanche de drift, poussière hors route, étincelles de choc (un seul système de particules) ;
// - léger flou de vitesse (passe de post-traitement radiale, désactivée en qualité basse).

import * as THREE from 'three';
import { findCosmetic } from '../config/cosmetics.js';

const RUBBER = new THREE.Color('#1b1b1e');
const DUST_COLORS = {
  grass: new THREE.Color('#a39370'),
  sand: new THREE.Color('#dcc08e'),
  rock: new THREE.Color('#a9a39c'),
  snow: new THREE.Color('#f6f3ee'),
  ice: new THREE.Color('#e4f2fb'),
};
const SMOKE = new THREE.Color('#f4f1ec');
// couleurs au-delà de 1 : captées par le bloom (post-traitement HDR)
const SPARK = new THREE.Color(4.2, 2.6, 0.9);
const FLAME_CORE = new THREE.Color(3.2, 2.4, 1.6);
const FLAME_EDGE = new THREE.Color(3.6, 1.1, 0.25);
const NITRO_CORE = new THREE.Color(2.4, 3.0, 3.6);
const NITRO_EDGE = new THREE.Color(0.5, 1.4, 3.8);
const _fwd = new THREE.Vector3();

// --- Traces de pneus -------------------------------------------------------------------------

class SkidMarks {
  constructor(scene, capacity) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * 4 * 3);
    this.colors = new Float32Array(capacity * 4 * 4);
    const index = new Uint32Array(capacity * 6);
    for (let i = 0; i < capacity; i++) {
      const v = i * 4;
      index.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6);
    }
    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('color', this.colAttr);
    this.geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'skidMarks';
    scene.add(this.mesh);
    this.cursor = 0;
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }

  /** Ajoute un segment de trace entre a et b (largeur w). */
  add(a, b, w, color, alpha) {
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.05) return;
    dx /= l;
    dz /= l;
    const ox = -dz * w * 0.5;
    const oz = dx * w * 0.5;
    const i = this.cursor;
    const p = this.positions;
    const v = i * 12;
    p[v] = a.x - ox; p[v + 1] = a.y; p[v + 2] = a.z - oz;
    p[v + 3] = a.x + ox; p[v + 4] = a.y; p[v + 5] = a.z + oz;
    p[v + 6] = b.x - ox; p[v + 7] = b.y; p[v + 8] = b.z - oz;
    p[v + 9] = b.x + ox; p[v + 10] = b.y; p[v + 11] = b.z + oz;
    const c = this.colors;
    for (let k = 0; k < 4; k++) {
      const o = i * 16 + k * 4;
      c[o] = color.r;
      c[o + 1] = color.g;
      c[o + 2] = color.b;
      c[o + 3] = alpha;
    }
    this.dirtyFrom = Math.min(this.dirtyFrom, i);
    this.dirtyTo = Math.max(this.dirtyTo, i);
    this.cursor = (i + 1) % this.capacity;
  }

  flush() {
    if (this.dirtyTo < 0) return;
    const from = this.dirtyFrom;
    const count = this.dirtyTo - from + 1;
    this.posAttr.clearUpdateRanges();
    this.posAttr.addUpdateRange(from * 12, count * 12);
    this.posAttr.needsUpdate = true;
    this.colAttr.clearUpdateRanges();
    this.colAttr.addUpdateRange(from * 16, count * 16);
    this.colAttr.needsUpdate = true;
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }

  clear() {
    this.colors.fill(0);
    this.colAttr.clearUpdateRanges();
    this.colAttr.needsUpdate = true;
    this.cursor = 0;
  }
}

// --- Particules ---------------------------------------------------------------------------------

class Particles {
  constructor(scene, capacity) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.alpha = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.baseAlpha = new Float32Array(capacity);
    this.gravity = new Float32Array(capacity);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aAlpha', this.aAlpha);
    geo.setAttribute('aSize', this.aSize);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 } }]),
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aAlpha;
        attribute float aSize;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;
        varying float vSoft;
        #include <fog_pars_vertex>
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vSeed = fract(float(gl_VertexID) * 0.6180339);
          vSoft = step(0.3, aSize); // grosses particules = fumée/poussière, petites = étincelles
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(-mvPosition.z, 0.1);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;
        varying float vSoft;
        #include <fog_pars_fragment>
        float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 17453.5); }
        float vnoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a;
          vec3 col = vColor;
          if (vSoft > 0.5) {
            // volute : bord déchiqueté par un bruit propre à chaque particule, cœur plus dense
            float ang = vSeed * 6.2831;
            vec2 r = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * c;
            float n = vnoise(r * 5.0 + vSeed * 31.0) * 0.6 + vnoise(r * 11.0 - vSeed * 17.0) * 0.4;
            a = smoothstep(0.5, 0.05, d + (n - 0.5) * 0.35) * vAlpha;
            // ombrage : le haut de la volute capte la lumière du couchant
            col *= mix(0.82, 1.08, smoothstep(0.35, -0.35, c.y)) * mix(0.9, 1.05, n);
          } else {
            a = smoothstep(0.5, 0.1, d) * vAlpha;
          }
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.name = 'particles';
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, size, grow, life, alpha, color, gravity = 0) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.capacity;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.size[i] = size;
    this.grow[i] = grow;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.baseAlpha[i] = alpha;
    this.alpha[i] = alpha;
    this.gravity[i] = gravity;
    this.col[i * 3] = color.r;
    this.col[i * 3 + 1] = color.g;
    this.col[i * 3 + 2] = color.b;
  }

  update(dt) {
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      const drag = Math.exp(-2.2 * dt);
      this.vel[i * 3] *= drag;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag - this.gravity[i] * dt;
      this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      // apparition rapide puis disparition progressive
      this.alpha[i] = this.baseAlpha[i] * Math.min(1, (1 - k) * 8) * k;
    }
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
    this.aSize.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.alpha.fill(0);
  }
}

// --- Gestionnaire des effets de la voiture ------------------------------------------------------

export class Effects {
  constructor(scene, quality) {
    this.scene = scene;
    this.skids = new SkidMarks(scene, quality.skidSegments);
    this.particles = new Particles(scene, quality.particles);
    this.trailColor = RUBBER.clone();
    this.lastPoints = [null, null, null, null];
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this.emitAcc = [0, 0, 0, 0];
    this.dustAcc = [0, 0, 0, 0];
    this._lastShift = 0;
    this._flameTime = 0;
  }

  setTrail(trailId) {
    const t = findCosmetic('trails', trailId);
    this.trailColor.set(t ? t.color : RUBBER);
  }

  setPixelScale(renderer, camera) {
    const h = renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    this.particles.material.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }

  /**
   * @param {number} dt
   * @param {import('./CarPhysics.js').CarPhysics} car
   * @param {{handbrake:boolean}} input
   */
  update(dt, car, input) {
    const speed = car.speed;
    car.wheels.forEach((w, i) => {
      const onRoad = w.surface === 'road';
      const sliding = w.grounded && speed > 3 && (w.slip > 3.4 || (car.drifting && !w.front) || (input.handbrake && !w.front && speed > 5));
      // Traces
      if (sliding && (onRoad || w.surface === 'sand' || w.surface === 'snow' || w.surface === 'grass' || w.surface === 'ice')) {
        const p = this._b.copy(w.contact);
        p.y += 0.04;
        const last = this.lastPoints[i];
        if (last) {
          if (last.distanceToSquared(p) > 0.36) {
            const color = car.drifting && onRoad ? this.trailColor : onRoad ? RUBBER : DUST_COLORS[w.surface] ? darker(DUST_COLORS[w.surface]) : RUBBER;
            const alpha = onRoad ? 0.55 : 0.4;
            this.skids.add(last, p, 0.26, color, alpha);
            last.copy(p);
          }
        } else {
          this.lastPoints[i] = p.clone();
        }
      } else {
        this.lastPoints[i] = null;
      }
      // Fumée de drift (roues arrière sur la route)
      if (sliding && onRoad && !w.front) {
        this.emitAcc[i] += dt * (12 + speed * 0.4);
        while (this.emitAcc[i] > 1) {
          this.emitAcc[i] -= 1;
          this.particles.spawn(
            w.contact.x + rand(0.3), w.contact.y + 0.25, w.contact.z + rand(0.3),
            rand(1.2), 0.5 + Math.random() * 0.6, rand(1.2),
            0.7 + Math.random() * 0.5, 2.0, 1.2 + Math.random() * 0.6, 0.2, SMOKE,
          );
        }
      }
      // Poussière hors route
      if (w.grounded && !onRoad && speed > 4) {
        this.dustAcc[i] += dt * Math.min(24, speed * 0.9) * (w.front ? 0.4 : 1);
        const col = (w.surface === 'grass' && this.dustTint) || DUST_COLORS[w.surface] || DUST_COLORS.grass;
        while (this.dustAcc[i] > 1) {
          this.dustAcc[i] -= 1;
          this.particles.spawn(
            w.contact.x + rand(0.4), w.contact.y + 0.2, w.contact.z + rand(0.4),
            rand(1.5), 0.8 + Math.random(), rand(1.5),
            0.8 + Math.random() * 0.5, 2.0, 1.0 + Math.random() * 0.6, w.surface === 'sand' ? 0.5 : 0.36, col,
          );
        }
      }
    });
    // Retour de flamme : à chaque montée de rapport pied au plancher, l'échappement crache
    const shifted = car.events.shifted;
    if (shifted !== this._lastShift) {
      // une montée de rapport n'arrive qu'en accélérant : pas besoin de relire l'accélérateur
      if (shifted > this._lastShift && speed > 6) this._flameTime = 0.16;
      this._lastShift = shifted;
    }
    if (car.nitroOn) this._flames(car, speed, NITRO_CORE, NITRO_EDGE, 2.8);
    else if (this._flameTime > 0) {
      this._flameTime -= dt;
      this._flames(car, speed);
    }
    this.particles.update(dt);
    this.skids.flush();
  }

  /** Jets de flamme sortant des échappements (une ou deux sorties selon la largeur de la voiture). */
  _flames(car, speed, coreColor = FLAME_CORE, edgeColor = FLAME_EDGE, size = 1) {
    const b = car.car.body;
    const fwd = car.heading(_fwd);
    const p = car.currPos;
    const rx = -fwd.z;
    const rz = fwd.x;
    const back = b.length / 2 + 0.05;
    const y = p.y - 0.244 - 0.1 * b.height + b.wheelRadius * 0.55;
    for (const side of b.width > 1.9 ? [-0.28, 0.28] : [0.3]) {
      const ex = p.x - fwd.x * back + rx * side * b.width;
      const ez = p.z - fwd.z * back + rz * side * b.width;
      for (let k = 0; k < 3; k++) {
        const v = 4 + Math.random() * 3;
        const core = Math.random() < 0.45;
        this.particles.spawn(
          ex, y, ez,
          -fwd.x * v + fwd.x * speed * 0.9 + rand(0.4), 0.3 + Math.random() * 0.4, -fwd.z * v + fwd.z * speed * 0.9 + rand(0.4),
          (core ? 0.16 : 0.24) * size, 0.9, (0.08 + Math.random() * 0.06) * size, 1, core ? coreColor : edgeColor,
        );
      }
    }
  }

  /** Étincelles d'un choc. */
  sparks(pos, intensity) {
    const n = Math.round(8 + intensity * 14);
    for (let k = 0; k < n; k++) {
      this.particles.spawn(pos.x, pos.y + 0.4, pos.z, rand(7), 2 + Math.random() * 4, rand(7), 0.12, -0.1, 0.35 + Math.random() * 0.3, 1, SPARK, 9.8);
    }
  }

  clear() {
    this.skids.clear();
    this.particles.clear();
    this.lastPoints = [null, null, null, null];
  }
}

function rand(a) {
  return (Math.random() - 0.5) * 2 * a;
}

const _dark = new THREE.Color();
function darker(c) {
  return _dark.copy(c).multiplyScalar(0.62);
}
