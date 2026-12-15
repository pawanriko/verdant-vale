import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// THREAD-PLAN: settlement routes. Local origin is the flattened terrain, +Z faces out.
// Bedrock, upper strata, ground cover, crystal, spring.
const palettes = [
  [0x394943, 0x899581, 0x7ba34b, 0x68ffbc, 0x258e81],
  [0x553831, 0xbc8359, 0xd07527, 0xffc355, 0x38858d],
  [0x211931, 0x655289, 0x9e5bb8, 0xe38aff, 0x4542a0],
  [0x3e556e, 0x95b9cf, 0xe5faff, 0x70edff, 0x377cbc],
  [0x766980, 0xd4bfb3, 0xfff4d7, 0xffdb92, 0x65aec5],
];

// Negative is stone. Subtract the vault, passage and two open skylights before
// meshing so neither the ridge nor its collider ever bridges a carved opening.
function field(x: number, y: number, z: number, phase: number): number {
  const relief = Math.sin(x * .46 + phase) * Math.cos(z * .39 + y * .23)
    + .43 * Math.sin(y * 1.3 + x * .73 + z * .56);
  const shoulder = Math.hypot(x, (z + 2) * 1.06) - 33 + y * .24 + relief * 1.6;
  const summit = Math.max(
    36 - Math.hypot(x + 6, z + 7) * .88,
    29 - Math.hypot(x - 13, z - 1) * .93,
    22 - Math.hypot(x + 15, z - 14) * .73,
  ) + relief * 1.8 + 2 * Math.sin(x * .24 + z * .15 + phase);
  const vault = 15 * (1 - Math.hypot(x / 17, z / 15, Math.max(0, y - 3) / 14));
  const arch = Math.min(z - 10, 3.2 - Math.hypot(x, Math.max(0, y - 3) * .9));
  const shafts = Math.min(y - 9, Math.max(
    2.35 - Math.hypot(x - 9, z + 2), 1.5 - Math.hypot(x - 6, z - 5),
  ));
  return Math.max(shoulder, z - 28 + relief * .35, y - summit,
    vault + relief * .58, arch + relief * .22, shafts);
}

// Surface nets: one vertex per mixed cell, one quad per sign-changing grid edge.
// Leave the bottom open below grade; the existing heightfield is the only floor.
function mountain(index: number, rock: THREE.Color, strata: THREE.Color, cover: THREE.Color) {
  const step = 1.25, width = 65, height = 37;
  const strides = [1, width, width * height];
  const samples = new Float32Array(width * width * height);
  const ids = new Int32Array(samples.length);
  const positions: number[] = [], colors: number[] = [], faces: number[] = [];
  const corners = Array.from({ length: 8 }, (_, i) =>
    (i & 1) + ((i >> 1) & 1) * width + (i >> 2) * width * height);
  const tint = new THREE.Color();
  for (let k = 0; k < width; k++) for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const p = i + width * (j + height * k);
    samples[p] = field(i * step - 40, j * step - 2.5, k * step - 40, index);
  }
  for (let k = 0; k < width - 1; k++) for (let j = 0; j < height - 1; j++) for (let i = 0; i < width - 1; i++) {
    const p = i + width * (j + height * k);
    const solid = samples[p] < 0;
    if (corners.every(offset => (samples[p + offset] < 0) === solid)) continue;
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (let axis = 0; axis < 3; axis++) {
      for (let c = 0; c < 8; c++) {
        if (c & (1 << axis)) continue;
        const a = samples[p + corners[c]], b = samples[p + corners[c] + strides[axis]];
        if ((a < 0) === (b < 0)) continue;
        const t = a / (a - b);
        sx += axis === 0 ? t : c & 1;
        sy += axis === 1 ? t : (c >> 1) & 1;
        sz += axis === 2 ? t : c >> 2;
        count++;
      }
    }
    const x = (i + sx / count) * step - 40;
    const y = (j + sy / count) * step - 2.5;
    const z = (k + sz / count) * step - 40;
    const id = ids[p] = positions.length / 3;
    positions.push(x, y, z);
    const band = Math.sin(y * 1.9 + x * .23 + Math.sin(z * .6));
    const outside = y > 18 || Math.hypot(x, z) > 19 && (Math.abs(x) > 5 || z < 0 || z > 27);
    tint.copy(rock).lerp(strata, (outside ? .54 : .22) + band * .17);
    if (outside && samples[p + width] - samples[p] > .65) {
      tint.lerp(cover, .72 + band * .22);
    }
    colors.push(tint.r, tint.g, tint.b);
    for (let axis = 0; axis < 3; axis++) {
      if ((samples[p + strides[axis]] < 0) === solid || (!j && axis !== 1)) continue;
      const u = strides[(axis + (solid ? 1 : 2)) % 3];
      const v = strides[(axis + (solid ? 2 : 1)) % 3];
      faces.push(id, ids[p - u], ids[p - u - v], id, ids[p - u - v], ids[p - v]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.Uint32BufferAttribute(faces, 1));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildCave(scene: THREE.Scene, world: RAPIER.World, index: number, center: THREE.Vector3): void {
  const [rock, strata, cover, gem, lake] = (palettes[index] ?? palettes[0]).map(hex => new THREE.Color(hex));
  const group = new THREE.Group();
  group.name = `Cavern ${index}`;
  group.position.copy(center);
  const shell = mountain(index, rock, strata, cover);
  const cliff = new THREE.Mesh(shell, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }));
  cliff.castShadow = cliff.receiveShadow = true;
  group.add(cliff);
  world.createCollider(RAPIER.ColliderDesc.trimesh(
    shell.getAttribute('position').array as Float32Array, shell.getIndex()!.array as Uint32Array,
  ).setTranslation(center.x, center.y, center.z));

  let seed = 9017 + index;
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  const opaque: THREE.BufferGeometry[] = [], luminous: THREE.BufferGeometry[] = [];
  function part(batch: THREE.BufferGeometry[], shape: THREE.BufferGeometry, color: THREE.Color,
    x: number, y: number, z: number) {
    const data = shape.index ? shape.toNonIndexed() : shape;
    data.deleteAttribute('uv');
    data.translate(x, y, z);
    const rgb = new Float32Array(data.getAttribute('position').count * 3);
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
    data.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    batch.push(data);
  }
  function cluster(x: number, z: number, size: number) {
    for (let n = 0; n < 6; n++) {
      const angle = n * 2.4;
      const h = size * (n ? .22 + random() * .52 : 1);
      const r = h * .14;
      const prism = new THREE.LatheGeometry([
        new THREE.Vector2(r, -.18), new THREE.Vector2(r * .83, h * .73), new THREE.Vector2(0, h),
      ], 6);
      prism.rotateZ(n ? .18 + random() * .55 : .09).translate(n ? -size * .13 : 0, 0, 0).rotateY(angle);
      part(luminous, prism, gem.clone().lerp(new THREE.Color(0xffffff), random() * .45), x, 0, z);
    }
    if (size >= 2) world.createCollider(RAPIER.ColliderDesc.cylinder(size * .42, size * .2)
      .setTranslation(center.x + x, center.y + size * .42, center.z + z));
  }
  for (const side of [-1, 1]) {
    cluster(side * 5, 29, 3.6);
    cluster(side * 2.85, 22, 1.6);
    cluster(side * 3.3, -9.6, 4.8);
    for (let n = 0; n < 12; n++) {
      const x = side * (6 + random() * 13);
      const h = (21 - Math.abs(x)) * (.24 + random() * .43);
      const pillar = new THREE.CylinderGeometry(1.2, 2.45, h, 6).rotateZ(side * .13);
      part(opaque, pillar, rock.clone().lerp(strata, random()), x, h * .45, 27);
      world.createCollider(RAPIER.ColliderDesc.cylinder(h * .46, 1.85)
        .setTranslation(center.x + x, center.y + h * .46, center.z + 27));
    }
  }
  for (let n = 0; n < 20; n++) {
    const a = n * Math.PI / 10;
    const x = 14.7 * Math.sin(a), z = 12.8 * Math.cos(a);
    if (Math.abs(x) < 2) continue;
    cluster(x, z, 1.3 + random() * 4);
    const h = 2 + random() * 4;
    part(opaque, new THREE.ConeGeometry(.9, h, 6).rotateX(Math.PI), rock, x, 10, z);
  }

  // Flush sanctuary inlays keep the mission point and its approach clear.
  for (const radius of [1.9, 2.2, 2.8]) {
    part(luminous, new THREE.RingGeometry(radius, radius + .07, 36).rotateX(-Math.PI / 2), gem, 0, .055, -8);
  }
  for (let z = -4; z <= 30; z += 2) {
    for (const side of [-1, 1]) {
      part(luminous, new THREE.OctahedronGeometry(.13).scale(1, .4, 2), gem, side * 1.65, .06, z);
    }
  }
  // Shallow spring with concentric mineral shelves under the two skylights.
  const shore = Array.from({ length: 48 }, (_, i) => 1 + .06 * Math.sin(i * .65) + .09 * random());
  for (const [n, scale] of [1, .965, .88, .7, .38].entries()) {
    const disk = new THREE.CircleGeometry(1, shore.length).rotateX(-Math.PI / 2);
    const vertices = disk.getAttribute('position');
    for (let i = 1; i < vertices.count; i++) {
      const r = scale * shore[(i - 1) % shore.length];
      vertices.setXYZ(i, vertices.getX(i) * 5.25 * r, 0, vertices.getZ(i) * 6.8 * r);
    }
    part(luminous, disk, lake.clone().lerp(gem, n ? .31 - n * .07 : .67), 9, .065 + n * .008, 0);
  }
  const beams: THREE.BufferGeometry[] = [];
  for (const [x, z, radius] of [[9, -2, 2.35], [6, 5, 1.5]]) {
    const beam = new THREE.CylinderGeometry(radius * .7, radius * 1.4, 20, 16, 1, true);
    beams.push(beam.translate(x, 10, z));
    for (let n = 0; n < 42; n++) {
      part(luminous, new THREE.OctahedronGeometry(.018 + random() * .04), gem,
        x + (random() - .5) * radius * 2, random() * 13, z + (random() - .5) * radius * 2);
    }
  }
  group.add(new THREE.Mesh(mergeGeometries(beams), new THREE.MeshBasicMaterial({
    color: gem, transparent: true, opacity: .095, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  group.add(new THREE.Mesh(mergeGeometries(opaque), new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true,
  })));
  group.add(new THREE.Mesh(mergeGeometries(luminous), new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, emissive: gem, emissiveIntensity: index === 2 ? .48 : .2,
  })));
  scene.add(group);
}
