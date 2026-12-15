import type { AssetManifest } from './asset-loader.ts';

/**
 * Realism-foundation asset manifest.
 *
 * Budget is 1 GB (1024 MB) for streamed/game assets. This manifest lists the
 * currently packaged assets (small, original/procedural) and reserves loader
 * support for larger glTF/KTX2/HDR drops without code changes.
 */
export const ASSET_MANIFEST: AssetManifest = {
  budgetBytes: 1024 * 1024 * 1024,
  assets: [
    { id: 'ground-detail', kind: 'texture', url: '/assets/textures/ground-detail.png', bytes: 149098, critical: true, label: 'ground detail texture' },
    { id: 'rock-detail', kind: 'texture', url: '/assets/textures/rock-detail.png', bytes: 158964, critical: true, label: 'rock detail texture' },
    { id: 'sky-env', kind: 'texture', url: '/assets/env/sky-env.png', bytes: 62912, critical: true, label: 'sky environment' },
    { id: 'sky-hdr', kind: 'hdr', url: '/assets/env/sky.hdr', bytes: 7052, critical: true, label: 'HDR sky environment' },
    { id: 'terrain-normal', kind: 'ktx2', url: '/assets/textures/terrain-normal.ktx2', bytes: 84373, critical: true, label: 'terrain normal map' },
    { id: 'stone-lantern-meshopt', kind: 'gltf', url: '/assets/models/stone-lantern-meshopt.glb', bytes: 2456, critical: true, label: 'stone lantern prop (meshopt)' },
    { id: 'wind-loop', kind: 'audio', url: '/assets/audio/wind-loop.wav', bytes: 264644, critical: false, optional: true, label: 'wind ambience' },
    { id: 'water-loop', kind: 'audio', url: '/assets/audio/water-loop.wav', bytes: 264644, critical: false, optional: true, label: 'water ambience' },
  ],
};

export const CRITICAL_ASSET_IDS = ASSET_MANIFEST.assets.filter((a) => a.critical).map((a) => a.id);
export const AMBIENT_ASSET_IDS = ASSET_MANIFEST.assets.filter((a) => !a.critical).map((a) => a.id);
