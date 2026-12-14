import * as THREE from 'three';

// One draw call, 96 quads / 192 triangles, no textures and no shadow pass.
// Serves the PLAN mobile <80 calls / <120k triangles budgets. Transparent
// overdraw is not budgeted in PLAN; reduce count/size first if GPU-bound.
const CLOUDS = { count: 96, span: 340, minAltitude: 30, maxAltitude: 90 };

export class Atmosphere {
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  /** Integrated cloud drift (metres, wrapped to the 340 m field). */
  private readonly drift = new THREE.Vector2(0, 0);

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geometry.index = quad.index;
    geometry.attributes = { ...quad.attributes };
    const centers = new Float32Array(CLOUDS.count * 3);
    const sizes = new Float32Array(CLOUDS.count * 2);
    let seed = 72941;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < CLOUDS.count; i++) {
      centers.set([(random() - 0.5) * CLOUDS.span,
        CLOUDS.minAltitude + random() * (CLOUDS.maxAltitude - CLOUDS.minAltitude),
        (random() - 0.5) * CLOUDS.span], i * 3);
      sizes.set([15 + random() * 19, 5 + random() * 7], i * 2);
    }
    geometry.setAttribute('center', new THREE.InstancedBufferAttribute(centers, 3));
    geometry.setAttribute('cloudSize', new THREE.InstancedBufferAttribute(sizes, 2));
    geometry.instanceCount = CLOUDS.count;
    this.material = new THREE.ShaderMaterial({
      fog: true, transparent: true, depthWrite: false,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        time: { value: 0 }, player: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector2(0, 0) },
        ivory: { value: new THREE.Color('#fff3d9') },
        apricot: { value: new THREE.Color('#edc5a2') },
        uLightColor: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        attribute vec3 center;
        attribute vec2 cloudSize;
        uniform float time;
        uniform vec3 player;
        uniform vec2 uWind;
        varying vec2 cloudUv;
        varying float fade;
        void main() {
          cloudUv = uv;
          vec3 world = center;
          world.xz += uWind;
          world.xz = mod(world.xz - player.xz + 170.0, 340.0) - 170.0 + player.xz;
          float distanceToCloud = length(world - cameraPosition);
          // Fade before crossing a billboard, avoiding a visible plane slice.
          fade = smoothstep(3.0, 14.0, distanceToCloud)
            * (1.0 - smoothstep(115.0, 155.0, length(world.xz - player.xz)));
          vec4 mvPosition = viewMatrix * vec4(world, 1.0);
          mvPosition.xy += position.xy * cloudSize;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 ivory;
        uniform vec3 apricot;
        uniform vec3 uLightColor;
        varying vec2 cloudUv;
        varying float fade;
        void main() {
          vec2 p = cloudUv * 2.0 - 1.0;
          float body = exp(-dot(p * vec2(1.4, 2.1), p * vec2(1.4, 2.1)));
          float lobes = 0.82 + 0.18 * cos(p.x * 9.0 + p.y * 3.0);
          float alpha = body * lobes * (1.0 - smoothstep(0.65, 1.0, length(p))) * fade * 0.42;
          if (alpha < 0.003) discard;
          gl_FragColor = vec4(mix(apricot, ivory, smoothstep(-0.8, 0.7, p.y)) * uLightColor, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'botanical-valley-clouds';
    // Centers wrap in the shader; CPU geometry bounds cannot describe them.
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** Day/night + weather tinting so clouds darken under the moon/storms. */
  setLighting(color: THREE.Color, intensity: number): void {
    const clamped = Math.min(2, Math.max(0.02, intensity));
    (this.material.uniforms.uLightColor.value as THREE.Color).setRGB(
      color.r * clamped, color.g * clamped, color.b * clamped,
    );
  }

  /**
   * Absolute elapsed seconds for shader shimmer. Wind (m/s, live weather) is
   * INTEGRATED over dt into a wrapped drift offset — multiplying a varying
   * wind by absolute time would oscillate/teleport the field instead.
   */
  update(time: number, playerPosition: THREE.Vector3, windX = 0.65, windZ = 0, dt = 0): void {
    this.material.uniforms.time.value = time;
    (this.material.uniforms.player.value as THREE.Vector3).copy(playerPosition);
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    const wrap = (v: number) => ((v % 340) + 340) % 340;
    this.drift.set(
      wrap(this.drift.x + THREE.MathUtils.clamp(windX, -6, 6) * step),
      wrap(this.drift.y + THREE.MathUtils.clamp(windZ, -6, 6) * step),
    );
    (this.material.uniforms.uWind.value as THREE.Vector2).copy(this.drift);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
