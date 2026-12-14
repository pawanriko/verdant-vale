import * as THREE from 'three';

/**
 * Pooled water splash particles. One draw call, fixed-size buffers, no
 * allocation per emit — points are resurrected from the pool in a ring.
 */
export class SplashSystem {
  readonly points: THREE.Points;

  private readonly count: number;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private cursor = 0;
  private readonly geometry: THREE.BufferGeometry;

  constructor(count = 260) {
    this.count = count;
    this.positions = new Float32Array(count * 3);
    this.velocities = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count);

    // Park unused particles far below the world instead of toggling visibility.
    for (let i = 0; i < count; i++) this.positions[i * 3 + 1] = -9999;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(count), 1));
    this.geometry = geometry;

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uSize: { value: 26 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        uniform float uSize;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(uSize * (1.0 / max(-mv.z, 0.001)) * 8.0, 1.0, 26.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r = length(d);
          if (r > 0.5) discard;
          float edge = smoothstep(0.5, 0.15, r);
          gl_FragColor = vec4(vec3(0.86, 0.94, 0.98), edge * vAlpha * 0.85);

          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.name = 'splash';
  }

  emit(x: number, y: number, z: number, amount: number, power = 1): void {
    for (let n = 0; n < amount; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;

      const a = Math.random() * Math.PI * 2;
      const speed = (0.6 + Math.random() * 1.4) * power;

      this.positions[i * 3] = x + Math.cos(a) * 0.18;
      this.positions[i * 3 + 1] = y;
      this.positions[i * 3 + 2] = z + Math.sin(a) * 0.18;

      this.velocities[i * 3] = Math.cos(a) * speed;
      this.velocities[i * 3 + 1] = 1.6 + Math.random() * 2.2 * power;
      this.velocities[i * 3 + 2] = Math.sin(a) * speed;

      this.maxLife[i] = this.life[i] = 0.45 + Math.random() * 0.45;
    }
  }

  update(dt: number): void {
    const alpha = this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const alphaArr = alpha.array as Float32Array;

    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) {
        alphaArr[i] = 0;
        continue;
      }

      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.positions[i * 3 + 1] = -9999;
        alphaArr[i] = 0;
        continue;
      }

      this.velocities[i * 3 + 1] -= 9.8 * dt;
      this.positions[i * 3] += this.velocities[i * 3] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;

      alphaArr[i] = Math.max(0, this.life[i] / this.maxLife[i]);
    }

    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    alpha.needsUpdate = true;
  }
}
