# Verdant Vale 0.8.0 · Thread of Winds

[Plan](THREAD-PLAN.md) · [Build and screenshot downloads](https://github.com/pawanriko/verdant-vale/releases/tag/v0.8.0) · [Storage method](ASSET-BUDGET.md)

## Execution

1. `63cd836`, `8f22adc`, `76902f8` — additive v3 journals, ordered gates, distinct seeded terrain, sky and sound, quality and landscape handling. 23 tests and production build passed. Five seeded boots; checked decoded meshopt lantern and nine Basis texture mip levels. Fixed the old invalid compressed GLB and spawn camera obstructions.
2. `8987d5d`, `f304cb1` — capital streets, markets, palace, temple, abandoned house, cave, roads, discoveries and travel. 24 tests and build passed. Rapier entrance fixtures cover 20 doorways; directed screenshots cover five capitals and interiors.
3. `6fc22a6` — chapter objectives, dialogue, residents, wildlife, rewards, journal, mounts, pet and festival. 26 tests and build passed. The route test decodes progress after each objective. The mount test checks unlocks, climb, steering movement, finite transforms and dismount across eight rigs. Browser fixtures exercised dialogue and the final gate using seeded prerequisites.
4. Landscape HUD, dynamic stick with existing adjustable dead zone, camera pinch, draggable atlas with anchored zoom, inertia and marker hit tests, three save slots, offline packaging and storage accounting. 26 tests, TypeScript, Vite, budget and Capacitor sync passed. Vite warns about the 5.45 MB minified entry including physics. Slot 1 retains the legacy key. Android version code 3.

Phase 4 commits: `ea6e803` (controls, save slots, QA), `48d0c29` (packaging and storage).

## Package checks

- `npm test`: 26/26. `npm run cap:sync`: passed, including the production build and eight asset entries totalling 994,143 bytes. Fixed a leading byte-order mark in Gradle, then built `assembleDebug bundleRelease` offline with JDK 21.
- Android `com.verdantvale.game` 0.8.0 (3), min SDK 26, target 37. Debug APK **13,222,083 bytes** (`apksigner verify`: v2). Release AAB **9,410,213 bytes**, unsigned. All 37 dist files match byte-for-byte inside both packages. Install the APK for testing; the AAB requires the publisher's upload signature.
- With the actual APK, zero download packs, an extra dist copy and a 120 MB reserve, planned footprint **142,426,579 bytes** (14.24% of 1 GB). This is a planning allowance, not an Android storage reading.
- Production preview at 740 × 360: switched to slot 2 without replacing slot 1, launched, disabled networking, moved the joystick, pinched the map, returned home, continued and opened Journal. No `__vv`, external HTTP requests or captured console/page errors. The first automation attempt missed the idle wake tap; the passing run used actual wake and action taps. See `release-home`, `release-stick`, `release-pinch`. Browser cold launch needs a local server; the Android package supplies its assets locally.

## Playable scope

Each world is a separate 2,000 × 2,000 m heightfield (20 km² combined footprint). Changing worlds persists local discoveries and reloads the active scene. **Each world adds 0 bytes of separate downloaded packs**: all five use the same 9,204,496-byte web distribution, including code, decoders and art. World-specific code is mixed into shared modules; these are not five separate install sizes or RAM measurements.

|World / capital|Story steps incl. gate|Errands|Residents|Deer / foxes / turtles|Fireflies / moths|Birds|
|---|---:|---:|---:|---:|---:|---:|
|Verdant Vale · Linden Court|10|4|19|68 / 17 / 15|490 / 147|21|
|Amberfall · Marigold Mahal|8|4|18|64 / 16 / 15|480 / 144|21|
|Umbral Hollow · Violet Watch|8|4|19|60 / 15 / 15|470 / 141|21|
|Frostmere Reach · Rimebell Hall|9|4|18|60 / 15 / 14|460 / 138|21|
|Skyhaven Isles · Pearlwind Crown|5|4|18|56 / 14 / 15|460 / 138|21|

40 ordered steps, 20 optional requests using four recurring patterns, 92 resident placements. Counts are the new runtime systems at boot, not distinct models, unique characters or simultaneous draws. Each world has three seven-bird flocks; guides, festival guests, mounts, pets and legacy grazers excluded. Insects are grouped effects. Eight rides: Amber Deer, Orchard Horse, River Tortoise, Nila, Great Owl, Frost Roc, Snow Serpent and Winged Steed. Name a fox or moth via Call after earning a ride.

## Browser measurements

Playwright Chromium software graphics, 844 × 390 touch emulation, Medium, 0.65 render scale. Values are renderer-reported calls / triangles / upper median animation-frame interval in ms (10 intervals per view). Short samples under variable host load, not GPU timings or a phone benchmark. Centre sample at (32,0), capital approach 25 m south. Amberfall was the busiest new spawn by triangle count.

|World|Spawn|Centre|Capital|
|---|---|---|---|
|Vale|196 / 138797 / 817|170 / 172636 / 617|157 / 214944 / 850|
|Amberfall|195 / 188411 / 867|174 / 182258 / 733|134 / 181176 / 750|
|Skyhaven|153 / 150629 / 667|154 / 166941 / 767|103 / 166440 / 617|

Additional Medium spawns: Hollow 171 calls / 138581 triangles, Frostmere 157 / 155207. Captured world runs reported no console/page errors. The test host is far outside the 16.7 ms frame budget. ADB listed no device; **60 FPS, thermal stability, actual installed storage and physical touch comfort remain unverified**.

## Evidence index

`artifacts/thread-qa.cjs` uses isolated DEV fixtures; `artifacts/release-qa.cjs` targets a production preview on port 4187. Use Playwright on NODE_PATH. Screenshots in the release archive are taken across phases; older HUDs appear in earlier captures.

- Five world views: `0story`, `1story`, `2story`, `3story`, `4story`. Capitals: `0high-city-0`, `1city-0` through `4city-0`. Vale `0high-city-1` through `-4`: temple, cave, manor, palace.
- `animals`, `flock`, `nila`, `moru`, `journal`, `festival`. Directed fauna/ride views and seeded ending, not a continuous full campaign playthrough.
- `fit-0`, `fit-4`, `zoom-4`, `controls-1`, `rotate`, `dawn`, `noon`, `sunset`, `night`. Day phases use explicit sky times.

## Repos used

|Project|Disposition|
|---|---|
|JoltPhysics / JoltPhysics.js|Skipped. Existing Rapier character controller and heightfield retain tested flight and collision behaviour.|
|Terrain3D|Reference only: chunk LOD and skirts; Godot plugin not embedded.|
|Effekseer WebGL|Skipped. Local instanced particles and pooled bursts avoid a second runtime.|
|Voxel Tools|Skipped. Authored walkable chamber meshes, no voxel editor or digging.|
|Recast Navigation JS|Skipped. Local paths, escorts and terrain probes; no general obstacle-aware navmesh.|
|Material Maker|Authoring reference only. Procedurally generated materials, no Material Maker exports.|
|ozz-animation|Skipped. Procedural articulated animation rather than an additional skeletal playback runtime.|
|meshoptimizer|Used for offline compression and Three.js runtime decoding of the 2,456-byte lantern.|
|FastNoise Lite|Used: `fastnoise-lite@1.1.1` dynamically loaded for extra relief outside Vale; existing simplex noise retained.|
|Wicked Engine|Rendering reference only; separate native engine not imported.|
|threejs-game-skills|Applied installed Three.js director, gameplay, graphics, UI and QA guidance. No shipped dependency.|
|gamedev-agent-skills|Applied installed game routing and level-design guidance to progression, approaches and entrance verification. No shipped dependency.|

Animation principles and motion art direction informed easing, camera damping and readable objective motion. JavaScript animation guidance informed time-driven canvas route dashes and label collision checks; a deterministic movie renderer would conflict with interactive play. Used the project's Playwright fixtures instead of the generic inspector/bot template. No hosted generation, keys or remote game services. Two helper runs hit usage limits; their outputs were integrated and checked locally.

## Limits

Stylized procedural art, shared street plans, repeated props, inherited garden districts and repeated errand types remain visible. Cave chambers are authored interiors, not an excavated terrain simulation. Challenges are forgiving proximity/guide checks rather than sophisticated racing AI. The atlas is a schematic heightfield view; small labels and dense areas benefit from zoom. Physical Android testing, full unassisted story traversal, store signing and store review are outstanding.
