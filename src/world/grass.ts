import * as THREE from 'three';
import { riverSurfaceY } from './river-path.ts';
import type { Terrain } from './terrain.ts';

export interface GrassOptions {
  radius?: number;
  tufts?: number;
  seed?: number;
}

const VERTS_PER_TUFT = 12;
const HIDDEN = -9999;

/**
 * A grass field that follows the player.
 *
 * Each tuft is one crossed pair of textured quads. All geometry is baked once;
 * the mesh is translated to a snapped position under the player and the wind
 * runs in the vertex shader, so there are no per-frame instance uploads.
 *
 * The base height of every tuft is resampled from the terrain whenever the
 * patch jumps. An earlier version placed the whole disc at one height, which
 * made grass hover over the river and float off slopes.
 */
export class GrassField {
  readonly mesh: THREE.Mesh;
  readonly radius: number;

  private readonly terrain: Terrain;
  private readonly positions: Float32Array;
  private readonly tuftX: Float32Array;
  private readonly tuftZ: Float32Array;
  private readonly tuftH: Float32Array;
  private readonly positionAttr: THREE.BufferAttribute;
  private lastKey = '';

  private readonly uniforms: {
    uTime: { value: number };
    uMap: { value: THREE.Texture };
    uFogColor: { value: THREE.Color };
    uFogNear: { value: number };
    uFogFar: { value: number };
  };

  constructor(terrain: Terrain, options: GrassOptions = {}) {
    this.terrain = terrain;
    this.radius = options.radius ?? 30;
    const tufts = options.tufts ?? 22000;
    const rand = seeded(options.seed ?? 5150);

    this.tuftX = new Float32Array(tufts);
    this.tuftZ = new Float32Array(tufts);
    this.tuftH = new Float32Array(tufts);

    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const heights: number[] = [];

    const shade = new THREE.Color();

    for (let i = 0; i < tufts; i++) {
      // sqrt keeps density even instead of clustering at the centre.
      const r = Math.sqrt(rand()) * this.radius;
      const a = rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;

      const h = 0.3 + rand() * 0.24;
      const w = 0.15 + rand() * 0.1;
      const rot = rand() * Math.PI;

      this.tuftX[i] = x;
      this.tuftZ[i] = z;
      this.tuftH[i] = h;

      const k = 0.82 + rand() * 0.3;
      shade.setRGB(k, k, k);

      pushTuft(positions, uvs, colors, heights, x, z, h, w, rot, shade);
    }

    this.positions = new Float32Array(positions);
    const geometry = new THREE.BufferGeometry();
    this.positionAttr = new THREE.BufferAttribute(this.positions, 3);
    this.positionAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positionAttr);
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
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float heightFactor;
        attribute vec3 color;
        uniform float uTime;
        varying vec3 vColor;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vFade;

        void main() {
          vColor = color;
          vUv = uv;

          vec4 world = modelMatrix * vec4(position, 1.0);

          // Wind: bend grows with blade height so roots stay planted.
          float phase = world.x * 0.32 + world.z * 0.25;
          float gust = sin(uTime * 1.6 + phase) * 0.6 + sin(uTime * 0.83 + phase * 1.7) * 0.4;
          float bend = gust * 0.16 * heightFactor * heightFactor;
          world.x += bend;
          world.z += bend * 0.7;

          vWorld = world.xyz;

          // Fade toward the patch edge so the circle is never visible.
          float d = length(position.xz) / ${this.radius.toFixed(1)};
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
  }

  update(time: number, playerPos: THREE.Vector3, fog: THREE.Fog): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uFogColor.value.copy(fog.color);
    this.uniforms.uFogNear.value = fog.near;
    this.uniforms.uFogFar.value = fog.far;

    // Snap to 2 m steps: the patch jumps in whole grid units, invisible because
    // tuft placement is static relative to the patch.
    const cx = Math.round(playerPos.x / 2) * 2;
    const cz = Math.round(playerPos.z / 2) * 2;
    const key = `${cx},${cz}`;

    if (key !== this.lastKey) {
      this.lastKey = key;
      this.rebuildHeights(cx, cz);
    }

    this.mesh.position.set(cx, this.centreHeight, cz);
  }

  private centreHeight = 0;

  /** Re-seats every tuft on the terrain; sinks tufts that would stand in water. */
  private rebuildHeights(cx: number, cz: number): void {
    const centre = this.terrain.heightAt(cx, cz);
    this.centreHeight = centre;

    for (let i = 0; i < this.tuftH.length; i++) {
      const wx = cx + this.tuftX[i];
      const wz = cz + this.tuftZ[i];
      const ground = this.terrain.heightAt(wx, wz);

      // Anything at or below the waterline is hidden rather than drawn floating.
      const base = ground < riverSurfaceY(wz) + 0.12 ? HIDDEN : ground - centre;
      const top = base + this.tuftH[i];

      const o = i * VERTS_PER_TUFT * 3;
      const p = this.positions;

      // Heights in push order: [0,0,h, 0,h,h] twice.
      p[o + 1] = base;
      p[o + 4] = base;
      p[o + 7] = top;
      p[o + 10] = base;
      p[o + 13] = top;
      p[o + 16] = top;

      p[o + 19] = base;
      p[o + 22] = base;
      p[o + 25] = top;
      p[o + 28] = base;
      p[o + 31] = top;
      p[o + 34] = top;
    }

    this.positionAttr.needsUpdate = true;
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
