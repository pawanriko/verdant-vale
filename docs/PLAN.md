# Verdant Vale — master plan

Browser-first open world, shipped as a PWA, wrapped as an Android app later.
This file is the source of truth for scope. Anything not on this page is not
being built.

## 1. Decisions (locked)

| Question | Decision | Why |
|---|---|---|
| Engine | Three.js + Rapier + TS + Vite | Existing stack, link-shareable, physics is industry-grade |
| Distribution | PWA first, Capacitor later | A link beats an install for reach and portfolio |
| Art style | Stylised-realistic, vertex colours, no texture files | Looks good on weak GPUs, tiny download |
| World size | 1 km × 1 km first | Density beats size; walking it takes 10–15 minutes |
| Save | localStorage, versioned schema | No backend needed for v1 |
| Mobile | Designed in from Phase 1, not bolted on | Touch input changes camera/control code |

**Non-goals for v1:** multiplayer, vehicles, swimming, day/night cycle,
2 km map, accounts, leaderboards, cloud save.

## 2. Hard budgets

| Item | Desktop | Mobile (Dimensity 6000-class) |
|---|---|---|
| Frame rate | 60 fps | 30 fps locked, stable frame pacing |
| Draw calls | < 150 | < 80 |
| Triangles / frame | < 500k | < 120k |
| Shadow map | 2048 px, 48 m radius | blob/contact shadow only |
| Draw distance | 400 m + fog | 120–150 m + fog |
| Active particles | 3000 pooled | 1200 pooled |
| Download | — | initial < 8 MB, full world < 60 MB |
| Physics bodies | < 100 dynamic | < 40 dynamic |

Quality gate at the end of every phase: **root mean frame time stable, no
sustained drops below the budget on the dev laptop (Intel HD 4000)**. If the dev
laptop holds 30 fps, a Dimensity 6000 phone will.

## 3. Phases

### Phase 0 — Prototype (done)
Heightfield terrain with vertex colours, Rapier heightfield collider, kinematic
character controller (autostep, slopes, coyote time, jump buffer), third-person
camera with collision, shadow follow, debug panel, startup collider probe.

Exit criteria: climb a ridge, see the valley, camera never clips, 60 fps on the
dev laptop at 720p.

### Phase 1 — World
- River water plane with scrolling normals/wave shader + splash particles
- Instanced vegetation: pines, broadleaf, shrubs, rocks (fixed transforms per
  chunk, no per-frame matrix updates)
- Grass: instanced cross-planes inside a player-following ring, distance fade in
  the shader
- Sky/fog colour match, sun position, palette lock
- Tree colliders streamed per active chunk (not 5 000 static colliders)
- Animation state machine: idle / walk / run / jump / fall / land, stride-synced
- Touch controls: twin-stick abstraction behind the same input interface

### Phase 2 — Game (MVP, shareable)
One tight 10-minute loop, not ten generic tasks:

> Camp spawn → NPC quest → cross the river (water physics) → climb the ridge
> (slope limits) → collect herbs → return → reward + valley reveal (photo mode)

Plus: quest marker + distance, minimap, full map (M), HUD (health/stamina,
objective, compass), save/load.

### Phase 3 — Polish
Sound (wind, river, birds, footsteps by surface), day cycle, VFX pass (dust,
leaves, splash, footstep puffs), graphics presets, adaptive resolution, photo
mode, loading screen with real progress.

### Phase 4 — Grow
Second biome (snow ridge / desert coast), swim, vehicle, 2 km map with chunk
LOD, cloud save, leaderboard. Add only after Phase 2 ships.

## 4. Technical rules

1. **Fixed 60 Hz physics, interpolated rendering.** Never step physics with the
   render delta.
2. **One sampling grid, two resolutions.** Visual mesh can be coarser than the
   collision heightfield, never the other way round.
3. **Instancing or nothing.** Thousands of trees are a handful of draw calls, not
   thousands of objects.
4. **No per-frame instance matrix rewrites.** Bake transforms; animate in the
   vertex shader.
5. **Fog colour = horizon colour.** Same constant, one source.
6. **Shadow camera follows the player and snaps to texels.**
7. **Camera collision is mandatory**, via physics raycast.
8. **Everything tunable lives in one config object**, so a "Low" preset is data,
   not a code change.
9. **Probe the world at startup.** Raycasts vs mesh height, physics body counts,
   draw call count — log them, fail loudly.
10. **Ship a link every phase.** If it cannot be shared, it is not done.

## 5. Risks

| Risk | Mitigation |
|---|---|
| Big empty map | 1 km first; a point of interest every 80–120 m |
| Frame time collapses | Budgets above, measured every phase, adaptive resolution |
| Animation feels cheap | Stride-sync, footstep events, crossfade tuning, turn-in-place |
| Content is boring | Build the 10-minute loop before adding systems |
| Scope creep | The non-goals list is law until Phase 2 ships |
| Mobile breaks late | Touch from Phase 1, test at 30 fps target from day one |

## 6. Cut order when time is short

multiplayer → vehicle → swim → day cycle → 2 km map → photo mode

**Never cut:** movement feel, quest marker, save system.
