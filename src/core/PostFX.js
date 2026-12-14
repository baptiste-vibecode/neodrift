// Chaîne de rendu de NeoDrift.
// - Qualité basse : rendu direct à l'écran (tone mapping appliqué par les matériaux), aucun coût.
// - Qualités moyenne et haute : rendu HDR (HalfFloat, MSAA) → bloom sur ce qui dépasse 1.0
//   (feux, phares, NeoCoins, soleil) → passe finale (flou de vitesse radial, étalonnage chaud,
//   vignette) → OutputPass (tone mapping + sRGB une seule fois, à la fin).
// Les réglages (exposition, bloom, étalonnage) sont dans config/settings.js (RENDER).

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RENDER } from '../config/settings.js';

const TONE_MAPPINGS = {
  agx: THREE.AgXToneMapping,
  aces: THREE.ACESFilmicToneMapping,
  neutral: THREE.NeutralToneMapping,
};

/** Passe finale : flou de vitesse, étalonnage, vignette (espace linéaire, avant le tone mapping). */
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeed: { value: 0 },
    uVignette: { value: RENDER.vignette },
    uLift: { value: new THREE.Color(RENDER.grade.lift) },
    uGain: { value: new THREE.Color(RENDER.grade.gain) },
    uSaturation: { value: RENDER.grade.saturation },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeed, uVignette, uSaturation, uAspect;
    uniform vec3 uLift, uGain;
    varying vec2 vUv;
    void main() {
      vec3 col;
      vec2 dir = vUv - vec2(0.5, 0.54);
      if (uSpeed > 0.02) {
        // flou radial sur les bords seulement : le centre (la voiture, la route) reste net
        float edge = smoothstep(0.14, 0.72, length(dir));
        col = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          float t = float(i) / 7.0;
          col += texture2D(tDiffuse, vUv - dir * t * uSpeed * edge * 0.06).rgb;
        }
        col /= 8.0;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }
      // étalonnage : ombres légèrement violettes, hautes lumières chaudes, saturation douce
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = col * uGain + uLift * (1.0 - clamp(luma, 0.0, 1.0));
      // vignette ovale
      vec2 v = dir * vec2(uAspect, 1.0) * 1.1;
      col *= 1.0 - uVignette * smoothstep(0.35, 1.05, dot(v, v));
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = false;
    renderer.toneMapping = TONE_MAPPINGS[RENDER.toneMapping] ?? THREE.AgXToneMapping;
    renderer.toneMappingExposure = RENDER.exposure;
    this.composer = null;
    this.speed = 0;
  }

  /** Active ou coupe la chaîne HDR selon la qualité. */
  setQuality(quality) {
    this.enabled = !!quality.postFX;
    if (this.enabled && !this.composer) this._build(quality);
    if (this.composer) {
      this.bloom.enabled = quality.bloom !== false;
      this.setSize();
    }
  }

  _build() {
    const size = this.renderer.getSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // bloom à demi-résolution (coût divisé par 4) : seul ce qui dépasse le seuil brille
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), RENDER.bloom.strength, RENDER.bloom.radius, RENDER.bloom.threshold);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());
  }

  setSize() {
    if (!this.composer) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(size.x, size.y);
    // le bloom n'a pas besoin de la pleine définition
    const pr = this.renderer.getPixelRatio();
    this.bloom.setSize(Math.round(size.x * pr * 0.5), Math.round(size.y * pr * 0.5));
    this.final.uniforms.uAspect.value = size.x / Math.max(1, size.y);
  }

  /** `speed` dans [0, 1] : intensité du flou de vitesse. */
  render(speed = 0) {
    if (!this.enabled) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.final.uniforms.uSpeed.value = speed;
    this.composer.render();
  }
}
