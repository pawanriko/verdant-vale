import * as THREE from 'three';

/**
 * Pooled light-burst particles for pickups (light seeds, loot, shrines).
 * One draw call, fixed ring buffers, age evaluated in the vertex shader so
 * emitting costs only an attribute upload of the spawned particles.
 */
export class CollectBursts {
  readonly points: THREE.Points;

  private readonly count: number;
  private readonly starts: Float32Array;
  private readonly velocities: Float32Array;
  private readonly births: Float32Array;
  private readonly lifes: Float32Array;
  private readonly colors: Float32Array;
  private cursor = 0;
  private readonly uniforms = { uTime: { value: 0 } };

  constructor(count = 512) {
    this.count = count;
    this.starts = new Float32Array(count * 3);
    this.velocities = new Float32Array(count * 3);
    this.births = new Float32Array(count).fill(-100);
    this.lifes = new Float32Array(count).fill(0.7);
    this.colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) this.starts[i * 3 + 1] = -9999;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.starts, 3));
    geometry.setAttribute('aVelocity', new THREE.BufferAttribute(this.velocities, 3));
    geometry.setAttribute('aBirth', new THREE.BufferAttribute(this.births, 1));
    geometry.setAttribute('aLife', new THREE.BufferAttribute(this.lifes, 1));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aVelocity;
        attribute float aBirth;
        attribute float aLife;
        attribute vec3 aColor;
        uniform float uTime;
        varying vec3 vColor;
        varying float vFade;
        void main() {
          vColor = aColor;
          float age = uTime - aBirth;
          float t = age / max(aLife, 0.001);
          vec3 pos = position;
          if (t < 0.0 || t > 1.0) {
            pos.y = -9999.0;
            vFade = 0.0;
          } else {
            pos += aVelocity * age * (1.0 - 0.35 * t);
            pos.y += age * 0.35;
            vFade = pow(1.0 - t, 1.4);
          }
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          float size = (2.6 * (1.0 - clamp(t, 0.0, 1.0)) + 0.3) * 130.0 / max(1.0, -mv.z);
          gl_PointSize = clamp(size, 0.0, 18.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vFade;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r = length(d);
          if (r > 0.5 || vFade <= 0.003) discard;
          float edge = smoothstep(0.5, 0.05, r);
          gl_FragColor = vec4(vColor, edge * vFade * 0.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.name = 'collect-bursts';
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  emit(x: number, y: number, z: number, color: string, count = 16, speed = 2.2, life = 0.7): void {
    const tint = new THREE.Color(color);
    const now = this.uniforms.uTime.value;
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;
      const theta = Math.random() * Math.PI * 2;
      const up = Math.random() * 2 - 0.4;
      const horizontal = Math.sqrt(Math.max(0, 1 - up * up));
      const velocity = speed * (0.35 + Math.random() * 0.85);
      this.starts[i * 3] = x;
      this.starts[i * 3 + 1] = y;
      this.starts[i * 3 + 2] = z;
      this.velocities[i * 3] = Math.cos(theta) * horizontal * velocity;
      this.velocities[i * 3 + 1] = up * velocity;
      this.velocities[i * 3 + 2] = Math.sin(theta) * horizontal * velocity;
      this.births[i] = now;
      this.lifes[i] = life * (0.7 + Math.random() * 0.6);
      this.colors[i * 3] = tint.r;
      this.colors[i * 3 + 1] = tint.g;
      this.colors[i * 3 + 2] = tint.b;
    }
    const geometry = this.points.geometry;
    for (const name of ['position', 'aVelocity', 'aBirth', 'aLife', 'aColor']) {
      (geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  update(time: number): void {
    this.uniforms.uTime.value = time;
  }
}
