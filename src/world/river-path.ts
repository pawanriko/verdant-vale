/**
 * Shared river layout. Terrain carving and the water surface both read from
 * here so they can never drift apart (the classic "water floating above the
 * bank" bug comes from two copies of the same curve).
 */

/** Meander of the river centreline in world X for a given Z. */
export function riverCenterX(z: number): number {
  return Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
}

/**
 * Water surface height. The river falls about 10 m over the 1 km map, from a
 * spring in the northern hills (z = -500) to the mouth at the southern edge.
 * A flat water plane was the first version; it cut through every hill.
 */
export function riverSurfaceY(z: number): number {
  return 1.0 - (z / 500) * 5.0;
}

/** Half-width of the open water at a given Z (metres). */
export const RIVER_HALF_WIDTH = 26;
