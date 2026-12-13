import * as THREE from 'three';
import { riverSurfaceY } from './river-path.ts';
import type { Terrain } from './terrain.ts';

export interface GrassOptions {
  radius?: number;
  tufts?: number;
  seed?: number;
  quality?: 'low' | 'high';
}

const HIDDEN = -9999;

/**
 * Phase 2: one instanced crossed tuft, streamed over deterministic WORLD cells.
 * Overlapping cells retain identical roots/shapes when the window moves.
 * Only compact instance attributes upload on cell crossings; wind/fade are GPU-only.
 */
export class GrassField {
  readonly mesh: THREE.Mesh;
  readonly radius: number;

  private readonly terrain: Terrain;
  private readonly roots: THREE.InstancedBufferAttribute;
  private readonly shapes: THREE.InstancedBufferAttribute;
  private readonly side: number;
  private readonly spacing: number;
  private readonly seed: number;
  private lastKey = '';

  private readonly uniforms: {
    uTime: { value: number };
    uMap: { value: THREE.Texture };
    uFogColor: { value: THREE.Color };
    uFogNear: { value: number };
    uFogFar: { value: number };
    uFocus: { value: THREE.Vector2 };
  };

  constructor(terrain: Terrain, options: GrassOptions = {}) {
    this.terrain = terrain;
    this.radius = options.radius ?? 30;
    const low = options.quality === 'low' || (options.quality === undefined &&
      typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
    const tufts = Math.max(16, Math.min(options.tufts ?? 8000, low ? 3500 : 8000));
    this.side = Math.floor(Math.sqrt(tufts));
    this.spacing = this.radius * 2 / (this.side - 2);
    this.seed = options.seed ?? 5150;

    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const heights: number[] = [];

    pushTuft(positions, uvs, colors, heights, 0, 0, 1, 1, 0, new THREE.Color('white'));
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.instanceCount = this.side * this.side;
    this.roots = new THREE.InstancedBufferAttribute(new Float32Array(geometry.instanceCount * 3), 3);
    this.shapes = new THREE.InstancedBufferAttribute(new Float32Array(geometry.instanceCount * 4), 4);
    this.roots.setUsage(THREE.DynamicDrawUsage);
    this.shapes.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('root', this.roots);
    geometry.setAttribute('shape', this.shapes);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('heightFactor', new THREE.Float32BufferAttribute(heights, 1));
    geometry.computeBoundingSphere();

    this.uniforms = {
      uTime: { value: 0 },
      uMap: { value: makeBladeTexture() },
      uFogColor: { value: new THREE.Color('#cfe0ee') },
      uFogNear: { value: 190 },
      uFogFar: { value: 820 },
      uFocus: { value: new THREE.Vector2() },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float heightFactor;
        attribute vec3 color;
        attribute vec3 root;
        attribute vec4 shape;
        uniform float uTime;
        uniform vec2 uFocus;
        varying vec3 vColor;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vFade;

        void main() {
          vColor = color * shape.w;
          vUv = uv;

          float c = cos(shape.z), s = sin(shape.z);
          vec3 p = vec3((position.x * c - position.z * s) * shape.x,
            position.y * shape.y, (position.x * s + position.z * c) * shape.x);
          vec4 world = modelMatrix * vec4(root + p, 1.0);

          // Wind: bend grows with blade height so roots stay planted.
          float phase = world.x * 0.32 + world.z * 0.25;
          float gust = sin(uTime * 1.6 + phase) * 0.6 + sin(uTime * 0.83 + phase * 1.7) * 0.4;
          float bend = gust * 0.16 * heightFactor * heightFactor;
          world.x += bend;
          world.z += bend * 0.7;

          vWorld = world.xyz;

          // Fade toward the patch edge so the circle is never visible.
          float d = length(root.xz - uFocus) / ${this.radius.toFixed(1)};
          vFade = 1.0 - smoothstep(0.7, 1.0, d);

          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying vec3 vColor;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vFade;

        void main() {
          if (vFade <= 0.02) discard;

          vec4 texel = texture2D(uMap, vUv);
          if (texel.a < 0.45) discard;

          vec3 color = texel.rgb * vColor;
          float depth = length(cameraPosition - vWorld);
          color = mix(color, uFogColor, smoothstep(uFogNear, uFogFar, depth));

          gl_FragColor = vec4(color, vFade);

          // Custom shaders get no automatic tone mapping or sRGB encode; without
          // these two chunks the grass rendered visibly dark.
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'grass';
    this.rebuildHeights(0, 0);
  }

  update(time: number, playerPos: THREE.Vector3, fog: THREE.Fog): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uFogColor.value.copy(fog.color);
    this.uniforms.uFogNear.value = fog.near;
    this.uniforms.uFogFar.value = fog.far;

    this.uniforms.uFocus.value.set(playerPos.x, playerPos.z);
    // Integer world cells determine every tuft, not a translated random patch.
    const cx = Math.floor(playerPos.x / this.spacing);
    const cz = Math.floor(playerPos.z / this.spacing);
    const key = `${cx},${cz}`;

    if (key !== this.lastKey) {
      this.lastKey = key;
      this.rebuildHeights(cx, cz);
    }
  }

  /** Re-seats every tuft on the terrain; sinks tufts that would stand in water. */
  private rebuildHeights(cx: number, cz: number): void {
    for (let z = 0; z < this.side; z++) for (let x = 0; x < this.side; x++) {
      const gx = cx + x - Math.floor(this.side / 2);
      const gz = cz + z - Math.floor(this.side / 2);
      const rand = seeded(this.seed ^ Math.imul(gx, 73856093) ^ Math.imul(gz, 19349663));
      const wx = (gx + rand()) * this.spacing;
      const wz = (gz + rand()) * this.spacing;
      const ground = this.terrain.heightAt(wx, wz);
      const hidden = ground < riverSurfaceY(wz) + 0.12 ||
        Math.abs(wx) > this.terrain.size / 2 || Math.abs(wz) > this.terrain.size / 2;
      const i = z * this.side + x;
      this.roots.setXYZ(i, wx, hidden ? HIDDEN : ground, wz);
      this.shapes.setXYZW(i, 0.15 + rand() * 0.1, 0.3 + rand() * 0.24,
        rand() * Math.PI, 0.82 + rand() * 0.3);
    }
    this.roots.needsUpdate = true;
    this.shapes.needsUpdate = true;
  }
}

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draws a tuft of blades into a 256px canvas. Generating this at runtime keeps
 * the download at zero bytes and lets the palette live in code.
 */
function makeBladeTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Thin, crowded blades with real gaps between them. Wide blades that touch at
  // the base turned every tuft into a solid rectangle and read as patchwork.
  const blades = 26;
  for (let i = 0; i < blades; i++) {
    const t = (i + 0.5) / blades;
    const hash = ((i * 2654435761) % 1000) / 1000;
    const baseX = size * (0.33 + t * 0.34) + (hash - 0.5) * 10;
    const lean = (t - 0.5) * size * 0.95 + (hash - 0.5) * size * 0.08;
    const top = size * (0.03 + hash * 0.4);
    const halfBase = 0.8 + hash * 0.9;
    const halfTip = 0.5 + hash * 0.4;

    ctx.beginPath();
    ctx.moveTo(baseX - halfBase, size);
    ctx.quadraticCurveTo(baseX - halfBase + lean * 0.3, size * 0.45, baseX + lean - halfTip, top);
    ctx.lineTo(baseX + lean + halfTip, top);
    ctx.quadraticCurveTo(baseX + halfBase + lean * 0.3, size * 0.45, baseX + halfBase, size);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, size, 0, top);
    const hue = 90 + hash * 16;
    grad.addColorStop(0, `hsl(${hue}, 40%, 19%)`);
    grad.addColorStop(0.6, `hsl(${hue}, 46%, 34%)`);
    grad.addColorStop(1, `hsl(${hue + 5}, 52%, 52%)`);
    ctx.fillStyle = grad;
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function pushTuft(
  positions: number[],
  uvs: number[],
  colors: number[],
  heights: number[],
  x: number,
  z: number,
  h: number,
  w: number,
  rot: number,
  shade: THREE.Color,
): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);

  for (let q = 0; q < 2; q++) {
    const dirX = q === 0 ? cos : -sin;
    const dirZ = q === 0 ? sin : cos;

    const ax = x - dirX * w;
    const az = z - dirZ * w;
    const bx = x + dirX * w;
    const bz = z + dirZ * w;

    // Two triangles, bottom edge wide, top edge at blade height.
    positions.push(ax, 0, az, bx, 0, bz, ax, h, az);
    positions.push(bx, 0, bz, bx, h, bz, ax, h, az);

    uvs.push(0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1);

    for (let i = 0; i < 6; i++) colors.push(shade.r, shade.g, shade.b);
    heights.push(0, 0, 1, 0, 1, 1);
  }
}
