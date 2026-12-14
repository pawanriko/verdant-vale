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
  };

  constructor(size = 1000, width = 120, stations = 200) {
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
      uvs.push(0, t * 24);
      uvs.push(1, t * 24);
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
      uDeep: { value: new THREE.Color('#1f5560') },
      uShallow: { value: new THREE.Color('#5aa39a') },
      uSky: { value: new THREE.Color('#8fb4c9') },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.44).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d6') },
      uFogColor: { value: new THREE.Color('#cfe0ee') },
      uFogNear: { value: 190 },
      uFogFar: { value: 820 },
      uLight: { value: new THREE.Color(1, 1, 1) },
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
          float shore = 1.0 - smoothstep(${(RIVER_HALF_WIDTH - 7).toFixed(1)}, ${(RIVER_HALF_WIDTH + 1).toFixed(1)}, dx);
          if (shore <= 0.01) discard;

          // Rebuilding a normal from the wave derivatives keeps the glint moving.
          vec3 normal = normalize(vec3(
            cos(vWorld.x * 0.21 + vWorld.z * 0.42 + uTime * 2.3) * 0.12,
            1.0,
            cos(vWorld.z * 0.17 + vWorld.x * 0.42 - uTime * 1.1) * 0.12
          ));

          float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.2);

          // Deep at the centreline, shallow at the banks.
          float depthMix = 1.0 - smoothstep(3.0, 24.0, dx);
          vec3 color = mix(uShallow, uDeep, depthMix);
          color = mix(color, uSky, fresnel * 0.32);
          color *= uLight;

          vec3 halfVec = normalize(viewDir + uSunDir);
          float spec = pow(max(dot(normal, halfVec), 0.0), 42.0);
          color += uSunColor * spec * 0.38;

          // Slow foam lines following the flow.
          float streak = smoothstep(0.88, 1.0, sin(vUv.y * 1.6 + uTime * 1.3 + dx * 0.12) * 0.5 + 0.5);
          color += vec3(streak * 0.05);

          float dist = length(cameraPosition - vWorld);
          color = mix(color, uFogColor, smoothstep(uFogNear, uFogFar, dist));

          float alpha = mix(0.45, 0.9, depthMix) * shore * mix(0.75, 1.0, fresnel);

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
    this.uniforms.uSky.value.copy(fog.color);
    if (lightColor) {
      const clamped = Math.max(0.05, intensity);
      this.uniforms.uLight.value.copy(lightColor).multiplyScalar(clamped);
      this.uniforms.uSunColor.value.copy(lightColor).multiplyScalar(clamped * 0.8);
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
