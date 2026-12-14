# Asset budget (Fix 11 realism foundation)

## Budget policy
- **Total streamed asset budget (foundation):** 1024 MB (1 GB) maximum.
- **Current packaged asset payload (this commit):** small procedural/original files in `public/assets/` + existing icons/logo; measured below.
- **Rule:** never block first playable frame on non-critical assets. Critical path = terrain/physics/player controls; realism assets stream in with real progress.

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
| Textures | `public/assets/textures/*` | measured after generation | procedural original PBR-style detail maps |
| Env | `public/assets/env/*` | measured after generation | procedural original sky env source |
| Audio | `public/assets/audio/*` | measured after generation | procedural original ambience loops |
| Models | `public/assets/models/*` | 0 MB (foundation ready) | glTF/GLB loader wired; add CC0 models within budget |
| **Total packaged public assets** |  | measured by build script | must stay far below 1 GB; stream remainder |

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
