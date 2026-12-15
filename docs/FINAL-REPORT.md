# Verdant Vale — PART 1/2/3 Final Report (v0.6.0)

## v0.7.0 addendum — traversal, sunset river, repo cleanup, mid-map, polish

1. **Traversal vs map size — PASS.** 35 thermal columns (route/ring/shrine updrafts, lift ≤8 m/s², +0.13 cape/s inside, visible rising-particle columns) plus 51 recharge motes on centre→district trails (+0.45 cape, 7 m pickup, 18 s respawn). Cape retuned: glide drain 0.045→0.030/s (~33 s full-cape glide), glide speed 10 m/s, flap cost 0.18, gentler sink (2.0 m/s). **Physics-simulated proof** (real `player.update` + Rapier + thermals/trails): centre→Frostmere ~800 m in **81 s, 0 forced landings**; centre→Sunfall ~650 m in **63 s, 0 forced landings**. Edge-to-edge 2000 m ≈ 200 s pure glide.
2. **Sunset river — PASS.** Sunset base colours stay blue-teal (no more brown/tan); golden reads from saturated-gold sky reflection (dusk band widened, reflection applied after lighting, capped <1.0 HDR) + tighter glitter; bloom threshold raised to 1.15/radius 0.22 so it no longer smears the glitter path across the banks; shoreline broken by an in-shader edge-noise term. Same-camera day/sunset/night screenshots on desktop + landscape + portrait.
3. **Repo cleanup — PASS.** `git rm -r --cached artifacts/screenshots`: **158 tracked files (28.2 MB) untracked, local copies kept** (`git ls-files artifacts/screenshots` = 0). Vite plugin strips three's `new URL` decoder refs: hashed Draco/Basis duplicates gone from dist (**10.85 MB → 8.55 MB**), exactly one `/draco/` + `/assets/basis/` copy ships, both verified HTTP 200 from production dist. Budget gate now measures the shipped initial-install payload (public/ = 3.38 MB) against the 1 GiB **installed-on-phone** cap (headroom 1020.6 MB).
4. **Empty mid-map + fog — PASS.** 16 new route POIs (8 rest spots, 4 waymarker ruins, 4 still lakes) along the district trails with discoveries + full-map markers; new **Wayfarer** side quest (4 route discoveries); fog range scales by graphics quality (Balanced 640 m / High 820 m / Ultra 1107 m clear-day valley far). High-altitude + close-up screenshots on all form factors.
5. **Small polish — PASS.** README corrected (schema v3, no Map-button mention, 9 shrines / 14 loot, current sizes, 200 m grid); home vista camera now frames the traveller left-of-centre clear of Play (look-offset cleared on entering gameplay); **meshopt exercised for real**: `scripts/make-meshopt-glb.mjs` encodes the lantern via meshoptimizer JS encoder (EXT_meshopt_compression, in-script decode round-trip verified, 3,776 B → 2,381 B) and the compressed GLB is the copy placed in-game. **KTX2 honestly documented**: loader/transcoder wired + paths verified, but no Basis encoder (`basisu`/`toktx`) exists in this environment, so no `.ktx2` asset is packaged yet.

**Performance before/after (headless swiftshader — floor, not a phone claim):** draw calls/triangles/heap: spawn 181 / 169k / 57.5 MB, mid-trail 232 / 150k / 57.5 MB, densest forest 116 / 185k / 57.5 MB (v0.6.0 baseline: 166/126k, 90/96k, 75/142k @61 MB). Calls rose with route POIs/thermals; still modest. No 120/144 FPS phone claim — needs real-device frame times.

**Sizes:** initial install (dist) 8.55 MB; streamed assets inside it 3.38 MB payload; total installed after all current downloads = same 8.55 MB (everything ships in the APK; nothing downloads at runtime today); headroom under 1 GiB installed cap ≈ 1015 MB.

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
