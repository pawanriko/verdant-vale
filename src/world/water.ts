import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { riverCenterX, riverSurfaceY, RIVER_HALF_WIDTH } from './river-path.ts';

/** One ribbon, with optional planar reflection and screen-space refraction. */
export class River {
  readonly mesh: THREE.Mesh;
  private mirror?: Reflector;
  private readonly reaches: THREE.Box3[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly size = new THREE.Vector2();
  readonly uniforms: {
    uCapture: { value: boolean };
    uReflection: { value: THREE.Texture | null };
    uRefraction: { value: THREE.FramebufferTexture | null };
    uScreen: { value: boolean };
    uTime: { value: number };
    uDeep: { value: THREE.Color };
    uShallow: { value: THREE.Color };
    uSky: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogNear: { value: number };
    uFogFar: { value: number };
    uLight: { value: THREE.Color };
    uDayness: { value: number };
    uDusk: { value: number };
  };

  private static readonly SKY_NIGHT = new THREE.Color('#16283f');
  private static readonly SKY_DAY = new THREE.Color('#79aee0');
  private static readonly SKY_SUNSET = new THREE.Color('#ffab3d');
  private static readonly DEEP_DAY = new THREE.Color('#0e4d7a');
  private static readonly SHALLOW_DAY = new THREE.Color('#3b8ab5');
  // Sunset base stays blue-teal (never brown/tan); the "golden water" read
  // comes from the strong warm sky reflection + sun glint at dusk.
  private static readonly DEEP_SUNSET = new THREE.Color('#274b63');
  private static readonly SHALLOW_SUNSET = new THREE.Color('#4d7d84');
  private static readonly DEEP_NIGHT = new THREE.Color('#081a2b');
  private static readonly SHALLOW_NIGHT = new THREE.Color('#16344d');

  constructor(size = 2000, width = 120, stations = 400) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const half = size * 0.5;

    for (let i = 0; i <= stations; i++) {
      const t = i / stations;
      const z = -half + size * t;
      const cx = riverCenterX(z);
      const y = riverSurfaceY(z);

      // The whole ribbon's bounding sphere almost always intersects the view.
      if (i > 0) this.reaches[this.reaches.length - 1].expandByPoint(new THREE.Vector3(cx, y, z));
      if (i % 16 === 0 && i < stations) {
        this.reaches.push(new THREE.Box3().expandByPoint(new THREE.Vector3(cx, y, z)));
      }
      positions.push(cx - width * 0.5, y, z);
      positions.push(cx + width * 0.5, y, z);
      uvs.push(0, t * 48);
      uvs.push(1, t * 48);
    }

    const margin = new THREE.Vector3(RIVER_HALF_WIDTH + 4, 0.2, 0);
    for (const reach of this.reaches) reach.expandByVector(margin);
    for (let i = 0; i < stations; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();

    this.uniforms = {
      uCapture: { value: false },
      uReflection: { value: null },
      uRefraction: { value: null },
      uScreen: { value: false },
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color('#0e4d7a') },
      uShallow: { value: new THREE.Color('#3b8ab5') },
      uSky: { value: new THREE.Color('#79aee0') },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.44).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d6') },
      uFogColor: { value: new THREE.Color('#cfe0ee') },
      uFogNear: { value: 190 },
      uFogFar: { value: 820 },
      uLight: { value: new THREE.Color(1, 1, 1) },
      uDayness: { value: 1 },
      uDusk: { value: 0 },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        varying float vWave;
        varying vec2 vUv;

        void main() {
          vUv = uv;
          vec3 p = position;

          // Three overlapping sine trains give believable chop with no textures.
          float w1 = sin(p.x * 0.21 + uTime * 1.4) * 0.055;
          float w2 = sin(p.z * 0.17 - uTime * 1.1) * 0.045;
          float w3 = sin((p.x + p.z) * 0.42 + uTime * 2.3) * 0.022;
          vWave = w1 + w2 + w3;
          p.y += vWave;

          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform bool uCapture;
        uniform bool uScreen;
        uniform sampler2D uReflection;
        uniform sampler2D uRefraction;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uSky;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uTime;
        uniform vec3 uLight;
        uniform float uDayness;
        uniform float uDusk;
        varying vec3 vWorld;
        varying float vWave;
        varying vec2 vUv;

        // Mirrors riverCenterX() on the CPU side.
        float riverCenterX(float z) {
          return sin(z * 0.0034) * 74.0 + sin(z * 0.011) * 17.0;
        }

        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorld);

          // Distance to the meander centreline drives both the bank fade and
          // the depth tint, so the ribbon clips itself against the banks.
          float dx = abs(vWorld.x - riverCenterX(vWorld.z));
          // Broken, organic edge: the shoreline wobbles along the reach so it
          // never reads as the ribbon's straight rectangular boundary.
          float edgeNoise = sin(vWorld.z * 0.55 + sin(vWorld.z * 1.7) * 2.0) * 1.7
            + sin(vWorld.x * 0.9 + vWorld.z * 0.23) * 0.9
            + sin((vWorld.x + vWorld.z) * 0.31) * 0.7;
          float dxEdge = dx + edgeNoise;
          // Soft bank edge: fade over a wider band so water meets shore gently.
          float shore = 1.0 - smoothstep(${(RIVER_HALF_WIDTH - 11.5).toFixed(1)}, ${(RIVER_HALF_WIDTH - 0.5).toFixed(1)}, dxEdge);
          shore = pow(shore, 1.15);
          if (shore <= 0.01) discard;

          // Two flow-scrolled detail layers move downstream (+z with vUv.y),
          // so the current visibly runs instead of standing still. Rebuilding
          // a normal from their derivatives keeps the glint moving.
          float flowA = sin(vWorld.z * 1.9 - uTime * 2.6 + sin(vWorld.x * 0.8 + uTime * 0.7) * 1.4);
          float flowB = sin((vWorld.x + vWorld.z) * 2.7 - uTime * 3.8 + sin(vWorld.z * 0.6 - uTime) * 1.2);
          float flowC = sin(vWorld.z * 5.5 - uTime * 6.0 + vWorld.x * 3.1);
          vec3 normal = normalize(vec3(
            cos(vWorld.x * 0.21 + vWorld.z * 0.42 + uTime * 2.3) * 0.12 + (flowA + flowB * 0.6) * 0.05,
            1.0,
            cos(vWorld.z * 0.17 + vWorld.x * 0.42 - uTime * 1.1) * 0.12 + (flowA * 0.7 + flowC * 0.35) * 0.045
          ));
          // Fade ripple detail with distance: full-strength normals far away
          // alias into sparkling noise (worst at grazing angles down-river);
          // near water keeps the full chop and glint.
          float camDist = length(cameraPosition - vWorld);
          normal.xz *= mix(0.3, 1.0, exp(-camDist * 0.006));
          normal = normalize(normal);

          float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.2);

          // Deep at the centreline, shallow at the banks. Base water colours
          // are driven by time-of-day on the CPU: clear blue day, golden
          // sunset tint, dark night. Fresnel follows sky (blue/golden/dark).
          float depthMix = 1.0 - smoothstep(2.0, 16.0, dx);
          vec3 color = mix(uShallow, uDeep, depthMix) * uLight;
          // Fresnel sky reflection applied after lighting (so sunset gold is
          // not dimmed by the low sun): at dusk the warm sky dominates and
          // the surface reads as golden reflective water, not brown dirt.
          float skyMix = clamp(fresnel * (0.28 + uDayness * 0.22) + fresnel * uDusk * 0.6, uDusk * 0.22, 0.94);
          vec3 skyRefl = uSky * (0.45 + 0.35 * uDayness + uDusk * 0.18);
          if (uCapture) {
            vec2 screen = gl_FragCoord.xy / vec2(textureSize(uRefraction, 0));
            vec2 edge = min(screen, 1.0 - screen);
            float fade = smoothstep(0.0, 0.03, min(edge.x, edge.y));
            vec2 ripple = (mat3(viewMatrix) * vec3(normal.x, 0.0, normal.z)).xy;
            ripple.y += 0.45 * normal.z;
            ripple *= fade * shore;
            vec3 bed = texture2D(uRefraction, screen - ripple * 0.022).rgb;
            if (uScreen) bed = sRGBTransferEOTF(vec4(bed, 1.0)).rgb;
            color = mix(color, bed * vec3(0.62, 0.88, 0.98),
              mix(0.48, 0.15, depthMix) * (1.0 - 0.7 * uDusk));
            // Reflector flips X; all points on the tilted plane project to the same Y.
            vec2 reflected = vec2(1.0 - screen.x, screen.y) + ripple * vec2(-0.038, 0.052);
            skyRefl = mix(skyRefl, texture2D(uReflection, reflected).rgb, 0.86 * fade);
            skyMix = max(skyMix, 0.16 + 0.64 * fresnel);
          }
          color = mix(color, skyRefl, skyMix);

          vec3 halfVec = normalize(viewDir + uSunDir);
          float spec = pow(max(dot(normal, halfVec), 0.0), 90.0);
          float sparkle = pow(max(dot(normal, halfVec), 0.0), 220.0) * (0.6 + 0.4 * flowB);
          color += uSunColor * (spec * 0.12 + sparkle * 0.15);

          // Current streaks racing downstream, brightest mid-channel.
          float streak = smoothstep(0.86, 1.0, sin(vUv.y * 2.4 - uTime * 3.4 + dx * 0.35 + sin(vWorld.x * 1.4) * 2.0) * 0.5 + 0.5);
          color += vec3(0.75, 0.88, 0.9) * streak * 0.07 * depthMix * uLight;

          // Animated foam where the current meets the banks (lit, never glowing).
          float foamBand = smoothstep(${(RIVER_HALF_WIDTH - 7.5).toFixed(1)}, ${(RIVER_HALF_WIDTH - 2.8).toFixed(1)}, dxEdge)
            * (1.0 - smoothstep(${(RIVER_HALF_WIDTH - 2.0).toFixed(1)}, ${(RIVER_HALF_WIDTH - 0.4).toFixed(1)}, dxEdge));
          float foamNoise = 0.5 + 0.5 * sin(vUv.y * 9.0 - uTime * 4.2 + sin(dx * 2.4 + uTime * 1.3) * 2.4);
          float foam = foamBand * smoothstep(0.45, 0.9, foamNoise);
          color += vec3(0.92, 0.97, 0.98) * foam * 0.28 * uLight * (0.25 + 0.75 * uDayness);

          // Procedural caustics in the shallows: two interfering sine
          // lattices fake the dancing light web on the riverbed. Gated to
          // shallow, sunlit water and faded with distance so it never
          // aliases into noise down-river.
          float causticA = sin(vWorld.x * 2.3 + uTime * 1.4 + sin(vWorld.z * 1.9 - uTime) * 1.6);
          float causticB = sin(vWorld.z * 2.7 - uTime * 1.2 + sin(vWorld.x * 1.6 + uTime * 0.8) * 1.6);
          float caustic = pow(abs(causticA * causticB), 3.0);
          color += vec3(0.55, 0.82, 0.88) * caustic
            * (1.0 - depthMix) * uDayness * exp(-camDist * 0.01) * 0.22 * uLight;

          float dist = length(cameraPosition - vWorld);
          color = mix(color, uFogColor, smoothstep(uFogNear, uFogFar, dist));

          float alpha = mix(0.56, 0.9, depthMix) * shore * mix(0.78, 1.0, fresnel);
          // At dusk the surface turns opaque-golden so the brown bed never shows through.
          alpha = clamp(alpha * (0.88 + uDusk * 0.3), 0.0, 1.0);
          if (uCapture) alpha = mix(0.88, 0.98, depthMix) * shore;

          gl_FragColor = vec4(color, alpha);

          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.renderOrder = 1;
    this.mesh.name = 'river';
    // Run inside the main render, after opaque geometry and the frame stats reset.
    this.mesh.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      const mirror = this.mirror;
      if (!mirror || !this.uniforms.uCapture.value) return;
      const target = renderer.getRenderTarget();
      if (target) this.size.set(target.width, target.height);
      else renderer.getDrawingBufferSize(this.size);
      const { x: width, y: height } = this.size;
      const type = target?.texture.type ?? THREE.UnsignedByteType;
      let frame = this.uniforms.uRefraction.value;
      if (!frame || frame.image.width !== width || frame.image.height !== height || frame.type !== type) {
        frame?.dispose();
        frame = new THREE.FramebufferTexture(width, height);
        frame.type = type;
        frame.minFilter = frame.magFilter = THREE.LinearFilter;
        this.uniforms.uRefraction.value = frame;
      }
      this.uniforms.uScreen.value = !target;
      renderer.copyFramebufferToTexture(frame);
      this.mesh.visible = false;
      try {
        mirror.onBeforeRender(renderer, scene, camera, geometry, material, group);
      } finally {
        this.mesh.visible = true;
      }
    };
    material.addEventListener('dispose', () => this.releaseCaptures());
  }

  private releaseCaptures(): void {
    this.mirror?.dispose();
    this.mirror = undefined;
    this.uniforms.uReflection.value = null;
    this.uniforms.uRefraction.value?.dispose();
    this.uniforms.uRefraction.value = null;
    this.uniforms.uCapture.value = false;
  }

  prepare(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, enabled: boolean): void {
    this.uniforms.uCapture.value = false;
    if (!enabled) {
      if (this.mirror) this.releaseCaptures();
      return;
    }
    if (!this.mesh.visible || !scene.visible) return;
    camera.updateWorldMatrix(true, false);
    const eye = camera.matrixWorld.elements;
    if (eye[13] <= riverSurfaceY(eye[14]) + 0.05) return;
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (!this.reaches.some(box => this.frustum.intersectsBox(box))) return;

    renderer.getDrawingBufferSize(this.size);
    const scale = Math.min(0.33, 512 / Math.max(1, this.size.x, this.size.y));
    const width = Math.max(1, Math.round(this.size.x * scale));
    const height = Math.max(1, Math.round(this.size.y * scale));
    if (!this.mirror) {
      // The meander changes X only. One obliquely clipped mirror spans every reach.
      this.mirror = new Reflector(this.mesh.geometry, { textureWidth: width, textureHeight: height, multisample: 0 });
      this.mirror.position.y = riverSurfaceY(0);
      this.mirror.rotation.x = -Math.PI / 2 + Math.atan(riverSurfaceY(0) - riverSurfaceY(1));
      this.mirror.updateMatrixWorld();
      this.uniforms.uReflection.value = this.mirror.getRenderTarget().texture;
    }
    this.mirror.getRenderTarget().setSize(width, height);
    this.uniforms.uCapture.value = true;
  }

  update(time: number, fog: THREE.Fog, lightColor?: THREE.Color, intensity = 1, lightDir?: THREE.Vector3): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uFogColor.value.copy(fog.color);
    this.uniforms.uFogNear.value = fog.near;
    this.uniforms.uFogFar.value = fog.far;
    if (lightColor) {
      const clamped = Math.max(0.05, intensity);
      this.uniforms.uLight.value.copy(lightColor).multiplyScalar(clamped);
      this.uniforms.uSunColor.value.copy(lightColor).multiplyScalar(clamped * 0.8);
      // Time-of-day water response: clear blue day, warm golden sunset,
      // dark desaturated night. Sky reflection follows the same arc.
      const dayness = Math.min(1, Math.max(0, (intensity - 0.35) / 0.75));
      this.uniforms.uDayness.value = dayness;
      const sky = this.uniforms.uSky.value;
      sky.copy(River.SKY_NIGHT).lerp(River.SKY_DAY, dayness);
      this.uniforms.uDeep.value.copy(River.DEEP_NIGHT).lerp(River.DEEP_DAY, dayness);
      this.uniforms.uShallow.value.copy(River.SHALLOW_NIGHT).lerp(River.SHALLOW_DAY, dayness);
      this.uniforms.uDusk.value = 0;
      if (lightDir) {
        // Wide dusk band around low sun; not gated hard by dayness (which is
        // already falling at sunset) so the golden hour actually engages.
        const band = Math.min(1, Math.max(0, 1 - Math.abs(lightDir.y - 0.22) / 0.38));
        const dusk = band * (0.35 + 0.65 * dayness);
        this.uniforms.uDusk.value = dusk;
        // Golden reflection: sky swings to warm sunset gold, body tint stays
        // blue-teal (lerped only part-way so it never reads as mud).
        sky.lerp(River.SKY_SUNSET, Math.min(0.95, dusk * 1.05));
        sky.lerp(lightColor, dusk * 0.12);
        this.uniforms.uDeep.value.lerp(River.DEEP_SUNSET, dusk * 0.5);
        this.uniforms.uShallow.value.lerp(River.SHALLOW_SUNSET, dusk * 0.55);
        this.uniforms.uSunColor.value.lerp(new THREE.Color('#ffcc88'), dusk * 0.35);
      }
    }
    if (lightDir) this.uniforms.uSunDir.value.copy(lightDir);
  }

  /** True when the given point is inside the water volume. */
  static contains(x: number, y: number, z: number): boolean {
    return (
      y < riverSurfaceY(z) + 0.45 &&
      Math.abs(x - riverCenterX(z)) < RIVER_HALF_WIDTH - 2
    );
  }
}
