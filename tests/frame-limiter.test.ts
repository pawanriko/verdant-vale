import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameLimiter } from '../src/core/frame-limiter.ts';

function simulate(limit: number, tickMs: number, seconds: number, jitterAltMs = 0): number {
  const limiter = new FrameLimiter(limit);
  const ticks = Math.round(seconds * 1000 / tickMs);
  let renders = 0;
  for (let i = 0; i < ticks; i++) {
    const dt = jitterAltMs > 0 && i % 2 === 0 ? tickMs - jitterAltMs : tickMs + (jitterAltMs > 0 ? jitterAltMs : 0);
    if (limiter.shouldRender(dt)) renders++;
  }
  return renders;
}

test('90 FPS limit on a 120 Hz panel averages 90 (not vsync-quantised 60)', () => {
  const renders = simulate(90, 1000 / 120, 12);
  assert.ok(Math.abs(renders - 90 * 12) <= 2, `renders=${renders}`);
});

test('60/120/144 limits track their targets on a 120 Hz tick grid', () => {
  assert.ok(Math.abs(simulate(60, 1000 / 120, 12) - 720) <= 2);
  assert.ok(Math.abs(simulate(120, 1000 / 120, 12) - 1440) <= 2);
  // 144 requested on a 120 Hz panel: renders every tick (panel cap), never above.
  assert.ok(Math.abs(simulate(144, 1000 / 120, 12) - 1440) <= 2);
});

test('limits hold under alternating frame jitter', () => {
  const renders = simulate(120, 1000 / 120, 12, 1.4);
  assert.ok(Math.abs(renders - 1440) <= 3, `renders=${renders}`);
});

test('every panel/limit ratio averages the requested rate (panel-capped above)', () => {
  // Regression: the old half-interval credit cap under-rendered 120@144 Hz
  // to 108 and 144@165 Hz to 132. The deadline grid must average exactly
  // min(limit, panel) for all combinations, within one frame over 20 s.
  for (const panel of [60, 90, 120, 144, 165, 240]) {
    for (const limit of [30, 60, 90, 120, 144, 165, 240]) {
      const renders = simulate(limit, 1000 / panel, 20);
      const want = Math.min(limit, panel) * 20;
      assert.ok(Math.abs(renders - want) <= 2, `limit=${limit} panel=${panel} renders=${renders} want=${want}`);
    }
  }
});

test('reported problem ratios hold under jitter', () => {
  for (const [limit, panel] of [[120, 144], [144, 165], [90, 120], [144, 240]] as const) {
    const renders = simulate(limit, 1000 / panel, 20, 1.2);
    const want = Math.min(limit, panel) * 20;
    assert.ok(Math.abs(renders - want) <= 3, `limit=${limit} panel=${panel} renders=${renders} want=${want}`);
  }
});

test('unlimited renders every tick; a long stall cannot burst catch-up frames', () => {
  const unlimited = new FrameLimiter(0);
  assert.equal([1, 1, 1].every(() => unlimited.shouldRender(8.3)), true);
  const limited = new FrameLimiter(120);
  assert.equal(limited.shouldRender(5000), true);
  // After a 5 s stall the backlog is dropped: the next small tick must not
  // render immediately (no catch-up burst).
  assert.equal(limited.shouldRender(1), false);
  limited.setLimit(0);
  assert.equal(limited.shouldRender(1), true);
  limited.setLimit(60);
  assert.equal(limited.shouldRender(1), false);
});
