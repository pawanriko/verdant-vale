# Verdant Vale

Aira inherits a blank Wind Map and follows a broken thread across five worlds.
Meet Dada Moru in Verdant Vale, then follow the gold diamond. Open **Journal**
for the current chapter and **Call** for pets and unlocked rides. Restore the
wind gardens at your own pace. There is no combat.

> **Status:** [Thread of Winds build and verification](docs/THREAD-REPORT.md) — flight, five worlds, day/night,
> weather, live/full map, characters/customisation and full settings. See
> [`docs/PLAN.md`](docs/PLAN.md), [`docs/WORLD-ROUTE.md`](docs/WORLD-ROUTE.md)
> and [`docs/ANDROID.md`](docs/ANDROID.md).

## Run it

```bash
npm install
npm run dev      # Development server
npm run build    # TypeScript check + Vite production build
npm run preview  # Serve the production build locally
npm test         # Player, terrain, save, frame-limit, atmosphere tests
```

Android (Capacitor): the native project is checked in. Use JDK 21 and Android SDK,
run `npm run cap:sync`, then `./gradlew assembleDebug` from `android/`.

Controls: **click** to capture the mouse, **WASD** move, **Shift** run,
**Space** jump / hold to glide / tap in air to flap, **E** interact,
**Q** sit/rest, **R** return to spawn, **H** diagnostics. Touch controls appear
on coarse-pointer devices and can be forced locally with `?touch=1`.

## The journey

1. **Hearth Meadow** — gather three light seeds and kindle the seed lantern.
2. **Reedwater Bend** — meet a lost seed spirit and stay near it while guiding
   it home; unlocks the amber cape.
3. **Bellweather Ridge** — ring the wind bell to open the Cloud Garden.
4. **Cloud Garden** — make a short flight to the suspended evening star;
   unlocks the dusk cape.

Golden light also recharges the cape. Landing and resting always restore it,
so an exhausted flight simply becomes a gentle descent and another route.

Step through the glowing portal rings to travel between four realms on the
same heightfield: Verdant Vale, Frostmere (snow/ice lake), Sunfall Dunes
(desert oasis) and the Skyroot Isles (floating islands). Press **E** / tap
Interact at a portal to travel onward; your current realm is saved.

Beyond the main path, nine kindleable shrines (five valley, one per outer
district) glow with pillars of light, four lore notes, three ruined courts
with painted murals, a hidden cave, a trader village with a forge, rare loot,
a sailboat on the river and rideable grazers. Thermal columns and chains of
recharge motes along each district route keep long flights airborne. Nothing
is timed and nothing can be lost — wander freely.

## What is built

- **World** — a 2 km × 2 km seeded heightfield (4× the original area) with a mountain ring, meandering
  river, floodplain, carved channel, animated shader water and splashes.
- **Terrain LOD** — chunked distance levels with seam skirts. Near detail and
  the full-resolution Rapier collider remain aligned.
- **Life** — instanced pines, broadleaf trees, shrubs and rocks; terrain-rooted
  instanced grass and flowers; a spring/waterfall and fountains; birds,
  wandering grazers, drifting pollen and fly-through billboard clouds.
- **Sky & weather** — full day/night cycle (sun/moon discs, stars, dusk glow)
  and smooth weather transitions: clear, cloudy, rain, fog, snow and
  thunderstorms with lightning. Auto-forecast cycles conditions on its own.
- **Realms** — portal travel to Snow (frozen lake, icebergs), Desert (dunes,
  cacti, oasis) and Floating Isles, each with its own fog/sky/light ambience.
- **Movement and flight** — fixed-step kinematic Rapier controller with slope
  handling, coyote time and jump buffering; cape energy, glide, flap, dash
  (F / Dash button), wind, momentum, safe exhaustion and rest/recharge.
  Rideable grazers (Interact near one), a sailboat you board at the dock and
  steer along the river, and stepping-stone crossings give slower travellers
  more ways across the world.
- **Character** — an original procedural hooded traveller with articulated
  limbs and a deforming seven-petal cape. Idle, walk, run, jump, glide, fly,
  land, collect and sit/rest poses blend from movement state. Four selectable
  characters (Sprout, Wanderer, Starling, Stonekeeper), outfit/hair colours,
  accessories (leaf crown, lantern, scarf, staff) and unlockable cape colours.
- **Camera** — pointer-lock third-person orbit with smoothing and physics
  collision (touch devices use drag look).
- **Progress** — versioned `localStorage` (schema v3) for collected lights,
  ordered tasks, cape, traveller profile/name, current realm and all settings.
  Corrupt or unavailable storage falls back safely to defaults.
- **Graphics pipeline** — optional HDR bloom + colour-grade post chain
  (Natural/Golden/Vivid/Dusk/Mono), ACES tone mapping, soft shadows that follow
  the player, and painterly fog matched to the sky per realm/weather/time.
- **Audio** — gesture-started procedural wind/rain, soft original tones that
  swell with altitude, realm and discoveries, surface footsteps (grass, rock,
  snow, water), thunder, and separate master/music/effects/wind volumes.
- **Interface** — cape-energy meter, light/task count, current area/objective,
  a live minimap with coordinates and a facing arrow plus a full-screen map,
  a full settings suite (below), loading screen and touch controls. The HUD
  fades away after 5 idle seconds for a clean exploration view.
- **Live map** — minimap redraws ~12×/s with your position, direction arrow,
  coordinates and markers; tap it for the full map with a
  200 m grid, river, landmarks and portal locations. Tap anywhere on the full
  map to set a waypoint (ring marker + distance in the objective), or tap an
  unlocked landmark/portal marker to fast-travel there.
- **Exploration & secrets** — 9 shrines with light beams, 4 readable lore
  notes, 3 ruin courts with murals, a hidden cave, a fountain village with
  NPCs, a vendor and a forge, plus 14 material loot pickups (feathers, blooms,
  river stones) scattered off the main path, and 16 mid-route discoveries
  (rest spots, waymarker ruins, still lakes) between the districts.
- **Side quests & races** — optional unhurried tasks (read notes, kindle
  shrines, explore, gather light) and a golden-ring wind race with a personal
  best; no timers, no fail states.
- **Progression** — XP/levels, sunshard currency, crafting materials, three
  talent lines (Swift Stride, Great Wings, Deep Light), forge-crafted Wind
  Charm and Stone Boots, a purchasable Second Wind, and a vendor-sold Comet cape.
- **Photo mode** — dedicated Photo button hides all HUD chrome; orbit/zoom the
  camera, cycle colour-grade filters, and capture/save PNG shots.
- **Settings** — graphics presets (Balanced/High/Ultra), FPS limits
  (Display/60/90/120/144), render resolution + adaptive resolution, shadows,
  bloom strength, colour grade, weather mode, time lock/day length, camera and
  movement sensitivity, invert-Y, camera distance, per-bus audio volumes,
  touch handedness/size/opacity/position, traveller profile and cape, and a
  guarded journey reset.

## Performance notes

The production JS bundle is ~5.37 MB minified; the whole `dist/` (initial
install payload) is ~8.6 MB, including exactly one local copy each of the
Draco and Basis decoders (offline, no CDN) and ~3.4 MB of packaged assets
(textures, HDR sky, GLB props incl. a meshopt-compressed lantern, audio
loops). The 1 GiB cap is the *installed* size on the player's phone (APK +
streamed downloads) — see `docs/ASSET-BUDGET.md`; the build gate enforces it.
Real-asset loading goes through a manifest-driven loader with real progress
and optional fallbacks (`src/world/asset-loader.ts`).

Measured during development on an older Intel HD 4000 laptop (earlier build),
terrain/grass LOD reduced typical views from roughly 295k triangles to about
75k-109k, usually with 51-65 draw calls. The current build adds day/night,
weather, realms, post-processing and asset streaming. Balanced preset bypasses
the post chain for weaker phones; FPS limits (Display/60/90/120/144) and
adaptive resolution are built in. **No phone FPS claim is made yet**: browser QA
proved function with zero console errors, not frame rate. Test on real
120/144 Hz hardware and tune presets from measured frame times
(see `docs/ANDROID.md`).
## Project layout

```text
src/core/       noise, input, touch, save v3, preferences, frame statistics
src/world/      terrain, river, vegetation, grass, atmosphere, waterfall life,
                sky cycle, weather, portal realms, post-processing (bloom/grade)
src/gameplay/   player physics, camera, procedural traveller + variants
src/tasks/      light seeds, landmarks, spirit escort and progression
src/audio/      procedural wind/rain/thunder and tones, separate volume buses
src/ui/         journey HUD, full settings, live minimap/full map, touch styling
src/vfx/        pooled splash particles
tests/          Rapier, terrain/grass, save/profile and preference tests
artifacts/      progress log and QA scripts (screenshots are local-only, gitignored)
docs/           plan, route, Android build guide, performance-review prompt
```

## Remaining work

- Build the Capacitor Android project on a machine with JDK 17 + Android SDK
  (`npm run cap:add` once, then `npm run cap:sync`) and test on real phones —
  especially 120/144 Hz frame pacing and thermal behaviour.
- Tune Balanced/High/Ultra presets from measured on-device frame times.
- Add service-worker caching before distributing a link (the PWA manifest and icons already ship).
- Expand authored landmarks, spirit behaviour, cosmetics and ambient events.
- Record/listen-test audio loudness on speakers and headphones.

## Licence

MIT
