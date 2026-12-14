import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Atmosphere } from '../src/world/atmosphere.ts';

function driftOf(atmosphere: Atmosphere): THREE.Vector2 {
  const material = (atmosphere as unknown as { material: THREE.ShaderMaterial }).material;
  return material.uniforms.uWind.value as THREE.Vector2;
}

test('cloud drift integrates wind over dt, independent of absolute time', () => {
  const scene = new THREE.Scene();
  const atmosphere = new Atmosphere(scene);
  const player = new THREE.Vector3();
  // Eight frame steps (dt=0.25s, the loop's own cap) at 0.5 m/s, starting
  // at absolute t=600s: drift must be exactly 1.0 m. (Regression: the shader
  // once multiplied the integrated drift by absolute time, teleporting
  // clouds as sessions aged.)
  for (let i = 0; i < 8; i++) atmosphere.update(600 + i * 0.25, player, 0.5, 0, 0.25);
  const drift = driftOf(atmosphere);
  assert.ok(Math.abs(drift.x - 1) < 1e-9, `drift.x=${drift.x}`);
  assert.equal(drift.y, 0);
  atmosphere.dispose();
});

test('cloud drift wraps modulo the 340 m field', () => {
  const scene = new THREE.Scene();
  const atmosphere = new Atmosphere(scene);
  const player = new THREE.Vector3();
  for (let i = 0; i < 1360; i++) atmosphere.update(1000 + i * 0.25, player, 1, 0, 0.25);
  const drift = driftOf(atmosphere);
  assert.ok(Math.abs(drift.x) < 1e-9, `drift.x=${drift.x} after full wrap`);
  atmosphere.dispose();
});
