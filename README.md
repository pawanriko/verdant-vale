# Verdant Vale

A peaceful browser exploration game with an original botanical traveller,
cape flight and a painterly valley. Gather light, restore four wind gardens,
and wander freely. There is no combat, no enemies and no death. All character,
world, music-like tones, wind and effects are original procedural content.

> **Status:** playable flight/progression slice. See [`docs/PLAN.md`](docs/PLAN.md)
> for the design and [`docs/WORLD-ROUTE.md`](docs/WORLD-ROUTE.md) for the route.

## Run it

```bash
npm install
npm run dev      # Development server
npm run build    # TypeScript + production bundle
npm run preview  # Serve the production build locally
npm test         # Player, terrain/grass and save tests
```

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

## What is built

- **World** — a 1 km × 1 km seeded heightfield with a mountain ring, meandering
  river, floodplain, carved channel, animated shader water and splashes.
- **Terrain LOD** — chunked distance levels with seam skirts. Near detail and
  the full-resolution Rapier collider remain aligned.
- **Life** — instanced pines, broadleaf trees, shrubs and rocks; terrain-rooted
  instanced grass and flowers; a spring/waterfall; birds, drifting pollen,
  fly-through billboard clouds and slowly changing warm light.
- **Movement and flight** — fixed-step kinematic Rapier controller with slope
  handling, coyote time and jump buffering; cape energy, glide, flap, wind,
  momentum, safe exhaustion and rest/recharge.
- **Character** — an original procedural hooded traveller with articulated
  limbs and a deforming seven-petal cape. Idle, walk, run, jump, glide, fly,
  land, collect and sit/rest poses blend from movement state.
- **Camera** — pointer-lock third-person orbit with smoothing and physics
  collision (touch devices use drag look).
- **Progress** — versioned `localStorage` for collected lights, ordered task
  completion, selected cape and settings. Corrupt or unavailable storage falls
  back safely to defaults.
- **Audio** — gesture-started procedural wind and soft original tones, with
  volume, mute and music controls. No audio files or external services.
- **Interface** — cape-energy meter, light/task count, current area/objective,
  minimap, settings, loading screen and touch joystick/buttons.

## Performance notes

The production bundle is about 5.0 MB minified (1.84 MB gzip), dominated by
Three.js and Rapier WASM; there are no texture or model downloads.

Measured during development on an Intel HD 4000 laptop, the terrain/grass LOD
reduced typical views from roughly 295k triangles to about 75k–109k, usually
with 51–65 draw calls. This is **not** a Dimensity benchmark: real-phone frame
pacing still needs hardware testing. The Balanced/mobile quality setting lowers
pixel ratio, shadow resolution, terrain detail and grass count.

## Project layout

```text
src/core/       noise, input, touch, save, frame statistics
src/world/      terrain, river, vegetation, grass, atmosphere, waterfall life
src/gameplay/   player physics, camera, procedural traveller
src/tasks/      light seeds, landmarks, spirit escort and progression
src/audio/      procedural wind and tones
src/ui/         journey HUD, settings, minimap and touch styling
src/vfx/        pooled splash particles
tests/          Rapier, terrain/grass and save tests
artifacts/      progress log and browser evidence/screenshots
docs/           plan, route and optional performance-review prompt
```

## Remaining work

- Test on actual mid-range Android hardware and tune quality tiers from frame
  times rather than estimates.
- Add proper PWA manifest/service-worker caching before distributing a link.
- Consider a Capacitor wrapper only after the browser version is polished.
- Expand authored landmarks, spirit behaviour, cosmetics and ambient events.
- Record/listen-test audio loudness on speakers and headphones.

## Licence

MIT
