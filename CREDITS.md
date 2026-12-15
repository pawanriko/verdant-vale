# CREDITS

Verdant Vale uses original procedural content and free/CC0-compatible assets only.
No Sky: Children of the Light assets, names, music, or story are used.

## Original (created for this project)
- Gameplay code, shaders, UI, and world systems — original, MIT (see `LICENSE`).
- Procedural terrain/grass/cloud/water shaders and vertex-colour palettes — original.
- Procedural character/creature/prop meshes (merged primitives) — original.
- Procedural soundscape tones/noise (Web Audio, no samples) — original.
- Logo/icon artwork supplied for this project (`assets/logo-original-1254.png` and generated `public/icons/*`, `public/logo-512.png`) — project artwork.

## Generated runtime assets (original, procedural)
- `public/assets/textures/ground-detail.png` — procedurally generated ground detail texture (original).
- `public/assets/textures/rock-detail.png` — procedurally generated rock detail texture (original).
- `public/assets/env/sky-env.png` — procedurally generated sky environment map source (original).
- `public/assets/env/sky.hdr` — original Radiance HDR sky gradient, loaded and used as the PMREM environment (original).
- `public/assets/models/stone-lantern.glb` — original stone-lantern prop mesh (glTF binary, generated for this project).
- `public/assets/audio/wind-loop.wav` — procedurally generated wind loop (original).
- `public/assets/audio/water-loop.wav` — procedurally generated water ambience loop (original).
- Texture-authoring reference: Material Maker (MIT) workflow for future PBR detail-map exports (see `docs/PART2-FIT.md`).

## Runtime libraries / loaders (not bundled as game art assets)
- Three.js (MIT) — rendering, GLTFLoader/RGBELoader/KTX2Loader infrastructure.
- simplex-noise (MIT) — seeded simplex noise behind `Noise2D` (fast-noise-lite substitute; see `docs/PART2-FIT.md`).
- meshoptimizer (MIT) — `MeshoptDecoder` for gltfpack-compressed glTF (`EXT_meshopt_compression`).
- Draco (Apache-2.0, Google) — `public/draco/` decoder, hosted locally for offline use.
- Basis transcoder (Apache-2.0, Binomial LLC) — `public/assets/basis/` for KTX2.
- Rapier (Apache-2.0) — physics.
- Capacitor (MIT) — Android shell.

## Evaluated, not used (see docs/PART2-FIT.md)
- recast-navigation-js, Effekseer WebGL, JoltPhysics.js (Rapier kept), ozz-animation — skipped with reasons.
- Terrain3D / Voxel Tools (Godot) and Wicked Engine (separate C++ engine) — reference techniques only; no engine switch.

## Asset budget
- Target realism foundation budget: 1024 MB (1 GB) max for streamed/game assets.
- Current packaged asset payload: see `docs/ASSET-BUDGET.md` (generated/maintained).
- Policy: stream large assets by chunk, keep LOD/instancing, prefer KTX2 textures and glTF/GLB models, never block first playable frame on non-critical assets.
