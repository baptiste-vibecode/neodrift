// Ciel de fin de journée : dôme en dégradé orange → rose, soleil bas, brume douce,
// lumière d'ambiance (hémisphère) et une seule lumière qui projette des ombres, centrée
// sur la voiture. Un anneau de montagnes lointaines ferme l'horizon.
// Le ciel sert aussi à générer la carte d'environnement (reflets du chrome et du lac).

import * as THREE from 'three';
import { PALETTE } from '../config/settings.js';

// Direction du soleil (bas sur l'horizon, vers l'ouest-nord-ouest)
const SUN_AZIMUTH = THREE.MathUtils.degToRad(-62); // 0 = nord (-Z), sens horaire vers l'est
const SUN_ELEVATION = THREE.MathUtils.degToRad(7);
const LIGHT_ELEVATION = THREE.MathUtils.degToRad(27); // la lumière est plus haute que le disque, pour mieux éclairer

export const SKY_COLORS = {
  zenith: new THREE.Color('#7d6a8f'),
  upper: new THREE.Color('#d9909a'),
  rose: new THREE.Color(PALETTE.rose),
  horizon: new THREE.Color('#F59A5E'),
  sun: new THREE.Color('#fff0c8'),
  haze: new THREE.Color('#eea482'),
  ground: new THREE.Color('#6d5a5a'),
};

function dirFrom(az, el) {
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

export class Sky {
  constructor(scene, quality) {
    this.scene = scene;
    this.sunDir = dirFrom(SUN_AZIMUTH, SUN_ELEVATION);
    this.lightDir = dirFrom(SUN_AZIMUTH, LIGHT_ELEVATION);
    this.group = new THREE.Group();
    this.group.name = 'sky';
    scene.add(this.group);

    this.dome = this._buildDome();
    this.group.add(this.dome);
    this.backdrop = this._buildBackdrop();
    this.group.add(this.backdrop);

    scene.fog = new THREE.Fog(SKY_COLORS.haze.clone(), quality.fogNear, quality.fogFar);
    scene.background = SKY_COLORS.haze.clone();

    this.hemi = new THREE.HemisphereLight('#ffd9bf', '#4d5a48', 1.35);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffc792', 2.7);
    this.sun.target = new THREE.Object3D();
    scene.add(this.sun, this.sun.target);
    this.fill = new THREE.DirectionalLight('#9fb4ff', 0.35); // contre-jour bleuté discret
    this.fill.position.copy(this.lightDir).multiplyScalar(-100).setY(60);
    scene.add(this.fill);
    this.setQuality(quality);
  }

  _buildDome() {
    const geo = new THREE.SphereGeometry(1, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: SKY_COLORS.zenith },
        uUpper: { value: SKY_COLORS.upper },
        uRose: { value: SKY_COLORS.rose },
        uHorizon: { value: SKY_COLORS.horizon },
        uGround: { value: SKY_COLORS.ground },
        uSun: { value: SKY_COLORS.sun },
        uSunDir: { value: this.sunDir },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww; // toujours au fond
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith, uUpper, uRose, uHorizon, uGround, uSun, uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col;
          if (h < 0.0) {
            col = mix(uHorizon, uGround, smoothstep(0.0, 0.25, -h));
          } else {
            col = mix(uHorizon, uRose, smoothstep(0.0, 0.16, h));
            col = mix(col, uUpper, smoothstep(0.12, 0.42, h));
            col = mix(col, uZenith, smoothstep(0.38, 1.0, h));
          }
          // halo et disque du soleil
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSun * (pow(s, 7.0) * 0.32 + pow(s, 60.0) * 0.5);
          col = mix(col, uSun, smoothstep(0.9993, 0.9996, s));
          // léger éclaircissement de l'horizon côté soleil
          col += vec3(0.08, 0.04, 0.0) * pow(s, 2.0) * (1.0 - smoothstep(0.0, 0.3, abs(h)));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.setScalar(2000);
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    mesh.name = 'skyDome';
    return mesh;
  }

  /** Anneau de montagnes lointaines (silhouettes dans la brume, hors de la map jouable). */
  _buildBackdrop() {
    const segs = 160;
    const pos = [];
    const col = [];
    const index = [];
    const near = SKY_COLORS.haze.clone().lerp(new THREE.Color('#8a7a86'), 0.45);
    const far = SKY_COLORS.haze.clone().lerp(new THREE.Color('#b98c8c'), 0.25);
    const layers = [
      { r: 1350, amp: 170, base: 40, color: near, seed: 1.3 },
      { r: 1650, amp: 260, base: 60, color: far, seed: 4.1 },
    ];
    let v = 0;
    for (const L of layers) {
      const start = v;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const n = 0.5 + 0.3 * Math.sin(a * 5 + L.seed) + 0.2 * Math.sin(a * 13 + L.seed * 2) + 0.12 * Math.sin(a * 29 + L.seed * 3);
        const top = L.base + L.amp * Math.max(0.1, n) * (i % 2 ? 0.86 : 1);
        const x = Math.sin(a) * L.r;
        const z = Math.cos(a) * L.r;
        pos.push(x, -60, z, x, top, z);
        col.push(L.color.r, L.color.g, L.color.b, L.color.r, L.color.g, L.color.b);
        v += 2;
      }
      for (let i = 0; i < segs; i++) {
        const a = start + i * 2;
        index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    mesh.renderOrder = -9;
    mesh.frustumCulled = false;
    mesh.name = 'backdrop';
    return mesh;
  }

  setQuality(quality) {
    const fog = this.scene.fog;
    fog.near = quality.fogNear;
    fog.far = quality.fogFar;
    this.sun.castShadow = !!quality.shadows;
    if (quality.shadows) {
      const r = quality.shadowRange;
      const cam = this.sun.shadow.camera;
      cam.left = -r;
      cam.right = r;
      cam.top = r;
      cam.bottom = -r;
      cam.near = 1;
      cam.far = 400;
      cam.updateProjectionMatrix();
      if (this.sun.shadow.map && this.sun.shadow.mapSize.x !== quality.shadowMapSize) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
      this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.04;
      this._texel = (2 * r) / quality.shadowMapSize;
    }
  }

  /** Carte d'environnement générée à partir du ciel (une seule fois). */
  createEnvironment(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const dome = this.dome.clone();
    dome.scale.setScalar(100);
    envScene.add(dome);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 16), new THREE.MeshBasicMaterial({ color: '#5f6e55' }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -5;
    envScene.add(ground);
    const rt = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose();
    this.envMap = rt.texture;
    return this.envMap;
  }

  /** Le dôme et l'ombre suivent la caméra / la voiture. */
  update(cameraPos, focus) {
    this.dome.position.copy(cameraPos);
    this.backdrop.position.set(cameraPos.x * 0.85, 0, cameraPos.z * 0.85);
    // ombre centrée sur la voiture, alignée sur les texels pour éviter le scintillement
    let fx = focus.x;
    let fz = focus.z;
    if (this._texel) {
      fx = Math.round(fx / this._texel) * this._texel;
      fz = Math.round(fz / this._texel) * this._texel;
    }
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.set(fx + this.lightDir.x * 150, focus.y + this.lightDir.y * 150, fz + this.lightDir.z * 150);
  }
}
