# Verdant Vale — peaceful flight exploration

## Design brief
An original small botanical traveller restores the valley's forgotten wind
gardens with gathered light. Feel wonder, calm and the joy of learning to fly.
No combat, enemies, death, copied assets, names, music or story.
Painterly sage meadows, apricot skies, blue-green rivers and a petal-like cape.
Three.js + TypeScript + Vite, Rapier fixed 60 Hz physics. Browser first;
PWA/Capacitor distribution later. Repositories on D:, caches/runtimes on E:.
Procedural/free assets only; no external credentials.

## Core loop contract
Walk, leap and glide toward visible lights and landmarks. Cape energy makes
route choice meaningful: land to rest or collect light to extend a flight.
Exhaustion means descending and trying another route, never damage or death.
Light restores energy; shrines, guiding spirits, ridge bells and stars unlock
wind gardens or cape colours. Progress survives reload via versioned localStorage.
Every 5–30 seconds choose a landing, light or thermal; every 1–5 minutes
complete a landmark task and open a new route.

## Level plan
Keep the existing 1 km valley; expand only after density and frame time work.
Start at Hearth Meadow beside the river, with a visible first lantern.
The route leads through Reedwater Bend, up Bellweather Ridge, then into the
Cloud Garden. Lights teach ascent and safe landing before elevated tasks.
Rest spots and short ground routes allow recovery without perfect flying.
Locked gardens need explicit markers and a visible requirement.

## Build order and gates
0. Prototype: existing valley/mountains/river, walking/running/jumping and camera.
1. Flight: cape, energy, wind, fly-through clouds, warm sky; basic touch controls.
2. World life: grass/trees (existing), flowers, waterfalls, birds, particles,
   changing daylight mood; chunked terrain and distance LOD.
3. Game loop: light collection, spirit guiding, lanterns/shrines, bells/stars,
   area/cosmetic unlocks, minimal HUD, local save.
4. Polish: blended animation, procedural ambient music/sound, cape selection,
   minimap, quality/sound settings, loading screen.

At every gate run the browser, capture screenshots, inspect console errors and
test relevant controls before beginning the next phase. Production build must
pass. Record measured results and remaining defects in artifacts/game-progress.md.

## Performance and architecture
- Target 60 FPS on a mid-range laptop; mobile target 30 FPS with stable pacing.
  Measure separately: the HD 4000 developer machine does not prove phone FPS.
- Desktop budget <150 calls / <500k triangles, mobile <80 / <120k.
- Shared terrain samples for render and collision; chunked visual LOD retains
  matching detailed near ground. Instanced vegetation and pooled particles.
- Physics, character, world, tasks, UI and audio keep separate ownership.
- HUD: cape energy, light count and nearest task; diagnostics hidden by default.
- WASD/mouse, Space jump/hold glide/airborne flap, Shift run, E interact,
  Q sit/rest. Touch move/look/flight/run/interact/rest.
- Initial download target <8 MB. Storage grows only with useful authored content.

## Non-goals
Multiplayer, accounts, combat, paid assets, vehicles and realistic rendering.
Do not claim 60 FPS or mobile readiness without measurements.
