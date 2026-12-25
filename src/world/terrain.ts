import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Noise2D, clamp, lerp, smoothstep } from '../core/noise.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';
import { makeGroundDetailTexture } from './textures.ts';
import type { Sites } from './sites.ts';

export interface TerrainOptions {
  sites?: Sites;
  /** World extent in metres (square). */
  size?: number;
  /** Number of grid cells per axis. Vertex grid is resolution + 1. */
  resolution?: number;
  seed?: number;
  /** Additional elevation in metres before floodplain and channel carving. */
  relief?: (x: number, z: number) => number;
  normalTexture?: THREE.Texture | null;
  /** Optional streamed ground detail texture (falls back to procedural). */
  detailTexture?: THREE.Texture | null;
  /** Optional streamed rock/roughness detail texture (falls back to procedural). */
  rockTexture?: THREE.Texture | null;
}

/**
 * Heightfield terrain.
 *
 * One sampling grid drives near visuals and the full-detail Rapier collider.
 * Distant render chunks subsample that grid; collision is never simplified.
 */
export class Terrain {
  readonly sites?: Sites;
  readonly size: number;
  readonly resolution: number;
  readonly cellSize: number;
  readonly heights: Float32Array;
  readonly mesh: THREE.Group;
  private chunks: Array<{ mesh: THREE.Mesh; levels: THREE.BufferGeometry[]; minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  private quality: 'low' | 'high' | 'ultra' = 'high';
  private focus = new THREE.Vector3();

  private readonly noise: Noise2D;
  private readonly relief: TerrainOptions['relief'];
  private readonly normalTexture: THREE.Texture | null;

  private readonly detailTexture: THREE.Texture;
  private readonly rockTexture: THREE.Texture;

  constructor(options: TerrainOptions = {}) {
    this.sites = options.sites;
    this.size = options.size ?? 1000;
    this.resolution = options.resolution ?? 256;
    this.cellSize = this.size / this.resolution;
    this.noise = new Noise2D(options.seed ?? 20261313);
    this.relief = options.relief;
    this.normalTexture = options.normalTexture ?? null;
    if (this.normalTexture) {
      this.normalTexture.colorSpace = THREE.NoColorSpace;
      this.normalTexture.wrapS = this.normalTexture.wrapT = THREE.RepeatWrapping;
      this.normalTexture.needsUpdate = true;
    }
    this.detailTexture = options.detailTexture ?? makeGroundDetailTexture();
    this.rockTexture = options.rockTexture ?? options.detailTexture ?? makeGroundDetailTexture(512, 7331);
    this.detailTexture.wrapS = this.detailTexture.wrapT = THREE.RepeatWrapping;
    this.rockTexture.wrapS = this.rockTexture.wrapT = THREE.RepeatWrapping;
    this.heights = this.sampleGrid();
    const source = this.buildMesh();
    this.mesh = this.buildChunks(source);
    source.geometry.dispose();
    this.update(this.findSpawn());
  }

  setQuality(quality: 'low' | 'high' | 'ultra'): void {
    this.quality = quality;
    this.update(this.focus);
  }

  /** Phase 2: visual LOD only; the full-resolution collider never changes. */
  update(playerPosition: THREE.Vector3): void {
    this.focus.copy(playerPosition);
    for (const chunk of this.chunks) {
      const dx = Math.max(chunk.minX - playerPosition.x, 0, playerPosition.x - chunk.maxX);
      const dz = Math.max(chunk.minZ - playerPosition.z, 0, playerPosition.z - chunk.maxZ);
      const distance = Math.hypot(dx, dz);
      const near = this.quality === 'low' ? 65 : this.quality === 'ultra' ? 150 : 95;
      const mid = this.quality === 'low' ? 180 : this.quality === 'ultra' ? 360 : 260;
      const level = distance < near ? 0 : distance < mid ? 1 : this.quality === 'low' ? 3 : 2;
      chunk.mesh.geometry = chunk.levels[level];
    }
  }

  private buildChunks(source: THREE.Mesh): THREE.Group {
    const group = new THREE.Group();
    group.name = 'terrain';
    // Chunk size is fixed in metres (~250 m) so LOD granularity stays constant
    // as the world grows (8x8 chunks on the 2 km map, 4x4 on a 1 km map).
    const cells = Math.ceil(250 / this.cellSize);
    const n = this.resolution + 1;
    const sourcePosition = source.geometry.getAttribute('position');
    const sourceNormal = source.geometry.getAttribute('normal');
    const sourceColor = source.geometry.getAttribute('color');
    const sourceUv = source.geometry.getAttribute('uv');
    for (let z0 = 0; z0 < this.resolution; z0 += cells) {
      for (let x0 = 0; x0 < this.resolution; x0 += cells) {
        const x1 = Math.min(x0 + cells, this.resolution);
        const z1 = Math.min(z0 + cells, this.resolution);
        const levels = [1, 4, 8, 16].map((stride) => {
          const xs: number[] = [], zs: number[] = [];
          for (let x = x0; x < x1; x += stride) xs.push(x);
          for (let z = z0; z < z1; z += stride) zs.push(z);
          xs.push(x1); zs.push(z1);
          const positions: number[] = [], normals: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
          for (const z of zs) for (const x of xs) {
            const v = z * n + x;
            positions.push(sourcePosition.getX(v), sourcePosition.getY(v), sourcePosition.getZ(v));
            normals.push(sourceNormal.getX(v), sourceNormal.getY(v), sourceNormal.getZ(v));
            colors.push(sourceColor.getX(v), sourceColor.getY(v), sourceColor.getZ(v));
            uvs.push(sourceUv.getX(v), sourceUv.getY(v));
          }
          const width = xs.length;
          for (let z = 0; z < zs.length - 1; z++) for (let x = 0; x < width - 1; x++) {
            const a = z * width + x, b = a + 1, c = a + width, d = c + 1;
            indices.push(a, c, b, b, c, d);
          }
          // A continuous perimeter skirt hides mismatched neighbor subdivisions.
          // Depth covers the entire chunk height range, including steep ridges.
          let min = Infinity, max = -Infinity;
          for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
            const h = this.heights[z * n + x];
            min = Math.min(min, h); max = Math.max(max, h);
          }
          const depth = max - min + this.cellSize;
          const perimeter: number[] = [];
          for (let x = 0; x < width; x++) perimeter.push(x);
          for (let z = 1; z < zs.length; z++) perimeter.push(z * width + width - 1);
          for (let x = width - 2; x >= 0; x--) perimeter.push((zs.length - 1) * width + x);
          for (let z = zs.length - 2; z > 0; z--) perimeter.push(z * width);
          const base = positions.length / 3;
          perimeter.forEach((v) => {
            positions.push(positions[v * 3], positions[v * 3 + 1] - depth, positions[v * 3 + 2]);
            normals.push(...normals.slice(v * 3, v * 3 + 3));
            colors.push(...colors.slice(v * 3, v * 3 + 3));
            uvs.push(uvs[v * 2], uvs[v * 2 + 1]);
          });
          perimeter.forEach((v, i) => {
            const j = (i + 1) % perimeter.length;
            indices.push(v, perimeter[j], base + i, perimeter[j], base + j, base + i);
          });
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
          geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
          geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
          geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
          geometry.setIndex(indices);
          geometry.computeBoundingSphere();
          return geometry;
        });
        const mesh = new THREE.Mesh(levels[0], source.material);
        mesh.name = `terrain-${x0}-${z0}`;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        group.add(mesh);
        this.chunks.push({ mesh, levels,
          minX: x0 * this.cellSize - this.size / 2, maxX: x1 * this.cellSize - this.size / 2,
          minZ: z0 * this.cellSize - this.size / 2, maxZ: z1 * this.cellSize - this.size / 2 });
      }
    }
    return group;
  }

  /** Analytic height used to fill the grid (and for spawn search). */
  private heightAtRaw(x: number, z: number): number {
    const n = this.noise;

    // Broad rolling landform.
    let h = n.fbm(x * 0.0012, z * 0.0012, 5) * 52;
    h += n.fbm(x * 0.0058, z * 0.0058, 4) * 11;

    // Mountain ring around the valley edge. Onset retuned for the 2 km map so
    // quadrant realm anchors (~707 m out) stay below the high ridge line.
    const d = Math.hypot(x, z) / (this.size * 0.5);
    const mountainMask = smoothstep(0.58, 1.02, d);
    const ridges = n.ridged(x * 0.0021 + 11.3, z * 0.0021 - 4.7, 4);
    h += mountainMask * ridges * 138;
    h += this.relief?.(x, z) ?? 0;

    // River valley. Two stages so the water surface always has somewhere to
    // sit: first flatten a broad floodplain around the meander, then carve the
    // actual channel below the water line. The previous version only blended
    // 90% toward a fixed bed, which on a 50 m hillside left the "riverbed"
    // above the water plane - the river simply did not exist visually.
    const riverX = riverCenterX(z);
    const dist = Math.abs(x - riverX);
    const waterY = riverSurfaceY(z);

    const plain = 1 - smoothstep(55, 175, dist);
    h = lerp(h, waterY + 6.5, plain * 0.92);

    const channel = 1 - smoothstep(11, 44, dist);
    const bed = waterY - 3.2 + n.fbm(x * 0.011, z * 0.011, 3) * 1.1;

    h=lerp(h, bed, channel);
    if (this.sites) for (const {p,radius,floating} of this.sites.pads) {
      if (floating || Math.abs(x-p.x)>radius+95) continue;
      const d=Math.hypot(x-p.x,z-p.z);
      h=lerp(p.y,h,smoothstep(radius,radius+95,d));
    }
    return h;
  }

  builtUp(x:number,z:number) {
    if (this.sites) for (const {p,radius,floating} of this.sites.pads) {
      if (!floating && (x-p.x)**2+(z-p.z)**2<radius*radius) return true;
    }
    return false;
  }

  private sampleGrid(): Float32Array {
    const n = this.resolution + 1;
    const heights = new Float32Array(n * n);
    const half = this.size * 0.5;

    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const x = ix * this.cellSize - half;
        const z = iz * this.cellSize - half;
        heights[iz * n + ix] = this.heightAtRaw(x, z);
      }
    }

    return heights;
  }

  /** Bilinear height lookup from the baked grid. */
  heightAt(x: number, z: number): number {
    const n = this.resolution + 1;
    const half = this.size * 0.5;

    const fx = clamp((x + half) / this.cellSize, 0, this.resolution - 0.0001);
    const fz = clamp((z + half) / this.cellSize, 0, this.resolution - 0.0001);

    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;

    const h00 = this.heights[iz * n + ix];
    const h10 = this.heights[iz * n + ix + 1];
    const h01 = this.heights[(iz + 1) * n + ix];
    const h11 = this.heights[(iz + 1) * n + ix + 1];

    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  /** Finds a reasonably flat, dry spot - used for the player spawn. */
  findSpawn(radius = 120): THREE.Vector3 {
    let best = new THREE.Vector3(0, 0, 0);
    let bestScore = -Infinity;

    for (let i = 0; i < 400; i++) {
      const angle = (i * 2.399963) % (Math.PI * 2);
      const r = radius * Math.sqrt((i + 1) / 400);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      const h = this.heightAt(x, z);
      if (h < riverSurfaceY(z) + 2) continue; // stay out of the river bed

      // Sample local slope in 8 directions so the first steps feel stable.
      let slope = 0;
      let maxStep = 0;
      for (let d = 0; d < 8; d++) {
        const a = (d / 8) * Math.PI * 2;
        const nx = x + Math.cos(a) * 3;
        const nz = z + Math.sin(a) * 3;
        const dh = Math.abs(this.heightAt(nx, nz) - h);
        slope += dh;
        if (dh > maxStep) maxStep = dh;
      }
      const score = -slope * 0.8 - maxStep * 2.2 - Math.abs(h - 14) * 0.015;
      if (score > bestScore) {
        bestScore = score;
        best.set(x, h, z);
      }
    }

    return best;
  }

  private buildMesh(): THREE.Mesh {
    const n = this.resolution + 1;
    const half = this.size * 0.5;
    const positions = new Float32Array(n * n * 3);
    const indices = new Uint32Array(this.resolution * this.resolution * 6);

    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const i = (iz * n + ix) * 3;
        positions[i] = ix * this.cellSize - half;
        positions[i + 1] = this.heights[iz * n + ix];
        positions[i + 2] = iz * this.cellSize - half;
      }
    }

    let ptr = 0;
    for (let iz = 0; iz < this.resolution; iz++) {
      for (let ix = 0; ix < this.resolution; ix++) {
        const a = iz * n + ix;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    // Planar world UVs: one detail tile every 12 m, independent of the grid.
    const uvs = new Float32Array(n * n * 2);
    for (let i = 0; i < n * n; i++) {
      uvs[i * 2] = (positions[i * 3] + half) / 12;
      uvs[i * 2 + 1] = (positions[i * 3 + 2] + half) / 12;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();

    const colors = this.buildVertexColors(geometry, n);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();

    const detail = this.detailTexture;
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detail,
      normalMap: this.normalTexture,
      bumpMap: this.normalTexture ? null : detail,
      bumpScale: 0.55,
      roughnessMap: this.rockTexture,
      roughness: 0.98,
      metalness: 0.02,
    });

    // Use the same slope thresholds as the vertex palette. One rock sample
    // supplies both albedo and roughness across all chunks and LODs.
    material.onBeforeCompile = (shader) => {
      const varying = 'varying float vTerrainRock;\n';
      shader.vertexShader = varying + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vTerrainRock = smoothstep(0.45, 0.75, 1.0 - clamp(normal.y, 0.0, 1.0));`,
      );
      shader.fragmentShader = varying + shader.fragmentShader
        .replace('#include <map_fragment>', `
          vec4 terrainRock = texture2D(roughnessMap, vRoughnessMapUv);
          diffuseColor *= mix(texture2D(map, vMapUv), terrainRock, vTerrainRock);
        `)
        .replace('#include <roughnessmap_fragment>', `
          float roughnessFactor = roughness * terrainRock.g;
        `);
    };

    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.name = 'terrain';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  /** Height + slope driven palette: sand, grass, forest, rock, snow. */
  private buildVertexColors(geometry: THREE.BufferGeometry, n: number): Float32Array {
    const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
    const colors = new Float32Array(n * n * 3);

    const sand = new THREE.Color('#c8b285');
    const silt = new THREE.Color('#5a5a42');
    const grass = new THREE.Color('#8aa574');
    const forest = new THREE.Color('#668569');
    const rock = new THREE.Color('#92918b');
    const snow = new THREE.Color('#eef2f5');
    // Desert biome palette (warm, no green hills beyond dunes).
    const duneSand = new THREE.Color('#e2c38a');
    const duneRock = new THREE.Color('#c89a62');
    const duneShadow = new THREE.Color('#b8895a');
    // Snow realm palette (cool, readable, not washed out).
    const frostGrass = new THREE.Color('#9fb7b4');
    const frostRock = new THREE.Color('#9aa3ad');

    const out = new THREE.Color();
    const tmp = new THREE.Color();

    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const v = iz * n + ix;
        const h = this.heights[v];
        const steep = 1 - clamp(normals.getY(v), 0, 1);

        const x = ix * this.cellSize - this.size * 0.5;
        const z = iz * this.cellSize - this.size * 0.5;
        const waterY = riverSurfaceY(z);
        const toRiver = Math.abs(x - riverCenterX(z));
        // Realm influence fields (visual only; physics heightfield unchanged).
        // Centres match realms.ts portal anchors on the 2 km map (±500).
        const desert = smoothstep(210, 95, Math.hypot(x - 500, z - 500));
        const snowRealm = smoothstep(210, 95, Math.hypot(x + 500, z + 500));
        const floatingRealm = smoothstep(170, 70, Math.hypot(x + 500, z - 500));
        const forestRealm = smoothstep(260, 110, Math.hypot(x - 500, z + 500));

        if (h < waterY - 0.35 && toRiver < 46) out.copy(silt);
        else if (h < waterY + 1.2 && toRiver < 52) out.copy(sand);
        else if (h < 30) out.copy(grass).lerp(forest, smoothstep(6, 30, h));
        else if (h < 78) out.copy(forest);
        else if (h < 118) out.copy(forest).lerp(rock, smoothstep(78, 118, h));
        else out.copy(rock).lerp(snow, smoothstep(118, 142, h));

        // The floodplain stays lush even where the altitude band would say
        // otherwise, which is what makes the river read as a river.
        if (h > waterY + 1.2 && toRiver < 70) {
          tmp.copy(grass).lerp(forest, 0.25);
          out.lerp(tmp, 1 - smoothstep(30, 70, toRiver));
        }

        // Desert: replace green with sun-baked sand/rock (keep riverbank only).
        if (desert > 0) {
          const arid = tmp.copy(duneSand).lerp(duneRock, smoothstep(35, 120, h));
          arid.lerp(duneShadow, smoothstep(0.35, 0.75, steep) * 0.45);
          // Keep a narrow fertile strip by the actual water; everything else dries out.
          const riverKeep = (1 - smoothstep(18, 48, toRiver)) * (1 - smoothstep(waterY + 0.5, waterY + 4, h));
          out.lerp(arid, desert * (1 - riverKeep));
        }

        // Snow realm: cool the ground so it belongs to Frostmere.
        if (snowRealm > 0) {
          const frosty = tmp.copy(frostGrass).lerp(frostRock, smoothstep(40, 90, h));
          frosty.lerp(snow, smoothstep(70, 125, h));
          const riverKeep = (1 - smoothstep(14, 40, toRiver)) * (1 - smoothstep(waterY + 0.5, waterY + 4, h));
          out.lerp(frosty, snowRealm * (1 - riverKeep * 0.6));
        }

        // Floating realm foothills: muted teal stone/grass, distinct on map.
        if (floatingRealm > 0) {
          const isle = tmp.set('#8fae95').lerp(rock, smoothstep(60, 120, h));
          out.lerp(isle, floatingRealm * 0.55);
        }

        // NE forest district (valley ambience, denser/deeper green ground).
        if (forestRealm > 0) {
          const deep = tmp.set('#4a6b45').lerp(forest, smoothstep(20, 70, h));
          const riverKeep = (1 - smoothstep(18, 48, toRiver)) * (1 - smoothstep(waterY + 0.5, waterY + 4, h));
          out.lerp(deep, forestRealm * (1 - riverKeep) * 0.7);
        }

        // Steep faces turn to bare rock regardless of altitude.
        tmp.copy(rock);
        out.lerp(tmp, smoothstep(0.45, 0.75, steep));

        // Subtle per-vertex variation so vertex colours do not look flat.
        const jitter = 1 + (this.noise.noise(ix * 0.35, iz * 0.35) * 0.055);
        // Baked ambient occlusion from heightfield concavity: hollows,
        // channel banks and the feet of slopes darken; convex ridges lift
        // slightly. Zero runtime cost (vertex colours), and it grounds the
        // terrain in a way the single directional shadow map cannot.
        const hL = this.heights[iz * n + Math.max(ix - 1, 0)];
        const hR = this.heights[iz * n + Math.min(ix + 1, n - 1)];
        const hU = this.heights[Math.max(iz - 1, 0) * n + ix];
        const hD = this.heights[Math.min(iz + 1, n - 1) * n + ix];
        const concavity = (hL + hR + hU + hD) * 0.25 - h;
        const ao = 1 - clamp(concavity * 0.055, -0.07, 0.30);
        const shade = jitter * ao;
        colors[v * 3] = out.r * shade;
        colors[v * 3 + 1] = out.g * shade;
        colors[v * 3 + 2] = out.b * shade;
      }
    }

    return colors;
  }

  /**
   * Rapier heightfield collider.
   *
   * Rapier reads the buffer as a column-major matrix where the ROW index maps to
   * Z and the COLUMN index maps to X, so the natural row-major (iz * N + ix)
   * grid has to be transposed before handing it over. Getting this wrong still
   * "works" - you just walk on a mirrored terrain - so `verifyColliderAlignment`
   * in main.ts probes it at startup.
   */
  colliderDesc(): RAPIER.ColliderDesc {
    const n = this.resolution + 1;
    const transposed = new Float32Array(n * n);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        transposed[iz + ix * n] = this.heights[iz * n + ix];
      }
    }

    return RAPIER.ColliderDesc.heightfield(
      this.resolution,
      this.resolution,
      transposed,
      { x: this.size, y: 1, z: this.size },
    ).setFriction(1.0);
  }
}

