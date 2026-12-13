import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeProgress } from '../src/core/save.ts';
test('corrupt or future save falls back without throwing', () => {
  for (const raw of [null, '{', 'null', '[]', '{"version":2}']) {
    assert.deepEqual(decodeProgress(raw), { version: 1, lights: [], tasks: [], cape: 'fern' });
  }
});
test('save validates sequence, deduplicates lights and checks cosmetic unlock', () => {
  assert.deepEqual(decodeProgress(JSON.stringify({ version: 1, lights: ['light-0', 'light-0', 'bad', 5], tasks: ['star'], cape: 'dusk' })),
    { version: 1, lights: ['light-0'], tasks: [], cape: 'fern' });
  const valid = { version: 1, lights: ['light-1'], tasks: ['lantern', 'spirit'], cape: 'amber' };
  assert.deepEqual(decodeProgress(JSON.stringify(valid)), valid);
});
