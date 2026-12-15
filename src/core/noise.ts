/**
 * Deterministic simplex noise + fBm (via `simplex-noise`, the maintained
 * successor to the unpublished fast-noise-lite npm package).
 *
 * The public `Noise2D` interface (noise/fbm/ridged + clamp/lerp/smoothstep)
 * is unchanged, so terrain/vegetation recolibrate nothing. Simplex gives
 * smoother, isotropic features than the previous value-noise hash.
 */
import { createNoise2D } from 'simplex-noise';

/** Small deterministic PRNG (mulberry32) used to seed the simplex table. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Noise2D {
  private readonly noise2d: (x: number, y: number) => number;

  constructor(seed = 1337) {
    this.noise2d = createNoise2D(mulberry32(seed));
  }

  /** Simplex noise in the range [-1, 1]. */
  noise(x: number, y: number): number {
    return this.noise2d(x, y);
  }

  /** Fractal brownian motion. Returns roughly [-1, 1]. */
  fbm(x: number, y: number, octaves = 5, lacunarity = 2.0, gain = 0.5): number {
    let amplitude = 1;
    let frequency = 1;
    let sum = 0;
    let norm = 0;

    for (let i = 0; i < octaves; i++) {
      sum += this.noise(x * frequency, y * frequency) * amplitude;
      norm += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }

    return sum / norm;
  }

  /** Ridged noise: sharp mountain crests instead of rolling hills. */
  ridged(x: number, y: number, octaves = 4): number {
    let amplitude = 1;
    let frequency = 1;
    let sum = 0;
    let norm = 0;

    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise(x * frequency, y * frequency));
      sum += n * n * amplitude;
      norm += amplitude;
      amplitude *= 0.5;
      frequency *= 2;
    }

    return sum / norm;
  }
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
