import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Noise2D, clamp, smoothstep } from '../core/noise.ts';
import type { Terrain } from './terrain.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';

export interface VegetationOptions {
  biomeIndex?: number;
  /** 1 = desktop density, 0.5 = mobile. */
  density?: number;
  seed?: number;
}

type Kind = 'pine' | 'broadleaf' | 'shrub' | 'rock';

interface Placed {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  trunkRadius: number;
  trunkHeight: number;
}

const CHUNK = 250; // 250 m chunks (8x8 on the 2 km map); visibility is distance-culled

/** Deterministic 32-bit PRNG so the forest is identical across reloads. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Chunked, instanced vegetation with streamed trunk colliders.
 *
 * Three rules keep this cheap:
 *  1. one InstancedMesh per (chunk, kind) - never one object per tree
 *  2. transforms are baked once; nothing is rewritten per frame
 *  3. colliders exist only for the 3x3 chunk neighbourhood around the player
 */
export class Vegetation {
  readonly group = new THREE.Group();

  private readonly meshes: { mesh: THREE.InstancedMesh; cx: number; cz: number; count: number }[] = [];
  private readonly kinds: Record<Kind, Placed[]> = {
    pine: [],
    broadleaf: [],
    shrub: [],
    rock: [],
  };

  /** Half extent of the streamed chunk grid (terrain.size/2 + 12). */
  private readonly mapHalf: number;
  /** Chunks per axis (terrain.size / CHUNK). */
  private readonly chunksPerAxis: number;
  private readonly colliderChunks = new Map<string, RAPIER.Collider[]>();
  private readonly staticBody: RAPIER.RigidBody;
  private readonly terrain: Terrain;
  private readonly world: RAPIER.World;
  private lastChunkKey = '';
  /** Shared wind uniforms for the foliage sway shader (time in seconds). */
  private readonly swayUniforms = { uTime: { value: 0 }, uWind: { value: 1 } };
  /**
   * Leaf-translucency uniforms (fake SSS): sun direction + tint, updated
   * once per frame from main. Shared by reference into every foliage
   * material program, so the whole forest costs two uniform uploads.
   */
  private readonly leafUniforms = {
    uLeafSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.44).normalize() },
    uLeafSunTint: { value: new THREE.Color(1, 0.92, 0.78) },
  };

  /** Feed the live sun into the leaf-translucency shader. */
  setSunLight(direction: THREE.Vector3, color: THREE.Color, intensity: number): void {
    this.leafUniforms.uLeafSunDir.value.copy(direction).normalize();
    const strength = Math.min(1.4, Math.max(0, intensity)) * 0.42;
    this.leafUniforms.uLeafSunTint.value.copy(color).multiplyScalar(strength);
  }

  constructor(terrain: Terrain, world: RAPIER.World, options: VegetationOptions = {}) {
    const density = options.density ?? 1;
    const rand = mulberry32(options.seed ?? 99173);
    const noise = new Noise2D(options.seed ?? 424242);

    this.terrain = terrain;
    this.world = world;
    this.mapHalf = terrain.size / 2 + 12;
    this.chunksPerAxis = Math.ceil(terrain.size / CHUNK);
    this.staticBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

    // Scatter attempts scale with map area so density (per m²) is unchanged.
    const areaScale = (terrain.size / 1000) * (terrain.size / 1000);
    const biome = options.biomeIndex ?? 0;
    this.scatter(rand, noise, Math.round(8000 * areaScale * density), biome);
    this.buildMeshes(biome);
  }

  // ---------------------------------------------------------------- scattering

  private scatter(rand: () => number, noise: Noise2D, attempts: number, biome: number): void {
    const half = this.mapHalf;
    const bound = this.terrain.size / 2 - 20;
    const spawn = this.terrain.findSpawn();

    for (let i = 0; i < attempts; i++) {
      const x = (rand() * 2 - 1) * half;
      const z = (rand() * 2 - 1) * half;
      if (Math.abs(x) > bound || Math.abs(z) > bound) continue;
      if (Math.hypot(x-spawn.x,z-spawn.z)<12 || this.terrain.builtUp(x,z)) continue;

      const h = this.terrain.heightAt(x, z);
      if (h > 108) continue; // snow line: nothing grows

      const slope =
        Math.abs(this.terrain.heightAt(x + 3, z) - h) +
        Math.abs(this.terrain.heightAt(x, z + 3) - h);

      const toRiver = Math.abs(x - riverCenterX(z));
      const inWater = h < riverSurfaceY(z) + 0.4;
      // Realm biome exclusion: desert is arid (only a few rocks), snow realm sparse.
      // Centres match realms.ts anchors (±500) on the 2 km map.
      const desert = biome === 0 && Math.hypot(x - 500, z - 500) < 165;
      const snowRealm = biome === 0 && Math.hypot(x + 500, z + 500) < 165;
      const forestDistrict = Math.hypot(x - 500, z + 500) < 260;
      if (desert) {
        if (!inWater && slope > 0.9 && rand() < 0.12) this.add('rock', x, h, z, rand, 0.6, 2.4);
        continue;
      }
      if (snowRealm) {
        if (!inWater && h < 95 && rand() < 0.08) this.add('pine', x, h, z, rand, 0.7, 1.2);
        else if (!inWater && rand() < 0.04) this.add('rock', x, h, z, rand, 0.5, 1.8);
        continue;
      }

      // Forest patchiness: low-frequency noise gates tree density so the world
      // has groves and clearings instead of an even carpet. The NE forest
      // district biases the gate fully open (dense woodland).
      const grove = forestDistrict
        ? 1
        : smoothstep(0.05, 0.55, noise.fbm(x * 0.004, z * 0.004, 3));

      if (inWater) continue;

      if (slope > 0.9) {
        if (rand() < 0.22) this.add('rock', x, h, z, rand, 0.5, 2.6);
        continue;
      }
      if (toRiver < 26 && h < 2.5) {
        if (rand() < 0.25) this.add('rock', x, h, z, rand, 0.4, 1.8);
        continue;
      }
      if (toRiver < 55 && rand() < 0.55) {
        if (rand() < 0.5) this.add('shrub', x, h, z, rand, 0.7, 1.6);
        continue;
      }

      if (h > 62) {
        if (rand() < 0.55 + grove * 0.4) this.add('pine', x, h, z, rand, 1.0, 2.0);
        else if (rand() < 0.3) this.add('rock', x, h, z, rand, 0.6, 2.2);
      } else if (h > 6) {
        const roll = rand();
        if (roll < grove * (biome === 3 ? 0.08 : biome === 1 ? 0.78 : 0.55)) this.add('broadleaf', x, h, z, rand, 1.1, 1.7);
        else if (roll < grove * 0.8 + 0.12) this.add('pine', x, h, z, rand, 0.9, 1.6);
        else if (roll < 0.55) this.add('shrub', x, h, z, rand, 0.8, 1.8);
      } else if (rand() < 0.35) {
        this.add('shrub', x, h, z, rand, 0.7, 1.4);
      }
    }
  }

  private add(
    kind: Kind,
    x: number,
    y: number,
    z: number,
    rand: () => number,
    minScale: number,
    maxScale: number,
  ): void {
    const scale = minScale + rand() * (maxScale - minScale);
    const isRock = kind === 'rock';
    this.kinds[kind].push({
      x,
      y: y - 0.12,
      z,
      yaw: rand() * Math.PI * 2,
      scale,
      trunkRadius: isRock ? 0.9 * scale : 0.22 * scale + 0.12,
      trunkHeight: isRock ? 1.2 * scale : (kind === 'shrub' ? 1.0 : 2.6) * scale,
    });
  }

  // ---------------------------------------------------------------- geometry

  private buildMeshes(biome: number): void {
    const palette = CANOPIES[biome] ?? CANOPIES[0];
    const geometries: Record<Kind, THREE.BufferGeometry> = {
      pine: buildPine(palette),
      broadleaf: buildBroadleaf(palette),
      shrub: buildShrub(palette),
      rock: buildRock(),
    };

    const foliageMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      flatShading: true,
    });
    // Leaf/canopy sway: displacement grows with local height so trunks stay
    // rooted; phase varies per instance so groves ripple instead of pulsing.
    foliageMaterial.onBeforeCompile = shader => {
      shader.uniforms.uTime = this.swayUniforms.uTime;
      shader.uniforms.uWind = this.swayUniforms.uWind;
      shader.uniforms.uLeafSunDir = this.leafUniforms.uLeafSunDir;
      shader.uniforms.uLeafSunTint = this.leafUniforms.uLeafSunTint;
      shader.vertexShader = ('uniform float uTime;\nuniform float uWind;\n'
        + 'varying vec3 vLeafWorldPos;\nvarying vec3 vLeafWorldNormal;\n')
        + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 swayOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float swayPhase = swayOrigin.x * 0.35 + swayOrigin.z * 0.27;
          float swayAmt = smoothstep(0.15, 3.2, transformed.y);
          float swaySin = sin(uTime * 1.7 + swayPhase) + 0.5 * sin(uTime * 3.1 + swayPhase * 1.7);
          transformed.x += swaySin * 0.05 * swayAmt * uWind;
          transformed.z += cos(uTime * 1.35 + swayPhase * 1.3) * 0.04 * swayAmt * uWind;
          // World pos/normal for the translucency term. Instance scale is
          // uniform, so mat3(instanceMatrix) needs no inverse-transpose.
          vLeafWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vLeafWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        }`,
      );
      // Leaf translucency (fake subsurface scattering) + fresnel rim:
      // sunlight glows through canopies when looking toward the sun, the
      // single biggest "alive forest" cue in the reference reels. Gated by
      // greenness so trunks (r > g) do not glow; cost is a few ALU ops on
      // foliage pixels only, no extra pass or texture.
      shader.fragmentShader = ('uniform vec3 uLeafSunDir;\nuniform vec3 uLeafSunTint;\n'
        + 'varying vec3 vLeafWorldPos;\nvarying vec3 vLeafWorldNormal;\n')
        + shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec3 leafView = normalize(cameraPosition - vLeafWorldPos);
            vec3 leafNormal = normalize(vLeafWorldNormal);
            float leafMask = smoothstep(0.01, 0.10, diffuseColor.g - diffuseColor.r);
            float backLight = pow(clamp(dot(leafView, -uLeafSunDir) * 0.5 + 0.5, 0.0, 1.0), 3.0);
            float wrap = clamp((dot(leafNormal, uLeafSunDir) + 0.6) / 1.6, 0.0, 1.0);
            totalEmissiveRadiance += diffuseColor.rgb * uLeafSunTint
              * (backLight * wrap * leafMask);
            float rim = pow(1.0 - clamp(dot(leafNormal, leafView), 0.0, 1.0), 3.0);
            totalEmissiveRadiance += uLeafSunTint * rim * 0.10 * leafMask;
          }`,
        );
    };
    // Distinct cache key: the injected code is not part of three's default
    // program cache key for onBeforeCompile materials.
    foliageMaterial.customProgramCacheKey = () => 'verdant-foliage-v2';
    const shrubMaterial = biome === 2 ? foliageMaterial.clone() : foliageMaterial;
    if (biome === 2) {
      shrubMaterial.onBeforeCompile = foliageMaterial.onBeforeCompile;
      shrubMaterial.customProgramCacheKey = foliageMaterial.customProgramCacheKey;
      shrubMaterial.emissive.set('#1d92ae');
    }
    const rockMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.97,
      metalness: 0,
      flatShading: true,
    });

    const buckets = new Map<string, Placed[]>();
    for (const kind of Object.keys(this.kinds) as Kind[]) {
      for (const p of this.kinds[kind]) {
        const cx = Math.floor((p.x + this.mapHalf) / CHUNK);
        const cz = Math.floor((p.z + this.mapHalf) / CHUNK);
        const key = `${kind}|${cx}|${cz}`;
        const bucket = buckets.get(key);
        if (bucket) bucket.push(p);
        else buckets.set(key, [p]);
      }
    }

    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    for (const [key, items] of buckets) {
      const [kindName, cxs, czs] = key.split('|');
      const kind = kindName as Kind;
      const cx = Number(cxs);
      const cz = Number(czs);

      const mesh = new THREE.InstancedMesh(geometries[kind], kind === 'rock' ? rockMaterial : kind === 'shrub' ? shrubMaterial : foliageMaterial, items.length);
      mesh.name = `veg-${key}`;
      mesh.castShadow = kind === 'pine' || kind === 'broadleaf';
      mesh.receiveShadow = true;

      for (let i = 0; i < items.length; i++) {
        const p = items[i];
        pos.set(p.x, p.y, p.z);
        quat.setFromAxisAngle(UP, p.yaw);
        scl.set(p.scale, p.scale, p.scale);
        matrix.compose(pos, quat, scl);
        mesh.setMatrixAt(i, matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.meshes.push({ mesh, cx, cz, count: items.length });
    }
  }

  // ---------------------------------------------------------------- streaming

  /** Call once per frame with the player position. Cheap when nothing changed. */
  update(playerPos: THREE.Vector3, time = 0, wind = 1): void {
    this.swayUniforms.uTime.value = time;
    this.swayUniforms.uWind.value = Math.max(0, Math.min(3, wind));
    for (const item of this.meshes) {
      const x = item.cx * CHUNK - this.mapHalf + CHUNK / 2;
      const z = item.cz * CHUNK - this.mapHalf + CHUNK / 2;
      const distance = Math.hypot(x - playerPos.x, z - playerPos.z);
      item.mesh.visible = distance < 650;
      item.mesh.count = Math.ceil(item.count * (distance > 420 ? 0.25 : distance > 280 ? 0.6 : 1));
    }
    const cx = Math.floor((playerPos.x + this.mapHalf) / CHUNK);
    const cz = Math.floor((playerPos.z + this.mapHalf) / CHUNK);
    const key = `${cx},${cz}`;
    if (key === this.lastChunkKey) return;
    this.lastChunkKey = key;

    // Only the immediate neighbourhood gets real colliders.
    const wanted = new Set<string>();
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const wcx = cx + dx;
        const wcz = cz + dz;
        if (wcx < 0 || wcz < 0 || wcx >= this.chunksPerAxis || wcz >= this.chunksPerAxis) continue;
        const k = `${wcx},${wcz}`;
        wanted.add(k);
        if (!this.colliderChunks.has(k)) this.addChunkColliders(wcx, wcz, k);
      }
    }

    for (const [k, colliders] of this.colliderChunks) {
      if (wanted.has(k)) continue;
      for (const c of colliders) this.world.removeCollider(c, false);
      this.colliderChunks.delete(k);
    }

    // Shadow casting only matters near the player (shadow camera is ~48 m wide).
    for (const { mesh, cx: mcx, cz: mcz } of this.meshes) {
      const near = Math.abs(mcx - cx) <= 1 && Math.abs(mcz - cz) <= 1;
      mesh.castShadow = near && (mesh.name.includes('pine') || mesh.name.includes('broadleaf'));
    }
  }

  private addChunkColliders(cx: number, cz: number, key: string): void {
    const colliders: RAPIER.Collider[] = [];

    for (const kind of ['pine', 'broadleaf', 'shrub', 'rock'] as Kind[]) {
      for (const p of this.kinds[kind]) {
        const pcx = Math.floor((p.x + this.mapHalf) / CHUNK);
        const pcz = Math.floor((p.z + this.mapHalf) / CHUNK);
        if (pcx !== cx || pcz !== cz) continue;
        if (kind === 'rock' && p.scale < 0.6) continue; // only tiny pebbles stay walk-through clutter
        const radius = kind === 'shrub' ? 0.85 * p.scale : p.trunkRadius;

        const desc = RAPIER.ColliderDesc.cylinder(p.trunkHeight * 0.5, radius).setTranslation(
          p.x,
          p.y + p.trunkHeight * 0.5,
          p.z,
        );
        colliders.push(this.world.createCollider(desc, this.staticBody));
      }
    }

    this.colliderChunks.set(key, colliders);
  }

  /** Total instances, useful for the startup report. */
  get instanceCount(): number {
    return this.meshes.reduce((sum, m) => sum + m.mesh.count, 0);
  }

  get meshCount(): number {
    return this.meshes.length;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------ geometry

function paint(source: THREE.BufferGeometry, color: string, jitter = 0.04): THREE.BufferGeometry {
  // Rapier-style gotcha: mergeGeometries refuses to mix indexed and non-indexed
  // inputs, and Icosahedron/Dodecahedron are non-indexed while Cylinder/Cone are
  // indexed. Normalising to non-indexed here also gives the faceted low-poly
  // shading the art direction wants.
  const geo = source.index ? source.toNonIndexed() : source;
  // THREE.Color already converts sRGB hex to linear on construction.
  const base = new THREE.Color(color);
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = 1 + (((i * 2654435761) % 1000) / 1000 - 0.5) * jitter * 2;
    colors[i * 3] = clamp(base.r * k, 0, 1);
    colors[i * 3 + 1] = clamp(base.g * k, 0, 1);
    colors[i * 3 + 2] = clamp(base.b * k, 0, 1);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function mergeOrThrow(parts: THREE.BufferGeometry[], label: string): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error(`vegetation: failed to merge ${label} geometry`);
  return merged;
}

// Thread plan phase 1: pine tiers, broadleaf lobes and undergrowth.
const CANOPIES = [
  ['#326853','#50865d','#80ac65','#8bbd58','#579752','#c2d773','#9dcb60','#69a45b'],
  ['#903737','#cd5524','#ff9940','#e87720','#b33329','#ffd259','#ffae29','#c64529'],
  ['#25265b','#483680','#8666dd','#6954b0','#333e86','#d67dfa','#967aff','#65ffdb'],
  ['#325973','#85b4c8','#f4ffff','#b3d3df','#6792ae','#e2faff','#fbffff','#83a5c4'],
  ['#337e85','#5dbfab','#b4edd3','#e591ac','#b46895','#ffdec6','#ffc3c6','#69c8af'],
];

function buildPine(p: string[]): THREE.BufferGeometry {
  const trunk = paint(new THREE.CylinderGeometry(0.16, 0.26, 2.6, 6, 1), '#4a3524');
  trunk.translate(0, 1.3, 0);

  const coneA = paint(new THREE.ConeGeometry(1.55, 2.6, 10, 1), p[0]);
  coneA.translate(0, 2.7, 0);

  const coneB = paint(new THREE.ConeGeometry(1.12, 2.2, 10, 1), p[1]);
  coneB.translate(0, 4.1, 0);

  const coneC = paint(new THREE.ConeGeometry(0.68, 1.7, 8, 1), p[2]);
  coneC.translate(0, 5.3, 0);

  return mergeOrThrow([trunk, coneA, coneB, coneC], 'pine');
}

function buildBroadleaf(p: string[]): THREE.BufferGeometry {
  const trunk = paint(new THREE.CylinderGeometry(0.18, 0.32, 2.2, 6, 1), '#513a26');
  trunk.translate(0, 1.1, 0);

  const branch = paint(new THREE.CylinderGeometry(0.07, 0.12, 1.7, 5, 1), '#513a26');
  branch.translate(0, 0.85, 0);
  branch.rotateZ(0.7);
  branch.translate(-0.35, 1.55, 0.15);

  const crown = paint(new THREE.IcosahedronGeometry(1.75, 1), p[3]);
  crown.scale(1.15, 0.95, 1.15);
  crown.translate(0, 3.2, 0);

  const left = paint(new THREE.IcosahedronGeometry(1.1, 0), p[4]);
  left.scale(1.1, 0.75, 1);
  left.translate(-1.15, 2.55, 0.2);
  const right = paint(new THREE.IcosahedronGeometry(1.28, 0), p[5]);
  right.scale(1.1, 0.8, 1);
  right.translate(0.95, 3.05, -0.3);
  const top = paint(new THREE.IcosahedronGeometry(0.95, 0), p[6]);
  top.scale(1, 0.8, 1);
  top.translate(0.15, 4.05, 0.25);
  return mergeOrThrow([trunk, branch, crown, left, right, top], 'broadleaf');
}

function buildShrub(p: string[]): THREE.BufferGeometry {
  const a = paint(new THREE.IcosahedronGeometry(0.75, 0), p[7]);
  a.scale(1.2, 0.8, 1.2);
  a.translate(0, 0.55, 0);
  return a;
}

function buildRock(): THREE.BufferGeometry {
  const geo = paint(new THREE.DodecahedronGeometry(0.9, 0), '#6d6a63', 0.09);
  geo.scale(1.2, 0.75, 1.0);
  geo.translate(0, 0.35, 0);
  return geo;
}



