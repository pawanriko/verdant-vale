# Verdant Vale — PART 1/2/3 Final Report (v0.6.0)

## PART 1 — fix-by-fix verdicts (all committed individually, tests+build+playtest each)
1. **Touch glide low-energy** — PASS. Jump/Flight input no longer cooldown-blocked at low-but-nonzero energy; energy limits flight duration only.
2. **Floating realm tint quadrant** — PASS. Tint centre aligned to Skyroot anchor (-215,215) in terrain + minimap (pre-2km coords; superseded by ±500 anchors in PART 3).
3. **Home/Continue state leaks** — PASS. Home clears mounted/boating; Continue restores saved realm/camera/position; Android back on exit-confirm exits.
4. **Android branding** — PASS. Real logo splash on dark #0e1a12 at all densities, full-bleed adaptive foregrounds, dead template drawables deleted.
5. **River colour/edge** — PASS. Clear blue day / golden sunset / dark night via time-of-day-driven water colours; wider soft bank fade.
6. **Small-screen HUD** — PASS. Breakpoints for ≤360px portrait and short landscape; verified 360×740, 390×844, 700×360, 844×390 with zero element overlaps.
7. **Loader progress** — PASS. Monotonic clamped progress, labelled 92/96/98/100 stages, ambient streaming can no longer regress the bar.
8. **Cleanup** — PASS. `lil-gui`/`three-mesh-bvh` removed, `__vv` gated to DEV, QA screenshots gitignored, README refreshed.

## PART 2 — ten-repo fit table
See `docs/PART2-FIT.md`. Summary: meshoptimizer direct (decoder + gltfpack tool), simplex-noise direct (fast-noise-lite substitute — npm package unpublished), Material Maker as texture-authoring tool/reference; recast-navigation-js, Effekseer, JoltPhysics.js (Rapier kept), ozz-animation evaluated and skipped with reasons; Terrain3D/Voxel Tools/Wicked Engine reference-only (Godot/separate engine — no engine switch).

**Real pipeline finished:** original Radiance HDR (`sky.hdr`) loaded as PMREM environment; original GLB stone lanterns loaded and placed (×4 at valley portal); KTX2 loader + local Basis transcoder wired; Draco decoder hosted locally in `public/draco/` (fully offline, no CDN); ambient WAV loops actually playing with river/realm/rain blending; asset budget enforced in every build (`scripts/check-asset-budget.mjs`, currently 2.15 MB of 1 GiB = 0.21%).

## PART 3 — map expansion
- **Size:** 1000×1000 m → **2000×2000 m (4× area)**, resolution 384 (~5.2 m cells), 250 m terrain chunks with 4-level LOD (64 chunks), full-res Rapier collider unchanged in role.
- **Realms as far-apart regions:** valley centre (meadow), Frostmere snow NW (-500,-500), Sunfall desert SE (500,500), Skyroot floating SW (-500,500), NE forest district (500,-500; valley ambience, denser woodland). Centre→quadrant ≈707 m, quadrant→quadrant 1000 m.
- **Flight crossing time:** glide speed 9 m/s (tuning-verified; sampled fly speeds 5.3–7.6 m/s in slow headless sim) → **2000 m edge-to-edge ≈222 s (~3.7 min) pure glide** (vs ~111 s on the old 1 km map); quadrant-to-quadrant ≈111 s. Portal fast-travel remains the primary transit.
- **Populated:** 4 outer shrines (shrine-5..8), 4 outer loot, 4 far-visible landmarks (Great Tree, Castle Spires, Broken Obelisks, Sky Crystals) with discovery toasts + full-map markers; vegetation scatter scaled ×4 area with chunked streaming; river extended full-length; soft turn-back wind at edges (no visible wall); fog/sky hide the rim.
- **Saves:** ids/POIs/route preserved; clamps widened to ±990; Continue re-grounds on the new heightfield and redirects pre-expansion saves parked at old ±215 anchors to the new realm spawns (verified: old snow save → Frostmere spawn).

## Performance (headless Chromium/swiftshader — software-render floor, NOT a phone claim)
| Spot | Draw calls | Triangles | JS heap |
|---|---:|---:|---:|
| Spawn (meadow) | 166 | 125,727 | 61 MB |
| Mid-flight NE approach | 90 | 96,372 | 61 MB |
| Densest forest district | 75 | 141,522 | 61 MB |

Budgets are sane for real GPUs (triangles are view-culled; most chunks culled at ground level). Graphics settings remain the weaker-device lever: quality presets now also scale vegetation density (Balanced 0.55× / High 1× / Ultra 1.25×), plus existing view-distance/grass/effects/FPS-limiter/adaptive-resolution controls. **No 120/144 FPS phone claim is made** — requires real-device frame-time measurement (no Android toolchain/device in this environment).

## Size breakdown
- JS bundle: 5.36 MB minified (~1.96 MB gzip), dominated by Three.js + Rapier WASM.
- `dist/` total: 10.85 MB (includes hashed Draco/Basis decoder duplicates from three's loaders).
- Packaged streamed assets: 2.15 MB (0.21% of the 1 GiB budget).

## Verification
- `npm test`: 22/22 pass. `npm run build` (incl. asset-budget gate): pass (chunk-size warning only).
- Playwright playtests (desktop + mobile portrait + landscape) after every fix/feature: **zero console errors** throughout; screenshots in local `artifacts/screenshots/` (gitignored) incl. river day/sunset/night, HUD sizes, loader, landmarks, migration, full-map zoom-out, high-altitude vistas.

## What remains
- Real-device Android verification + APK/AAB build (needs JDK 17 + Android SDK; not present here) and on-device 120/144 Hz frame-time tuning.
- Optional: ship an actual `.ktx2` texture set and gltfpack-compressed LOD models through the already-wired pipeline; per-realm ambient audio beds; NPC pathing beyond leash+probes if grazers ever roam far.
