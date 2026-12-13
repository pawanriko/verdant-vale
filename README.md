# Verdant Vale

A browser open-world exploration game â€” procedural terrain, a real physics
character controller, and a stylised-realistic palette. Built with Three.js +
Rapier + TypeScript. No installs, no downloads beyond the page: open a link and
walk into the valley.

> **Status: Phase 0 (prototype).** Terrain + character controller + camera are
> in. Vegetation, river water, quests and UI come in Phase 1â€“2. See
> [`docs/PLAN.md`](docs/PLAN.md).

![Prototype screenshot](docs/media/phase0.jpg)

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production bundle
```

Controls: **Click** to capture the mouse, **WASD** move, **Shift** run,
**Space** jump, **R** respawn, **H** debug panel.

## What already works (Phase 0)

- **Terrain** â€” a 1 km Ã— 1 km heightfield from seeded value-noise fBm with a
  ridged mountain ring and a meandering river channel carved through the valley.
  257 Ã— 257 samples drive both the render mesh and the physics collider.
- **Vertex-colour palette** â€” sand, grass, forest, rock and snow blended by
  height and slope, with per-vertex variation. No texture files, so the whole
  world is a few hundred kilobytes.
- **Rapier heightfield collider** â€” a startup probe raycasts five points and
  compares the hit height with the mesh height, so a transposed or mis-scaled
  collider fails loudly instead of letting you walk on a mirrored world.
- **Character controller** â€” kinematic capsule with autostep, slope limits,
  ground snapping, coyote time, jump buffering and exponential acceleration, all
  on a fixed 60 Hz step with render interpolation.
- **Third-person camera** â€” pointer-lock orbit, spring follow, and a physics
  raycast so the camera never clips into terrain.
- **Shadow camera follows the player**, snapped to shadow texels to avoid
  shimmer while walking.
- **Dynamic props** â€” 14 Rapier rigid bodies (crates) that tumble and settle.

## Target hardware

| | Desktop (dev) | Mobile (target) |
|---|---|---|
| Device class | Intel HD 4000, 16 GB RAM | Dimensity 6000-series, 8 GB |
| Frame rate | 60 fps | 30 fps, stable pacing |
| Draw calls | < 150 | < 80 |
| Triangles | < 500k | < 120k |

Phase 0 currently renders ~133k triangles in **6 draw calls** at 57â€“60 fps on
Intel HD 4000 integrated graphics at 1280 Ã— 720.

## Project layout

```
src/core/      noise, input, (loop lives in main.ts)
src/world/     terrain generation, mesh + collider
src/gameplay/  player controller, camera rig
src/style.css  HUD and loading screen
docs/PLAN.md   full roadmap, budgets and risks
```

## Shipping plan

1. **PWA now** â€” the browser build is the product; a link is the distribution.
2. **Capacitor later** â€” the same bundle wraps into an Android app once the
   browser version is fun. Not before.

## Licence

MIT
