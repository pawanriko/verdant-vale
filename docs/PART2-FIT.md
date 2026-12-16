# PART 2 — 10-repo fit check

**Historical notes.** See [Thread of Winds](THREAD-REPORT.md) for the current
repository decisions, FastNoise Lite, actual compressed assets and size checks.

Verdict key: **direct** = used at runtime · **tool** = build/authoring-time ·
**reference** = technique only, cannot drop into Three.js/TS · **skip** = evaluated, not used (reason given).

| Repo | Verdict | How / why |
|---|---|---|
| Material Maker | tool (reference) | Offline PBR texture authoring reference for ground/rock/sand detail maps. Runtime ships generated PNGs (`public/assets/textures/*`) through the manifest loader with procedural canvas fallbacks; a Material Maker export drops in as a new manifest entry with no code change. |
| fastnoise-lite | direct (substitute) | The npm package was unpublished in 2021 (404). We use **`simplex-noise`@4** behind the existing `Noise2D` interface (`src/core/noise.ts`) — same seeded fbm/ridged API for terrain, vegetation groves and colour jitter, so no caller changed. |
| recast-navigation-js | skip (evaluated) | Grazers are 6 animals on a 16 m home leash using heightfield probes (`life.ts`). A wasm Detour navmesh is disproportionate and risky on low-end Android; the heightfield grid (`Terrain.heightAt` + slope/river masks) is the cheaper equivalent. Revisit only if NPCs need long-range pathing. |
| Effekseer (WebGL) | skip (evaluated) | No drop-in MIT WebGL runtime without building its C++ core. Existing pooled GPU particles already cover the needs: collect bursts (`src/vfx/collect-burst.ts`), splash/ripples (`src/vfx/splash.ts`), pollen and weather precipitation — all real, pooled, zero per-frame allocation. |
| meshoptimizer / gltfpack | direct + tool | Runtime: `MeshoptDecoder` wired into `GLTFLoader` (`src/world/asset-loader.ts`) so `EXT_meshopt_compression` GLBs decode. Build-time: gltfpack compresses/LODs models before they enter `public/assets/models/`. |
| JoltPhysics.js | skip (keep Rapier) | Evaluated against the current Rapier heightfield + character-controller stack. Rapier is proven here (tests, collider alignment checks, save/realm flows); a physics-engine migration is not clearly better and is not safe to bundle with other work. |
| ozz-animation | skip (evaluated) | No ready web runtime without a large rewrite; current fully-procedural articulated animation (traveller, grazers, cape deformation) is integrated and tested. Not genuinely better here. |
| Terrain3D | reference | Godot-only plugin; cannot run in Three.js/TS. Its chunked-LOD + skirt lessons are already applied in `src/world/terrain.ts`. |
| Voxel Tools (Godot) | reference | Godot-only voxel terrain; no web path into this codebase. No engine switch. |
| Wicked Engine | reference | Separate C++ engine; cannot embed in a Vite/Three.js app. Rendering/post ideas only. |

## Real asset pipeline (finished for real)

- **HDR env actually used:** `public/assets/env/sky.hdr` (original Radiance HDR, 7,052 B) loads via `RGBELoader`, PMREM-converted to `scene.environment`; PNG equirect is the fallback.
- **glTF/GLB actually used:** `public/assets/models/stone-lantern.glb` (original, 3,776 B) loads via `GLTFLoader`; 4 clones ring the valley portal spawn (`src/main.ts`).
- **KTX2:** loader + local Basis transcoder (`public/assets/basis/`) wired and path-verified (200 from dist), but **no `.ktx2` asset is packaged yet**: creating one needs a Basis encoder (`basisu`/`toktx`), neither of which exists in this environment (checked `node_modules/.bin` and PATH — absent), and the transcoder in three is decode-only. Honest status: drop-in ready, unexercised until an encoder is available.
- **Meshopt (exercised):** `scripts/make-meshopt-glb.mjs` encodes the stone lantern with the meshoptimizer JS encoder (`EXT_meshopt_compression`, v0 streams, decode round-trip verified in-script: 3,776 B → 2,381 B). The compressed `.glb` is manifest-listed and is the copy actually placed in-game (plain GLB kept as fallback).
- **Draco offline:** decoder hosted locally at `public/draco/` (copied from three's gltf variant) — no Google CDN, works in the Android WebView offline. Meshopt decoder likewise bundled.
- **Ambient audio actually playing:** streamed WAV loops are attached via `Soundscape.setAmbientLoop` after decode and blended per-frame by `updateAmbience` (water swells near the river; wind by realm/rain). Verified live in browser QA (both loops present, context running).
- **Budget enforced in build:** `node scripts/check-asset-budget.mjs` runs before every `npm run build` — fails on missing manifest files, declared-vs-actual byte drift, or packaged assets over the 1 GiB budget. Current packaged payload ≈2.2 MB.
