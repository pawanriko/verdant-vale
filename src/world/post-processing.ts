import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ColorGrade } from '../core/preferences.ts';

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1 },
    uSaturation: { value: 1 },
    uContrast: { value: 1 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uSaturation;
    uniform float uContrast;
    uniform vec3 uTint;
    varying vec2 vUv;
    void main(){
      vec3 color = texture2D(tDiffuse, vUv).rgb * uExposure;
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, uSaturation);
      color = (color - 0.18) * uContrast + 0.18;
      gl_FragColor = vec4(color * uTint, 1.0);
    }
  `,
};

const GRADES: Record<ColorGrade, { exposure: number; saturation: number; contrast: number; tint: [number, number, number] }> = {
  natural: { exposure: 1, saturation: 1, contrast: 1, tint: [1, 1, 1] },
  golden: { exposure: 1.06, saturation: 1.13, contrast: 1.02, tint: [1.09, 1, 0.82] },
  vivid: { exposure: 1, saturation: 1.36, contrast: 1.08, tint: [1.02, 1.04, 1] },
  dusk: { exposure: 0.94, saturation: 0.94, contrast: 1.09, tint: [0.83, 0.89, 1.09] },
  mono: { exposure: 1.02, saturation: 0, contrast: 1.13, tint: [1.03, 0.99, 0.9] },
};

/** Optional HDR bloom/grade chain. Balanced settings bypass it entirely. */
export class PostProcessing {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private effectsEnabled = false;
  private gradeName: ColorGrade = 'natural';

  private readonly renderer: THREE.WebGLRenderer;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    this.renderer = renderer;
    // Accumulate scene + pass statistics, then reset once per presented frame
    // in render(); otherwise the HUD only sees the final fullscreen pass.
    this.renderer.info.autoReset = false;
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.55, 0.78);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE_SHADER);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.setSize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  setEffects(enabled: boolean, strength: number): void {
    this.effectsEnabled = enabled;
    this.bloom.enabled = enabled;
    this.bloom.strength = strength;
  }

  setGrade(grade: ColorGrade): void {
    this.gradeName = grade;
    const preset = GRADES[grade];
    this.grade.uniforms.uExposure.value = preset.exposure;
    this.grade.uniforms.uSaturation.value = preset.saturation;
    this.grade.uniforms.uContrast.value = preset.contrast;
    (this.grade.uniforms.uTint.value as THREE.Vector3).set(...preset.tint);
    this.renderer.toneMappingExposure = 1.05 * preset.exposure;
  }

  get enabled(): boolean { return this.effectsEnabled || this.gradeName !== 'natural'; }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.info.reset();
    if (this.enabled) this.composer.render();
    else this.renderer.render(scene, camera);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
