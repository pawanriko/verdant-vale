# Verdant Vale final evidence

Date: 2026-12-14

## Build
- `npm test`: 10/10 passed (5 player, 2 save, 3 terrain/grass).
- `npm run build`: passed. Vite warns that the single JS chunk is larger than
  500 kB; production output was 4,991.44 kB minified / about 1.84 MB gzip.
- Preview server used for browser checks; production build was exercised, not
  only the dev server.

## Browser gates
- Phase 0/1: walking, running, jumping, glide, flap, exhaustion, landing and
  recharge verified. No console errors in the checked pages.
- Phase 2: flowers, birds, pollen, waterfall, warm changing light, terrain LOD
  and world-anchored grass rendered. Typical observed views: 51–65 calls and
  roughly 75k–109k triangles on the development laptop.
- Phase 3: three-light lantern prerequisite, real-input seed-spirit escort,
  locked Cloud Garden rejection, bell unlock, suspended-star completion and
  cape unlocks verified. Reload retained tasks, lights and selected cape.
- Phase 4: settings dialog paused gameplay, selected dusk and later amber,
  toggled Low quality and mute, closed correctly and resumed. Audio context
  reached `running` after a real settings-button gesture.
- Mobile emulation (390×844, touch, DPR 2): joystick drag reached 4.4 m/s;
  camera drag worked; the actual Jump/Flight button tap made the player
  airborne (`fall`, vertical speed about 2.53 m/s at sample time). Landscape
  resize to 844×390 preserved canvas and minimap. No console/page/request
  errors were reported by the mobile QA script.

## Residual risks
- No actual Dimensity/phone hardware test was performed; emulator results do
  not prove phone FPS.
- Headless mobile samples recorded 0 frame-stat samples (hidden-page samples
  are deliberately excluded), so mobile frame time remains unmeasured.
- Audio was checked for context/state and controls, not listened to or
  loudness-metered on user hardware.
- The bundle-size warning remains. Splitting Rapier/Three.js is possible but
  was not prioritized over a coherent playable build.
