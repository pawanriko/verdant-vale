# Optional stronger-model review prompt

Use this if a measured frame-time bottleneck remains after the staged build:

> Review D:\projects\verdant-vale as an independent Three.js performance engineer.
> Read docs/PLAN.md and artifacts/game-progress.md before editing. This is an
> original peaceful cape-flight exploration game: preserve visual density,
> painterly colour, flight feel and all progression. No paid assets or API keys.
> Repos on D:, caches and tools on E:. Keep GitHub private.
>
> Profile the actual game at 1280x720; separate main-thread physics/grass updates
> from GPU overdraw/shadows. Report median and p95 frame time, draw calls,
> triangles and shader errors for grounded walking and cloud flight. Identify
> the biggest measured cost, implement one focused improvement, repeat the
> same route and compare. Check terrain LOD cracks and collision alignment,
> grass relocation/upload spikes, transparent cloud overdraw, and shadow cost.
> Do not infer Dimensity 6000 performance from Intel HD 4000 measurements.
> Target 60 FPS laptop / 30 FPS phone, preserving the scene's appearance.
> Run production build and browser checks. Summarize evidence, not guesses.
