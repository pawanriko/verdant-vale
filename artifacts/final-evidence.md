# Verdant Vale — final evidence (open-world + Android round)

Date: 2026-12-14

## Automated checks
- `npm test`: 13/13 passed (player/flight/dash, terrain LOD + grass, save v3/profile/progression sanitisation, preferences).
- `npm run build`: passed (5,099 kB JS minified / 1,874 kB gzip). Vite chunk-size warning only.
- `npx tsc --noEmit`: clean.

## Swarm browser QA (Playwright, Android landscape emulation 844×390, touch, DPR 2)
- `artifacts/button-qa.cjs` — **58/58 checks passed, zero console/page/request errors.**
  Covers: all six touch buttons (Jump/Flight tap + hold-glide drain, Run speed,
  Dash burst, Rest toggle, Interact at portal, Photo), Map button/minimap tap/
  Escape/Close, full-map tap-to-set waypoint, photo Zoom/Filter/Capture (real PNG
  download)/Close, and every Settings control (quality, FPS limit, render scale,
  adaptive, shadows, effects, bloom, grade, weather, lock-time→midnight, day
  length, minimap visibility, fullscreen, sensitivities, invert-Y, camera
  distance, handedness, control scale/opacity/shifts, all audio buses, mute/music,
  player name, character, outfit/hair colours, accessory, cape, talent purchase,
  both forge crafts, Second Wind purchase, Resume, and two-step Reset Journey
  (verified cleared after reload).
- `artifacts/open-world-qa.cjs` — **13/13 passed, zero errors.** Covers POI counts
  (5 shrines/4 notes/10 loot/6 race rings), kindling all shrines via real Interact
  taps (+quest reward), note reading, loot pickup, cave/village discoveries,
  boat board/sail/disembark, grazer mount/dismount with visual lift, race ring
  progression, and fast travel by clicking a full-map landmark marker.
- `artifacts/android-qa.cjs` (earlier pass): day/night/rain states, settings
  application, joystick movement (4.8–5.1 m travelled), flight tap, full map,
  and travelTo() for snow/desert/floating/valley with saved-realm persistence.

## Independent verifier (swarm round 2)
Found 1 High + 5 Medium defects; all fixed and re-verified by the suites above:
1. Fast-travel/R while boating desynced realm state → `Exploration.cancelBoating()`
   + mount clear on fast travel and respawn.
2. Horizontal-only interact radii activated from the air → vertical guards
   (≤5 m) on shrine/note/vendor/forge/villager/boat/mount, ≤3 m loot, ≤6 m discoveries.
3. Jump/dash wasted cape while seated in the boat → player physics update is
   skipped while boating (boat drives movement; world still steps).
4. Loot re-farmed on every reload → persistent `loot[]` in save v3, spawned
   collected, deduped in the award path.
5. Touch controls above the full map + double-Escape → overlay z-index 46,
   touch controls hidden while the map is open, PhotoMode defers Escape to the map,
   photo toggle ignored while the map is open.
6. H/R firing while typing in Settings → handler returns early when paused or
   the target is a form field.
Plus (round 1): locked time-of-day no longer overwritten on startup; adaptive
resolution targets the measured display cadence (no ratchet-to-floor on 60 Hz
panels with a 120 FPS limit); disabling adaptive restores full scale immediately;
joystick knob travel correct at any control scale; renderer.info accumulates
across composer passes so HUD calls/tris stay meaningful with bloom on.

## Screenshots (artifacts/screenshots/)
- android-day-valley.jpg, android-day.jpg, android-night.jpg, android-rain.jpg
- android-realm-snow.jpg, android-realm-desert.jpg, android-realm-floating.jpg, android-realm-valley.jpg
- android-settings.jpg, android-full-map.jpg
- button-map.jpg, button-settings.jpg, button-photo.jpg
- world-shrine.jpg, world-village.jpg, world-boat.jpg, world-mount.jpg, world-race.jpg
- final-mobile-portrait.jpg, final-mobile-landscape.jpg (earlier pass)

## Android APK
- Capacitor project generated (`android/`), web assets synced from the production build.
- Toolchain installed under E:\dev: Temurin JDK 21.0.13.1, Android SDK platforms
  35/36/37 + build-tools + platform-tools (licenses accepted via sdkmanager).
- `gradlew assembleDebug` (JAVA_HOME=E:\dev\jdk21, GRADLE_USER_HOME=E:\dev\gradle-home):
  **BUILD SUCCESSFUL** — `android/app/build/outputs/apk/debug/app-debug.apk` (6.6 MB, debug-signed).
- Two build failures were diagnosed en route: JDK 17 → "invalid source release: 21"
  (template needs JDK 21); SDK 35/36 → AndroidX core 1.19.1 requires compileSdk 37+
  (installed platforms;android-37.0 + build-tools;37.0.0 via newer cmdline-tools index).

## Performance honesty
- In-app Chromium on the dev laptop (60 Hz panel, 976×752, DPR 1, render-scale 80%):
  HUD held the 60 FPS vsync cap in both Balanced (direct render) and High
  (bloom+grade) at the spawn view; frame samples were vsync-bound (median 16.7 ms),
  so neither 120/144 FPS nor GPU headroom can be claimed from that panel.
- Headless Playwright QA is functional evidence only (software rendering); its
  frame samples are not phone FPS.
- **No real-phone FPS measurement exists yet.** Balanced preset (no post chain,
  capped pixel ratio, low LOD, 1024 shadows, fewer grass tufts) is the safe default
  for weaker devices; Ultra + 120/144 limits need on-device verification on a
  120/144 Hz phone.

## Residual risks
- APK is debug-signed (sideload/private testing). Store submission needs a release
  keystore configured locally — never commit keys.
- Realm dressing reuses the single heightfield (green base terrain tinted by
  fog/light/props), so snow/desert ground colour is atmospheric, not per-vertex.
- Audio loudness has not been listened-to/metered on real speakers or headphones.
