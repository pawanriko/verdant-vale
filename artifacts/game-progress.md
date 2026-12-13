# Build progress

## Current intent
Original peaceful cape-flight exploration; updated user brief in docs/PLAN.md.
Preserve existing terrain, river and vegetation. No copied Sky content.

## Checkpoint
- Previous world foundation committed/pushed: 508fc38, private repository.
- Phase 0 previously verified walking, terrain probes (5/5, 0.010 m error).
- Current baseline browser captured 2026-12-14: ~19–23 FPS, 48 calls, 294k
  triangles in current viewport/session. Previous 720p runs were 40–45 FPS;
  neither is a validated mid-range/mobile benchmark.
- Phase 1 gate passed: production build; 5 Rapier tests; fresh browser console
  error count zero. Keyboard-event flight gained altitude 21→25→30→38 m,
  drained energy to zero, descended and recharged on landing. Held glide at
  ~59 m verified; cape screenshot saved. Actual browser clicks on touch Rest
  and Jump toggled rest and produced upward velocity 8.17 m/s.
- Captures: screenshots/phase0-river.jpeg, phase1-meadow.jpeg, phase1-flight.jpeg.
- Phase 1 observed ~30–31 FPS, 50 calls, 295k triangles on dev laptop.
- Phase 2 gate passed: 8 tests; world life/terrain build and browser render.
  Meadow ~100k triangles, waterfall view ~109k / 61 calls.
  300-frame sample median 17.2 ms, p95 33.9 ms on development laptop.
  Flowers, waterfall, birds, pollen and warmer changing light present.
- Phase 3 gate passed: collect/refill, lantern, real-input spirit escort,
  locked garden rejection, bell unlock and star reward exercised.
  Reload retained 4 tasks, collected lights and dusk cape; console errors zero.
  Save validation tests passed (malformed data and ordered unlock validation).
- Phase 4 gate passed: settings pause/resume, quality and cape selection, mute,
  audio context running after gesture, minimap and mobile portrait/landscape.
  Mobile emulation verified joystick movement and a real flight-button tap.
- Final evidence: artifacts/final-evidence.md. Area captures cover Hearth
  Meadow, Reedwater Bend, Bellweather Ridge and Cloud Garden.

## Open-world + Android round (2026-12-14)
- Swarm workers delivered: sky cycle + weather, portal realms, character
  variants/customisation, live/full map, exploration POIs (shrines/notes/
  ruins/murals/cave/village/boat/loot), side quests + wind race, photo mode.
- Coordinator added: save v3 (XP/currency/materials/talents/gear/shrines/
  notes/discoveries/raceBest/waypoint/loot), dash, mounts, Second Wind,
  surface footsteps, adaptive music, idle-hidden HUD, Growth settings section,
  FPS limits + adaptive resolution (vsync-aware), bloom/grade post pipeline.
- Verifier rounds fixed: locked-time overwrite, adaptive ratchet on 60 Hz,
  stale adaptive scale, joystick knob scaling, composer HUD stats, island
  collider bob, boating teleport desync, airborne interact radii, cape drain
  while boating, loot re-farm, touch-over-map stacking, H/R while typing.
- Gates: tsc clean; build passes; 13/13 unit tests; button QA 58/58;
  open-world QA 13/13; zero console errors in Playwright passes.
- Android: Capacitor project generated, JDK 21 + SDK 37 installed on E:,
  `assembleDebug` BUILD SUCCESSFUL (6.6 MB debug APK). No real-phone FPS yet.

## Remaining
Real Android hardware tuning (120/144 Hz frame pacing, thermals), release
signing for store builds, PWA caching, listened loudness check, and more
authored content. Do not claim verified phone performance from emulator or
development-laptop measurements.
