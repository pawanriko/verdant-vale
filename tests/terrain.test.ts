import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Terrain } from '../src/world/terrain.ts';
import { GrassField } from '../src/world/grass.ts';

function triangles(terrain: Terrain): number {
  return terrain.mesh.children.reduce((total, child) =>
    total + (child as THREE.Mesh).geometry.index!.count / 3, 0);
}

test('near chunk samples, normals and palette agree across seams; skirts extend below ground', () => {
  const terrain = new Terrain();
  terrain.update(new THREE.Vector3(0, 0, 0));
  assert.equal(terrain.mesh.children.length, 16);
  const seen = new Map<string, number[]>();
  for (const object of terrain.mesh.children) {
    const mesh = object as THREE.Mesh;
    const positions = mesh.geometry.getAttribute('position');
    const normals = mesh.geometry.getAttribute('normal');
    const colors = mesh.geometry.getAttribute('color');
    let skirts = 0;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
      const ix = Math.round((x + terrain.size / 2) / terrain.cellSize);
      const iz = Math.round((z + terrain.size / 2) / terrain.cellSize);
      const height = terrain.heights[iz * (terrain.resolution + 1) + ix];
      if (Math.abs(y - height) > 0.0001) { assert.ok(y < height); skirts++; continue; }
      const values = [y, normals.getX(i), normals.getY(i), normals.getZ(i),
        colors.getX(i), colors.getY(i), colors.getZ(i)];
      const key = `${x},${z}`;
      if (seen.has(key)) assert.deepEqual(values, seen.get(key));
      seen.set(key, values);
    }
    assert.ok(skirts > 0);
    if (['terrain-64-64', 'terrain-128-64', 'terrain-64-128', 'terrain-128-128'].includes(mesh.name)) {
      assert.equal(positions.count, 65 * 65 + 64 * 4);
    }
  }
});

test('LOD cuts triangles without mutating collider samples; supports non-divisible resolution', () => {
  const terrain = new Terrain();
  const original = terrain.heights.slice();
  let worstLow = 0, worstHigh = 0;
  for (const x of [-490, -250, 0, 250, 490]) for (const z of [-490, -250, 0, 250, 490]) {
    terrain.update(new THREE.Vector3(x, 0, z));
    terrain.setQuality('high');
    worstHigh = Math.max(worstHigh, triangles(terrain));
    terrain.setQuality('low');
    worstLow = Math.max(worstLow, triangles(terrain));
  }
  assert.deepEqual(terrain.heights, original);
  assert.equal(terrain.colliderDesc().shape.heights.length, 257 * 257);
  assert.ok(worstLow < 45000);
  assert.ok(worstHigh < 50000);
  console.log(`Terrain all-chunk triangles: before 131072, low max ${worstLow}, high max ${worstHigh}`);
  const odd = new Terrain({ resolution: 30 });
  odd.update(new THREE.Vector3(0, 0, 0));
  assert.ok(triangles(odd) > 0);
  for (const child of odd.mesh.children) {
    const geometry = (child as THREE.Mesh).geometry;
    for (const index of geometry.index!.array) assert.ok(index < geometry.getAttribute('position').count);
  }
});

test('grass stays world-anchored and rooted across cell crossings; compact instancing respects budget', () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const context = {
    clearRect() {}, beginPath() {}, moveTo() {}, quadraticCurveTo() {}, lineTo() {},
    closePath() {}, fill() {}, createLinearGradient() { return { addColorStop() {} }; },
    fillStyle: '',
  };
  Object.defineProperty(globalThis, 'document', { configurable: true,
    value: { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } });
  try {
    const terrain = new Terrain();
    const grass = new GrassField(terrain, { tufts: 22000, quality: 'low' });
    const fog = new THREE.Fog('#ffffff', 190, 820);
    const spawn = terrain.findSpawn();
    grass.update(0, spawn, fog);
    const geometry = grass.mesh.geometry as THREE.InstancedBufferGeometry;
    assert.equal(geometry.getAttribute('position').count, 12);
    assert.ok(geometry.instanceCount * 4 <= 14000);
    const collect = () => {
      const roots = geometry.getAttribute('root');
      const shapes = geometry.getAttribute('shape');
      const result = new Map<string, number[]>();
      for (let i = 0; i < roots.count; i++) {
        const x = roots.getX(i), y = roots.getY(i), z = roots.getZ(i);
        if (y < -9000) continue;
        assert.ok(Math.abs(y - terrain.heightAt(x, z)) < 0.0001);
        result.set(`${x},${z}`, [y, shapes.getX(i), shapes.getY(i), shapes.getZ(i), shapes.getW(i)]);
      }
      return result;
    };
    const before = collect();
    // Simulate rendered frames clearing pending partial ranges before the move.
    geometry.getAttribute('root').clearUpdateRanges();
    geometry.getAttribute('shape').clearUpdateRanges();
    grass.update(1, spawn.clone().add(new THREE.Vector3(2, 0, 2)), fog);
    const after = collect();
    let shared = 0;
    for (const [key, values] of after) if (before.has(key)) {
      assert.deepEqual(values, before.get(key)); shared++;
    }
    assert.ok(shared > before.size * 0.8);
    const root = geometry.getAttribute('root') as THREE.InstancedBufferAttribute;
    // A small move must stream only the entering column/row, not the whole
    // buffer: partial update ranges stay a few KB, not ~222 KB at high quality.
    const rangeBytes = root.updateRanges.reduce((sum, range) => sum + range.count * 4, 0);
    assert.ok(rangeBytes > 0 && rangeBytes < 30000, `partial upload bytes=${rangeBytes}`);
    const version = root.version;
    grass.mesh.visible = false;
    grass.update(2, spawn.clone().add(new THREE.Vector3(2, 0, 2)), fog);
    assert.equal(root.version, version);
    assert.equal(grass.mesh.visible, false);
    assert.deepEqual(grass.mesh.position.toArray(), [0, 0, 0]);
    console.log(`Grass triangles: before 88000, low ${geometry.instanceCount * 4}; upload ${geometry.instanceCount * 7 * 4} bytes vs 3168000`);
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
