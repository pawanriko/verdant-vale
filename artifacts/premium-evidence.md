# Verdant Vale premium pass — evidence

Gates per phase: `npm.cmd test` + `npm.cmd run build` + Playwright playtest
(desktop / mobile landscape / portrait) + screenshots, zero console errors
in every run unless noted.

## Phase 1 — Home, loading, logo (`phase1-qa.cjs`, 18/18 + build)
- Original SVG emblem in `public/logo.svg`; icons generated for all Android
  densities + adaptive foregrounds (`artifacts/gen-icons.cjs`), favicon/apple-touch wired.
- Loader: glowing logo, real boot-stage progress (12% physics … 100% ready),
  percentage readout, rotating tips (`premium-loading.jpg`).
- Home screen over live golden-hour valley pan: Play / Continue (only with
  progress) / Settings / Characters / Credits; Settings + Play verified by
  click in all three viewports (`phase1-home-*.jpg`), gameState home->playing.
- Fix during gate: gameplay HUD hidden behind home via `body.at-home`.

## Phase 2 — HUD (`phase2-qa.cjs`, 18/18 + build)
- Circular arc touch buttons (primary 76px, medium 60px, small 48px landscape),
  vector icons, press scale/glow, conic cooldown sweeps; joystick golden rim,
  white knob, 4 direction arrows; layout scale/opacity/shift/handedness preserved.
- Portrait card: circular portrait, Lv badge, cape % readout; compass strip
  rotates with camera yaw (transform verified); quest pill with highlighted numbers.
- Top-right: Bag (opens Settings Growth/satchel), circular Settings/Home,
  light count, live FPS·ms badge (headless SwiftShader shows ~4 FPS; real
  panel rates are limiter-verified, see Phase 4).
- Minimap moved under portrait (golden ring); idle fade wakes instantly on
  key/pointer (listener removes `ui-idle` synchronously); faded buttons inert.

## Phase 3 — Realism (`phase3-qa.cjs`, 18/18 + build)
- Water: flow-scrolled detail normals, downstream streaks, animated lit shore
  foam, sparkle spec; splash ripples (expanding rings) + light-tinted spray.
- Land: procedural canvas ground-detail texture (planar world UVs, bump) over
  the height/slope palette; richer pine (3 tiers) / broadleaf (branch + lobes);
  foliage wind sway shader; grass wind strength follows weather.
- Air: cloud drift follows live wind; cape flutter follows wind gusts;
  slope/altitude thermals (`thermalLift`, desert ×1.45) + river buoyancy
  (`waterLift`) in the player controller; landing camera dip by fall speed.
- Weather look: wet-ground roughness eases 0.96 -> 0.75 in rain (measured);
  underwater camera tint overlay verified (`body.underwater === true`).

## Phase 4 — Remaining fixes (`phase4-qa.cjs`, 20/20 + build)
- Limiter rewritten as deadline scheduler. Old maths reproduced exactly in
  simulation (120@144 -> 108, 144@165 -> 132); new maths averages
  min(limit, panel) within 2 frames/20s for panels 60/90/120/144/165/240 ×
  limits 30/60/90/120/144/165/240, incl. jitter; stall drops backlog (no burst).
- Stepping stones span -31..+31 m (full 26 m half-width + banks); grounded
  probes pass at offsets -31/-15/0/+15/+31.
- Weather remap: desert rain->clear, thunder->cloudy; floating rain/thunder
  ->cloudy, snow->clear (auto + manual) — all kinds measured per realm.
- Race: cancel anywhere (mid-course E verified), timeout = single toast,
  exhausted repeat finishes pay 0 XP/0 shards (currencyDelta 0 measured).
- Mount: vendor/forge proximity blocks mounting (measured); ridden grazer
  speed == player speed (7.19) with swinging legs (rotation sampled).
- Chimney smoke lit by sun/hemi: day sum 2.94 -> night 1.23 (measured);
  river foam is multiplied by live light (no night glow).

## Final verification (`premium-final.cjs` + `loader-photo-shot.cjs`)
- Zero console/page/request errors across desktop, landscape, portrait runs.
- Screenshots: `premium-loading.jpg`, `premium-home-desktop.jpg`,
  `premium-home-landscape.jpg`, `premium-hud-day-desktop.jpg`,
  `premium-hud-day.jpg`, `premium-night.jpg`, `premium-water.jpg`,
  `premium-golden.jpg`, `premium-realm-{snow,desert,floating,valley}.jpg`,
  `premium-map.jpg`, `premium-settings.jpg`, `premium-photo.jpg` (photo mode
  enabled verified), `premium-portrait.jpg`.

## Size (installed APK 10.31 MB of the ~1 GB budget)
- Code (JS/CSS/native libs in APK): ~5.1 MB dist assets (index JS 5045 KB,
  CSS 25 KB) + Capacitor/Rapier/Three native-webview payload.
- Textures/images: public icons+logo 503 KB; Android launcher densities 348 KB.
- Models/audio: fully procedural/instanced in code (0 MB separate files);
  ground detail texture is generated at boot (no file size, lazy GPU upload).
- Everything else (world, audio synthesis) streams/generates at boot with the
  existing lazy loaders (bloom, grass slots, chunk colliders) — size never
  implies load-time cost beyond the first-frame budget already in place.

## Independent verifier round (`verifier-fixes-qa.cjs`: PASS)
Adversarial review found 2 High + 4 Medium defects; all fixed and re-verified:
- Home button had no positioning class (below fold) -> `hud-icon-button home-button`
  (fixed 52px, hit-test + click return home verified).
- Objective suffixes appended unbounded at home (journey.update gated) ->
  appends gated on `playing` (length stable 54 -> 54 with waypoint set).
- Input leaked at home (race cancel/mount/boat sail/KeyR respawn) ->
  interact branches, exploration axis/seat, KeyR all gated on `playing`.
- Clouds used wind × absoluteTime (oscillation) -> wind integrated over dt
  into a wrapped drift offset.
- Compass off by half a cardinal (22.5°) -> half-span correction (offset 0px).
- First idle touch gesture misrouted to camera look -> stick/buttons keep
  hit-testing while idle and swallow the first gesture as wake-only
  (yaw 0.7 -> 0.7, drift 0, idle cleared).

## Honest limits
- No physical-phone FPS/thermal measurement (limiter maths is unit-simulated;
  headless SwiftShader ~4 FPS is the emulator, not a device claim).
- Portrait HUD is crowded at 390 px wide (compass overlaps card edge) —
  Android target is landscape-locked; portrait remains playable.
- Realm ground is still themed patches over the single heightfield.
