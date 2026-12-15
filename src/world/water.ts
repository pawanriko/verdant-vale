import * as THREE from 'three';
import { riverCenterX, riverSurfaceY, RIVER_HALF_WIDTH } from './river-path.ts';

/**
 * River surface.
 *
 * Deliberately cheap: one ribbon mesh, one draw call, no reflection or
 * refraction passes. Waves are a sum of sines in the vertex shader, the bank
 * fade and depth tint come from the meander curve evaluated in the fragment
 * shader, and the sun glint is a single Blinn term.
 */
export class River {
  readonly mesh: THREE.Mesh;
  readonly uniforms: {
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
  };

  private static readonly SKY_NIGHT = new THREE.Color('#16283f');
  private static readonly SKY_DAY = new THREE.Color('#79aee0');
  private static readonly DEEP_DAY = new THREE.Color('#0e4d7a');
  private static readonly SHALLOW_DAY = new THREE.Color('#3b8ab5');
  private static readonly DEEP_SUNSET = new THREE.Color('#5a4a3f');
  private static readonly SHALLOW_SUNSET = new THREE.Color('#c89a63');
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

      positions.push(cx - width * 0.5, y, z);
      positions.push(cx + width * 0.5, y, z);
      uvs.push(0, t * 48);
      uvs.push(1, t * 48);
    }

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
          // Soft bank edge: fade over a wider band so water meets shore gently.
          float shore = 1.0 - smoothstep(${(RIVER_HALF_WIDTH - 10.5).toFixed(1)}, ${(RIVER_HALF_WIDTH - 0.8).toFixed(1)}, dx);
          shore = pow(shore, 1.35);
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

          float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.2);

          // Deep at the centreline, shallow at the banks. Base water colours
          // are driven by time-of-day on the CPU: clear blue day, golden
          // sunset tint, dark night. Fresnel follows sky (blue/golden/dark).
          float depthMix = 1.0 - smoothstep(2.0, 16.0, dx);
          vec3 color = mix(uShallow, uDeep, depthMix);
          color = mix(color, uSky, fresnel * (0.28 + uDayness * 0.22));
          color *= uLight;

          vec3 halfVec = normalize(viewDir + uSunDir);
          float spec = pow(max(dot(normal, halfVec), 0.0), 42.0);
          float sparkle = pow(max(dot(normal, halfVec), 0.0), 160.0) * (0.6 + 0.4 * flowB);
          color += uSunColor * (spec * 0.38 + sparkle * 0.5);

          // Current streaks racing downstream, brightest mid-channel.
          float streak = smoothstep(0.86, 1.0, sin(vUv.y * 2.4 - uTime * 3.4 + dx * 0.35 + sin(vWorld.x * 1.4) * 2.0) * 0.5 + 0.5);
          color += vec3(0.75, 0.88, 0.9) * streak * 0.07 * depthMix * uLight;

          // Animated foam where the current meets the banks (lit, never glowing).
          float foamBand = smoothstep(${(RIVER_HALF_WIDTH - 6.5).toFixed(1)}, ${(RIVER_HALF_WIDTH - 2.2).toFixed(1)}, dx)
            * (1.0 - smoothstep(${(RIVER_HALF_WIDTH - 1.5).toFixed(1)}, ${(RIVER_HALF_WIDTH - 0.2).toFixed(1)}, dx));
          float foamNoise = 0.5 + 0.5 * sin(vUv.y * 9.0 - uTime * 4.2 + sin(dx * 2.4 + uTime * 1.3) * 2.4);
          float foam = foamBand * smoothstep(0.45, 0.9, foamNoise);
          color += vec3(0.92, 0.97, 0.98) * foam * 0.28 * uLight * (0.25 + 0.75 * uDayness);

          float dist = length(cameraPosition - vWorld);
          color = mix(color, uFogColor, smoothstep(uFogNear, uFogFar, dist));

          float alpha = mix(0.56, 0.9, depthMix) * shore * mix(0.78, 1.0, fresnel);

          gl_FragColor = vec4(color, alpha);

          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.renderOrder = 1;
    this.mesh.name = 'river';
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
      if (lightDir) {
        const dusk = Math.min(1, Math.max(0, 1 - Math.abs(lightDir.y - 0.25) / 0.25)) * dayness;
        sky.lerp(lightColor, dusk * 0.55);
        this.uniforms.uDeep.value.lerp(River.DEEP_SUNSET, dusk * 0.55);
        this.uniforms.uShallow.value.lerp(River.SHALLOW_SUNSET, dusk * 0.72);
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
