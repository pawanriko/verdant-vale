# Asset budget (Fix 11 realism foundation)

## Budget policy
- **Installed-on-phone cap:** 1024 MB (1 GB) — APK payload + streamed downloads + cache on the player's Android device. This is NOT the PC repo/dist size; do not pad PC files toward 1 GB.
- **Rule:** never block first playable frame on non-critical assets. Critical path = terrain/physics/player controls; realism assets stream in with real progress and lazy-load so first install stays small.

## Foundation capabilities implemented
- Real asset manifest + loader (`src/world/asset-loader.ts`): grouped/chunked loading, per-asset progress, aggregate progress, async texture/model/audio/env loading.
- Format support: glTF/GLB (`GLTFLoader`), Draco-ready (`DRACOLoader`), KTX2-ready (`KTX2Loader` + basis transcoder path), RGBE/HDR-ready (`RGBELoader`), standard textures/audio via `TextureLoader`/`AudioLoader`/`fetch`.
- HDR/env lighting: PMREM environment generated from procedural sky cubemap at runtime (no external HDR download required); loader supports RGBE `.hdr` assets when added.
- Streaming/chunked: boot loads critical assets first, then streams ambient/detail assets with loader progress shown in loading UI.
- Performance guards: LOD terrain/chunks, instanced vegetation/grass, no new per-frame allocations in loader path, quality presets can disable expensive effects.

## Current asset inventory
| Category | Files | Size | Notes |
|---|---:|---:|---|
| Icons/logo | `public/icons/*`, `public/logo-512.png` | ~0.85 MB | UI/app icons, not 3D scene payload |
| Textures | `public/assets/textures/*` | 308 KB | procedural original PBR-style detail maps |
| Env | `public/assets/env/*` | 70 KB | PNG equirect + original Radiance `sky.hdr` (actually loaded via PMREM) |
| Audio | `public/assets/audio/*` | 529 KB | procedural original ambience loops (actually played, realm/river-blended) |
| Models | `public/assets/models/*` | 4 KB | original `stone-lantern.glb` (actually loaded/placed); gltfpack+meshopt path wired |
| Decoders | `public/draco/*`, `public/assets/basis/*` | 1.35 MB | local offline Draco + Basis transcoders (no CDN) |
| **Total packaged public assets** |  | ~2.2 MB of 1 GB (0.21%) | enforced by `scripts/check-asset-budget.mjs` on every build |

## Size breakdown commands
```powershell
Get-ChildItem public -Recurse -File | Sort-Object Length -Descending | Select-Object FullName,Length
Get-ChildItem dist -Recurse -File | Sort-Object Length -Descending | Select-Object FullName,Length
```

## Next assets to fill budget safely (CC0/procedural only)
1. KTX2 terrain texture sets (albedo/normal/roughness) per biome.
2. Low-poly glTF trees/rocks/props with LODs + instancing.
3. Character/NPC glTF animations (idle/walk/run/glide) retargeted to existing controller.
4. Streamed ambient audio beds per realm/weather.
5. Optional RGBE HDR sky per time/weather preset (pre-PMREM).
