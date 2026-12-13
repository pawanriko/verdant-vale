# Verdant Vale

A browser open-world exploration game - procedural terrain, a real physics
character controller, and a stylised-realistic palette. Built with Three.js +
Rapier + TypeScript. No installs, no downloads beyond the page: open a link and
walk into the valley.

> **Status: Phase 1 (world).** Terrain, river, forest, grass and a fully
> animated traveller are in. Quests and UI come in Phase 2. See
> [`docs/PLAN.md`](docs/PLAN.md).

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production bundle
```

Controls: **Click** to capture the mouse, **WASD** move, **Shift** run,
**Space** jump, **R** respawn, **H** debug panel. Touch controls are next.

## What already works

- **Terrain** - a 1 km x 1 km heightfield from seeded value-noise fBm with a
  ridged mountain ring and a river carved through the valley. 257 x 257 samples
  drive both the render mesh and the physics collider.
- **River** - the water surface follows a 10 m fall across the map; the terrain
  flattens into a floodplain and cuts a channel below the waterline. Waves are a
  sum of sines in the vertex shader, bank fade and depth tint are evaluated from
  the meander curve in the fragment shader, and there is a pooled splash system
  for wading.
- **Forest** - pines, broadleaf, shrubs and rocks as one `InstancedMesh` per
  chunk and kind. Transforms are baked once. Trunk colliders stream in only for
  the 3 x 3 chunks around the player.
- **Grass** - a player-following patch of crossed quads with a runtime-generated
  blade texture. Tuft bases are resampled from the terrain each time the patch
  jumps, so grass hugs slopes and disappears below the waterline instead of
  floating. Wind and edge fade run in the vertex shader; nothing uploads a
  matrix per frame.
- **Traveller** - a procedural low-poly character (no GLB, no retargeting) with
  real hip/knee/shoulder/elbow pivots. Walk, run and airborne poses are driven
  by ground speed and vertical velocity, so the stride stays in sync with
  movement. Nine vertex-coloured meshes, 18 draw calls with the shadow pass.
- **Character controller** - kinematic capsule with autostep, slope limits,
  ground snapping, coyote time, jump buffering and exponential acceleration, all
  on a fixed 60 Hz step with render interpolation.
- **Third-person camera** - pointer-lock orbit, spring follow, and a physics
  raycast so the camera never clips into terrain.
- **Shadow camera follows the player**, snapped to shadow texels to avoid
  shimmer while walking.
- **Dynamic props** - 14 Rapier rigid bodies (crates) that tumble and settle.

## Target hardware

| | Desktop (dev) | Mobile (target) |
|---|---|---|
| Device class | Intel HD 4000, 16 GB RAM | Dimensity 6000-series, 8 GB |
| Frame rate | 60 fps | 30 fps, stable pacing |
| Draw calls | < 150 | < 80 |
| Triangles | < 500k | < 120k |

Phase 1 currently renders ~294k triangles in **47 draw calls** at 40-45 fps on
Intel HD 4000 integrated graphics at 1280 x 720. A quality tier that halves
grass and drops shadow resolution is still required to hit the mobile numbers;
that work is scheduled with the touch controls.

## Project layout

```
src/core/      noise, input
src/world/     terrain, river, vegetation, grass
src/gameplay/  player controller, camera rig, procedural character
src/vfx/       pooled splash particles
src/style.css  HUD and loading screen
docs/PLAN.md   full roadmap, budgets and risks
```

## Shipping plan

1. **PWA now** - the browser build is the product; a link is the distribution.
2. **Capacitor later** - the same bundle wraps into an Android app once the
   browser version is fun. Not before.

## Licence

MIT
