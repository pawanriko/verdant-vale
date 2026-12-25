import type { QualityPreset } from './preferences.ts';

/**
 * Single source of truth for how each quality preset spends GPU budget.
 *
 * Design rules (Capacitor/Android is the floor, desktop Ultra is opt-in):
 * - Economy/Balanced never pay for soft shadows, bloom or anisotropy > 4;
 *   their wins come from pixel-ratio and fog caps, not from removing detail
 *   the player is standing next to.
 * - High is the visual target: soft (PCFSoft) shadows over a slightly wider
 *   extent than the old fixed 48 m, anisotropy 8 so ground detail stays
 *   readable at grazing angles.
 * - Ultra widens the shadow extent and raises map size / anisotropy /
 *   pixel-ratio, but every value is still clamped by the device's real
 *   capabilities (max texture size, max anisotropy) so a weak GPU that
 *   somehow selects Ultra degrades instead of allocating impossible targets.
 */
export interface GraphicsTier {
  /** Directional shadow map edge length before device clamping. */
  shadowMapSize: number;
  /** Half-extent (metres) of the shadow camera box around the player. */
  shadowExtent: number;
  /** PCFSoft shadows (true) vs plain PCF (false, cheaper on tile GPUs). */
  softShadows: boolean;
  /** Hard cap on devicePixelRatio before renderScale/adaptive scaling. */
  pixelRatioCap: number;
  /** Fog far-distance scale: <1 pulls fog in (perf), >1 reveals landmarks. */
  fogScale: number;
  /** Requested texture anisotropy before device clamping. */
  anisotropy: number;
  /** Bloom strength multiplier (0 = post chain stays unallocated). */
  bloomScale: number;
}

export const GRAPHICS_TIERS: Record<QualityPreset, GraphicsTier> = {
  economy: {
    shadowMapSize: 1024, shadowExtent: 40, softShadows: false,
    pixelRatioCap: 0.75, fogScale: 0.55, anisotropy: 2, bloomScale: 0,
  },
  balanced: {
    shadowMapSize: 1024, shadowExtent: 48, softShadows: false,
    pixelRatioCap: 1, fogScale: 0.78, anisotropy: 4, bloomScale: 0,
  },
  high: {
    shadowMapSize: 2048, shadowExtent: 56, softShadows: true,
    pixelRatioCap: 1.5, fogScale: 1, anisotropy: 8, bloomScale: 1,
  },
  ultra: {
    shadowMapSize: 4096, shadowExtent: 72, softShadows: true,
    pixelRatioCap: 2, fogScale: 1.35, anisotropy: 16, bloomScale: 1.3,
  },
};

export function graphicsTier(quality: QualityPreset): GraphicsTier {
  return GRAPHICS_TIERS[quality] ?? GRAPHICS_TIERS.high;
}

/** Shadow map size clamped to what the GPU can actually allocate. */
export function shadowMapSizeFor(quality: QualityPreset, maxTextureSize: number): number {
  const wanted = graphicsTier(quality).shadowMapSize;
  if (!Number.isFinite(maxTextureSize) || maxTextureSize <= 0) return Math.min(wanted, 2048);
  // Keep a power-of-two size at or below both the tier request and the cap.
  let size = 512;
  while (size * 2 <= Math.min(wanted, maxTextureSize)) size *= 2;
  return size;
}

/** Anisotropy clamped to the device maximum (1 when unknown/unsupported). */
export function anisotropyFor(quality: QualityPreset, maxAnisotropy: number): number {
  const wanted = graphicsTier(quality).anisotropy;
  if (!Number.isFinite(maxAnisotropy) || maxAnisotropy < 1) return 1;
  return Math.max(1, Math.min(wanted, Math.floor(maxAnisotropy)));
}

/**
 * Effective pixel ratio: tier cap first, then the player's render scale and
 * the adaptive-resolution factor, floored so the image never collapses.
 */
export function pixelRatioFor(
  quality: QualityPreset,
  devicePixelRatio: number,
  renderScale: number,
  adaptiveScale: number,
): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const scale = Number.isFinite(renderScale) && renderScale > 0 ? renderScale : 1;
  const adaptive = Number.isFinite(adaptiveScale) && adaptiveScale > 0 ? adaptiveScale : 1;
  const ratio = Math.min(2.25, Math.min(dpr, graphicsTier(quality).pixelRatioCap) * scale * adaptive);
  return Math.max(0.5, ratio);
}
