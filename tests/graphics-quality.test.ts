import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRAPHICS_TIERS, anisotropyFor, graphicsTier, pixelRatioFor, shadowMapSizeFor,
} from '../src/core/graphics-quality.ts';

test('tiers spend monotonically more GPU budget as quality rises', () => {
  const order = ['economy', 'balanced', 'high', 'ultra'] as const;
  for (let i = 1; i < order.length; i++) {
    const prev = GRAPHICS_TIERS[order[i - 1]];
    const next = GRAPHICS_TIERS[order[i]];
    assert.ok(next.shadowMapSize >= prev.shadowMapSize);
    assert.ok(next.shadowExtent >= prev.shadowExtent);
    assert.ok(next.pixelRatioCap >= prev.pixelRatioCap);
    assert.ok(next.fogScale >= prev.fogScale);
    assert.ok(next.anisotropy >= prev.anisotropy);
  }
  // Mobile floor: no soft shadows or bloom allocation on the low tiers.
  assert.equal(GRAPHICS_TIERS.economy.softShadows, false);
  assert.equal(GRAPHICS_TIERS.balanced.bloomScale, 0);
  assert.equal(GRAPHICS_TIERS.high.softShadows, true);
});

test('shadow map size clamps to device texture limits', () => {
  assert.equal(shadowMapSizeFor('ultra', 16384), 4096);
  assert.equal(shadowMapSizeFor('ultra', 2048), 2048);
  assert.equal(shadowMapSizeFor('high', 1024), 1024);
  assert.equal(shadowMapSizeFor('balanced', 16384), 1024);
  assert.equal(shadowMapSizeFor('ultra', Number.NaN), 2048);
});

test('anisotropy clamps to the device maximum', () => {
  assert.equal(anisotropyFor('ultra', 16), 16);
  assert.equal(anisotropyFor('ultra', 8), 8);
  assert.equal(anisotropyFor('high', 4), 4);
  assert.equal(anisotropyFor('economy', 16), 2);
  assert.equal(anisotropyFor('high', 0), 1);
});

test('pixel ratio respects tier cap, render scale and adaptive floor', () => {
  assert.equal(pixelRatioFor('balanced', 3, 1, 1), 1);
  assert.equal(pixelRatioFor('high', 3, 1, 1), 1.5);
  assert.equal(pixelRatioFor('ultra', 3, 1.25, 1), 2.25);
  assert.equal(pixelRatioFor('economy', 2, 0.85, 1), 0.75 * 0.85);
  assert.equal(pixelRatioFor('high', 1, 0.6, 0.55), 0.5);
  assert.equal(pixelRatioFor('high', Number.NaN, Number.NaN, Number.NaN), 1);
});

test('unknown quality falls back to the high tier', () => {
  assert.equal(graphicsTier('bogus' as never), GRAPHICS_TIERS.high);
});
