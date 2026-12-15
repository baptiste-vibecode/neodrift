// Ciel de plein jour (DA arcade) : dôme bleu franc qui s'éclaircit vers l'horizon, soleil haut,
// brume claire,
// lumière d'ambiance (hémisphère) et une seule lumière qui projette des ombres, centrée
// sur la voiture. Un anneau de montagnes lointaines ferme l'horizon.
// Le ciel sert aussi à générer la carte d'environnement (reflets du chrome et du lac).

import * as THREE from 'three';

// Direction du soleil (bas sur l'horizon, vers l'ouest-nord-ouest)
const SUN_AZIMUTH = THREE.MathUtils.degToRad(-62); // 0 = nord (-Z), sens horaire vers l'est
const SUN_ELEVATION = THREE.MathUtils.degToRad(40);
const LIGHT_ELEVATION = THREE.MathUtils.degToRad(42); // la lumière est plus haute que le disque, pour mieux éclairer

export const SKY_COLORS = {
  zenith: new THREE.Color('#3f8fd8'),
  upper: new THREE.Color('#79b7ea'),
  rose: new THREE.Color('#b9dcf3'),
  horizon: new THREE.Color('#e4f0f6'),
  sun: new THREE.Color('#fffbef'),
  haze: new THREE.Color('#d6e6ef'),
  ground: new THREE.Color('#8f9e86'),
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

    this.hemi = new THREE.HemisphereLight('#dceaff', '#5f6b4c', 1.05);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff1dc', 2.35);
    this.sun.target = new THREE.Object3D();
    scene.add(this.sun, this.sun.target);
    this.fill = new THREE.DirectionalLight('#bcd6ff', 0.45); // contre-jour bleuté discret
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
        uZenith: { value: SKY_COLORS.zenith.clone() },
        uUpper: { value: SKY_COLORS.upper.clone() },
        uRose: { value: SKY_COLORS.rose.clone() },
        uHorizon: { value: SKY_COLORS.horizon.clone() },
        uGround: { value: SKY_COLORS.ground.clone() },
        uSun: { value: SKY_COLORS.sun.clone() },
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
          col += uSun * (pow(s, 7.0) * 0.18 + pow(s, 60.0) * 0.45);
          col = mix(col, uSun, smoothstep(0.9993, 0.9996, s));
          // léger éclaircissement de l'horizon côté soleil
          col += vec3(0.03, 0.03, 0.02) * pow(s, 2.0) * (1.0 - smoothstep(0.0, 0.3, abs(h)));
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
  _buildBackdrop(colors = null) {
    const segs = 160;
    const pos = [];
    const col = [];
    const index = [];
    const near = colors ? new THREE.Color(colors[0]) : SKY_COLORS.haze.clone().lerp(new THREE.Color('#6f8a9e'), 0.45);
    const far = colors ? new THREE.Color(colors[1]) : SKY_COLORS.haze.clone().lerp(new THREE.Color('#8fa8bd'), 0.3);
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
    this.quality = quality;
    const fog = this.scene.fog;
    fog.near = quality.fogNear * (this.fogScale ?? 1);
    fog.far = quality.fogFar * (this.fogScale ?? 1);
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

  /**
   * Ambiance d'un monde de course (couleurs du ciel, brume, lumières, soleil, montagnes) ;
   * sans thème : retour au ciel de la map principale. `origin` : centre du monde.
   */
  applyTheme(theme, origin = { x: 0, z: 0 }) {
    const u = this.dome.material.uniforms;
    const sky = theme ? theme.sky : null;
    for (const [k, name] of [['zenith', 'uZenith'], ['upper', 'uUpper'], ['rose', 'uRose'], ['horizon', 'uHorizon'], ['ground', 'uGround'], ['sun', 'uSun']]) {
      u[name].value.set(sky ? sky[k] : SKY_COLORS[k]);
    }
    const haze = new THREE.Color(theme ? theme.fog : SKY_COLORS.haze);
    this.scene.fog.color.copy(haze);
    this.scene.background = haze.clone();
    this.fogScale = theme?.fogScale ?? 1;
    this.setQuality(this.quality);
    const az = THREE.MathUtils.degToRad(theme ? theme.sunAzimuth : -62);
    const el = THREE.MathUtils.degToRad(theme ? theme.sunElevation : 40);
    this.sunDir.copy(dirFrom(az, el));
    this.lightDir.copy(dirFrom(az, Math.max(el, THREE.MathUtils.degToRad(30)) + 0.03));
    this.hemi.color.set(theme ? theme.hemi[0] : '#dceaff');
    this.hemi.groundColor.set(theme ? theme.hemi[1] : '#5f6b4c');
    this.hemi.intensity = theme ? theme.hemi[2] : 1.05;
    this.sun.color.set(theme ? theme.sun[0] : '#fff1dc');
    this.sun.intensity = theme ? theme.sun[1] : 2.35;
    this.fill.position.copy(this.lightDir).multiplyScalar(-100).setY(60);
    this.group.remove(this.backdrop);
    this.backdrop.geometry.dispose();
    this.backdrop = this._buildBackdrop(theme ? theme.backdrop : null);
    this.group.add(this.backdrop);
    this.origin = origin;
    this.groundColor = theme?.envGround || (theme ? theme.sky.ground : '#5f6e55');
  }

  /** Carte d'environnement générée à partir du ciel (une par ambiance, gardée en cache). */
  createEnvironment(renderer, key = 'main') {
    this._envs ||= new Map();
    if (this._envs.has(key)) {
      this.envMap = this._envs.get(key);
      return this.envMap;
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const dome = this.dome.clone();
    dome.scale.setScalar(100);
    envScene.add(dome);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 16), new THREE.MeshBasicMaterial({ color: this.groundColor || '#5f6e55' }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -5;
    envScene.add(ground);
    const rt = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose();
    this.envMap = rt.texture;
    this._envs.set(key, this.envMap);
    return this.envMap;
  }

  /** Le dôme et l'ombre suivent la caméra / la voiture. */
  update(cameraPos, focus) {
    this.dome.position.copy(cameraPos);
    const o = this.origin || { x: 0, z: 0 };
    this.backdrop.position.set(o.x + (cameraPos.x - o.x) * 0.85, 0, o.z + (cameraPos.z - o.z) * 0.85);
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
