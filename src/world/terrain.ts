import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Noise2D, clamp, lerp, smoothstep } from '../core/noise.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';

export interface TerrainOptions {
  /** World extent in metres (square). */
  size?: number;
  /** Number of grid cells per axis. Vertex grid is resolution + 1. */
  resolution?: number;
  seed?: number;
}

/**
 * Heightfield terrain.
 *
 * One sampling grid drives BOTH the visual mesh and the Rapier collider, so the
 * player never floats above or sinks into the ground. The collision heightfield
 * can be coarser than the mesh later (Phase 1) if profiling needs it.
 */
export class Terrain {
  readonly size: number;
  readonly resolution: number;
  readonly cellSize: number;
  readonly heights: Float32Array;
  readonly mesh: THREE.Mesh;

  private readonly noise: Noise2D;

  constructor(options: TerrainOptions = {}) {
    this.size = options.size ?? 1000;
    this.resolution = options.resolution ?? 256;
    this.cellSize = this.size / this.resolution;
    this.noise = new Noise2D(options.seed ?? 20261313);
    this.heights = this.sampleGrid();
    this.mesh = this.buildMesh();
  }

  /** Analytic height used to fill the grid (and for spawn search). */
  private heightAtRaw(x: number, z: number): number {
    const n = this.noise;

    // Broad rolling landform.
    let h = n.fbm(x * 0.0012, z * 0.0012, 5) * 52;
    h += n.fbm(x * 0.0058, z * 0.0058, 4) * 11;

    // Mountain ring around the valley edge.
    const d = Math.hypot(x, z) / (this.size * 0.5);
    const mountainMask = smoothstep(0.42, 1.02, d);
    const ridges = n.ridged(x * 0.0021 + 11.3, z * 0.0021 - 4.7, 4);
    h += mountainMask * ridges * 138;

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

    return lerp(h, bed, channel);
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

      const slope =
        Math.abs(this.heightAt(x + 4, z) - h) + Math.abs(this.heightAt(x, z + 4) - h);
      const score = -slope * 3 - Math.abs(h - 22) * 0.02;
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

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();

    const colors = this.buildVertexColors(geometry, n);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
    });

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
    const grass = new THREE.Color('#5b8a3d');
    const forest = new THREE.Color('#37612f');
    const rock = new THREE.Color('#6b6660');
    const snow = new THREE.Color('#eef2f5');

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

        // Steep faces turn to bare rock regardless of altitude.
        tmp.copy(rock);
        out.lerp(tmp, smoothstep(0.45, 0.75, steep));

        // Subtle per-vertex variation so vertex colours do not look flat.
        const jitter = 1 + (this.noise.noise(ix * 0.35, iz * 0.35) * 0.055);
        colors[v * 3] = out.r * jitter;
        colors[v * 3 + 1] = out.g * jitter;
        colors[v * 3 + 2] = out.b * jitter;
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

