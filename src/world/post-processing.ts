import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import type { ColorGrade } from '../core/preferences.ts';

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1 },
    uSaturation: { value: 1 },
    uContrast: { value: 1 },
    uVignette: { value: 0 },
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
    uniform float uVignette;
    uniform vec3 uTint;
    varying vec2 vUv;
    void main(){
      vec3 color = texture2D(tDiffuse, vUv).rgb * uExposure;
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, uSaturation);
      color = (color - 0.18) * uContrast + 0.18;
      vec2 p = vUv * 2.0 - 1.0;
      float vignette = 1.0 - uVignette * smoothstep(0.28, 2.0, dot(p, p));
      gl_FragColor = vec4(max(color, vec3(0.0)) * uTint * vignette, 1.0);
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

/**
 * Optional HDR bloom/grade chain. Nothing is allocated until effects or a
 * non-natural grade actually need it: the composer (and its full-size HDR
 * targets) is created lazily, bloom render targets exist only while bloom is
 * on and at half resolution, and everything is disposed again when the chain
 * is bypassed (Balanced preset renders directly with zero post allocation).
 */
export class PostProcessing {
  private composer: EffectComposer | undefined;
  private bloom: UnrealBloomPass | undefined;
  private grade: ShaderPass | undefined;
  private fxaa: FXAAPass | undefined;
  private effectsEnabled = false;
  private bloomStrength = 0.45;
  private gradeName: ColorGrade = 'natural';
  private width = 1;
  private height = 1;
  private pixelRatio = 1;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    // Accumulate scene + pass statistics, then reset once per presented frame
    // in render(); otherwise the HUD only sees the final fullscreen pass.
    this.renderer.info.autoReset = false;
    this.setSize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
  }

  private ensureComposer(): EffectComposer {
    if (!this.composer) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.grade = new ShaderPass(GRADE_SHADER);
      this.fxaa = new FXAAPass();
      this.applyGrade(this.gradeName);
      this.composer.addPass(this.grade);
      this.composer.addPass(new OutputPass());
      this.composer.addPass(this.fxaa);
      this.composer.setPixelRatio(this.pixelRatio);
      this.composer.setSize(this.width, this.height);
    }
    return this.composer;
  }

  private ensureBloom(): void {
    const composer = this.ensureComposer();
    if (!this.bloom) {
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(this.width * this.pixelRatio, this.height * this.pixelRatio),
        // Threshold just under 1: sun disc, lanterns and emissive shrines
        // glow, while lit terrain/sky (<= ~0.9 after ACES headroom) does not
        // wash out. The old 1.15 threshold meant bloom almost never fired.
        this.bloomStrength, 0.32, 0.95,
      );
      // Insert directly after the RenderPass.
      composer.passes.splice(1, 0, this.bloom);
      this.bloom.setSize(this.width * this.pixelRatio, this.height * this.pixelRatio);
    }
    this.bloom.enabled = true;
    this.bloom.strength = this.bloomStrength;
  }

  private removeBloom(): void {
    if (!this.bloom) return;
    const index = this.composer?.passes.indexOf(this.bloom) ?? -1;
    if (this.composer && index >= 0) this.composer.passes.splice(index, 1);
    this.bloom.dispose();
    this.bloom = undefined;
  }

  private disposeComposer(): void {
    if (!this.composer) return;
    this.removeBloom();
    for (const pass of this.composer.passes) pass.dispose?.();
    this.composer.dispose();
    this.composer = undefined;
    this.grade = undefined;
    this.fxaa = undefined;
  }

  private applyGrade(grade: ColorGrade): void {
    this.gradeName = grade;
    const preset = GRADES[grade];
    // FXAA runs whenever the composer does: the composer's render targets
    // have no MSAA, so the canvas antialias flag only covers the direct
    // (no-post) path. Previously FXAA was vivid-only, meaning turning bloom
    // on silently turned antialiasing off. FXAA after OutputPass operates
    // in sRGB, which is what it expects.
    if (this.fxaa) this.fxaa.enabled = true;
    if (this.grade) {
      // A whisper of vignette on every grade (stronger on vivid/mono)
      // focuses the frame; it rides the grade pass that already runs.
      this.grade.uniforms.uVignette.value = grade === 'vivid' ? 0.13 : grade === 'mono' ? 0.18 : 0.07;
      this.grade.uniforms.uExposure.value = preset.exposure;
      this.grade.uniforms.uSaturation.value = preset.saturation;
      this.grade.uniforms.uContrast.value = preset.contrast;
      (this.grade.uniforms.uTint.value as THREE.Vector3).set(...preset.tint);
    }
    this.renderer.toneMappingExposure = 1.05 * preset.exposure;
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = pixelRatio;
    if (this.composer) {
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(this.width, this.height);
      // EffectComposer.setSize resets every pass to full size; re-apply the
      // physical size so UnrealBloomPass's internal halving lands on half of
      // the composer's physical resolution.
      this.bloom?.setSize(this.width * this.pixelRatio, this.height * this.pixelRatio);
    }
  }

  setEffects(enabled: boolean, strength: number): void {
    this.effectsEnabled = enabled;
    this.bloomStrength = strength;
    if (enabled) this.ensureBloom();
    else this.removeBloom();
    if (!this.enabled) this.disposeComposer();
  }

  setGrade(grade: ColorGrade): void {
    this.applyGrade(grade);
    if (this.enabled) this.ensureComposer();
    else this.disposeComposer();
    if (this.effectsEnabled) this.ensureBloom();
  }

  get enabled(): boolean { return this.effectsEnabled || this.gradeName !== 'natural'; }

  /** Diagnostic for tests/QA: whether post render targets currently exist. */
  get allocated(): boolean { return this.composer !== undefined; }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.info.reset();
    if (this.enabled) this.ensureComposer().render();
    else this.renderer.render(scene, camera);
  }

  dispose(): void {
    this.disposeComposer();
  }
}
