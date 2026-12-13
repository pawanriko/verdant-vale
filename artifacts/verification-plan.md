# Browser gates

Use one fresh page per gate so stale hot-reload errors are not confused with
the shipped state. Save screenshots under artifacts/screenshots.

## Flight
- W/Shift travel, release deceleration, slope contact.
- Ground Space jumps; holding in air changes to glide; release/new press
  flaps and consumes energy. Exhaustion descends; landing/rest recharges.
- Orbit camera: front/side cape silhouette and near-terrain collision.
- Blur releases input. Touch joystick + look + held flight work concurrently.
- Bounds cannot send the player off the heightfield.
- Console has no uncaught errors or shader failures; production build passes.

## World life
- Ground and aerial river/waterfall views; no visible terrain LOD cracks.
- LOD changes render complexity while near-ground collision stays aligned.
- Bird/particle motion; flowers rooted on dry ground; light mood changes.

## Loop
- Collect a light, refill cape, increment total once.
- Locked shrine feedback; complete each prerequisite and see actual unlock.
- Guide spirit home and ring ridge bell; complete star route.
- Reload retains lights/tasks/cosmetics; malformed/blocked storage is handled.

## Polish
- Sound begins only after user interaction; mute and volume apply immediately.
- Select unlocked cosmetic, reload and retain it.
- Settings and minimap readable at desktop and narrow mobile widths.
- Capture each area, inspect console, build, measure grounded/flight frame times.
- Report observed device results separately from performance targets.
