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
  private readonly lightUniform: { value: THREE.Color };
  /** Expanding-flat-ring pool: visible ripples where feet/hooves break the surface. */
  private readonly ripples: Array<{ mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; life: number; maxLife: number }> = [];
  private rippleCursor = 0;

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
        uLightColor: { value: new THREE.Color(1, 1, 1) },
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
        uniform vec3 uLightColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r = length(d);
          if (r > 0.5) discard;
          float edge = smoothstep(0.5, 0.15, r);
          gl_FragColor = vec4(vec3(0.86, 0.94, 0.98) * uLightColor, edge * vAlpha * 0.85);

          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.lightUniform = material.uniforms.uLightColor as { value: THREE.Color };

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.name = 'splash';

    const ringGeo = new THREE.RingGeometry(0.42, 0.5, 28);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#dff3fb', transparent: true, opacity: 0,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 3;
      mesh.visible = false;
      this.points.parent?.add(mesh);
      this.ripples.push({ mesh, life: 0, maxLife: 1 });
    }
  }

  /** Groups are added by the caller via `points`; ripples ride along. */
  attachTo(parent: THREE.Object3D): void {
    parent.add(this.points);
    for (const ripple of this.ripples) parent.add(ripple.mesh);
  }

  /** Day/night tint so spray/ripples never glow after dark. */
  setLighting(color: THREE.Color, intensity: number): void {
    const clamped = Math.min(1.6, Math.max(0.04, intensity));
    this.lightUniform.value.setRGB(color.r * clamped, color.g * clamped, color.b * clamped);
    for (const ripple of this.ripples) {
      ripple.mesh.material.color.setRGB(
        0.87 * this.lightUniform.value.r,
        0.95 * this.lightUniform.value.g,
        0.98 * this.lightUniform.value.b,
      );
    }
  }

  emit(x: number, y: number, z: number, amount: number, power = 1): void {
    const ripple = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % this.ripples.length;
    ripple.life = ripple.maxLife = 0.85;
    ripple.mesh.position.set(x, y + 0.03, z);
    ripple.mesh.scale.setScalar(0.4 * power);
    ripple.mesh.visible = true;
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

    for (const ripple of this.ripples) {
      if (ripple.life <= 0) continue;
      ripple.life -= dt;
      if (ripple.life <= 0) {
        ripple.mesh.visible = false;
        ripple.mesh.material.opacity = 0;
        continue;
      }
      const t = 1 - ripple.life / ripple.maxLife;
      ripple.mesh.scale.setScalar(0.4 + t * 3.4);
      ripple.mesh.material.opacity = (1 - t) * 0.55;
    }
  }
}
