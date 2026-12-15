import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Column, roof, trim, paving, shrine light.
const palettes = [
  [0x803d2c, 0x20574e, 0xe9b763, 0xb8b39a, 0x80ffbf],
  [0xd59758, 0xb96128, 0xffcc64, 0xe8c591, 0xffaf38],
  [0x363545, 0x202034, 0x988797, 0x686777, 0xcc78ff],
  [0x573d32, 0x385363, 0xc2ecff, 0x92abbc, 0x64ebff],
  [0xfff9ed, 0xdbe8fa, 0xf0bd63, 0xededff, 0x85eaff],
];

/** Local y=0 is the walkable floor, with the entrance on the south (+Z) side. */
function site(scene: THREE.Scene, world: RAPIER.World, base: THREE.Vector3, rise: number) {
  const root = new THREE.Group();
  root.position.copy(base).y += rise;
  scene.add(root);
  const parts: THREE.BufferGeometry[] = [];
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true });
  function add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g.translate(x, y, z));
  }
  function flush() {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    parts.length = 0;
    return mesh;
  }
  function collider(x: number, y: number, z: number, w: number, h: number, d: number, pitch = 0, roll = 0) {
    const p = root.position;
    world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
      .setTranslation(p.x + x, p.y + y, p.z + z)
      .setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, roll))));
  }
  function box(c: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, solid = false) {
    add(new THREE.BoxGeometry(w, h, d).rotateZ(roll), c, x, y, z);
    if (solid) collider(x, y, z, w, h, d, 0, roll);
  }
  function taper(c: number, x: number, y: number, z: number, bottom: number, top: number, h: number, sides = 12) {
    const scale = sides === 4 ? Math.SQRT2 : 1;
    const shape = new THREE.CylinderGeometry(top * scale, bottom * scale, h, sides);
    if (sides === 4) shape.rotateY(Math.PI / 4);
    add(shape, c, x, y, z);
  }
  function stairs(c: number, front: number, width: number, suspended = false) {
    const count = Math.round(rise / 0.2);
    const run = count * 0.55;
    for (let i = 0; i < count; i++) {
      const thickness = suspended ? 0.2 : rise - i * 0.2;
      box(c, 0, -thickness / 2 - i * 0.2, front + (i + 0.5) * 0.55, width, thickness, 0.55);
    }
    // Align the ramp's upper face with the tread edges, including both landings.
    const a = Math.atan2(rise, run);
    collider(0, -rise / 2 - 0.1 * Math.cos(a), front + run / 2 - 0.1 * Math.sin(a),
      width, 0.2, Math.hypot(run, rise), a);
  }
  return { root, add, box, taper, collider, stairs, flush };
}

export function buildHeritage(
  scene: THREE.Scene, world: RAPIER.World, index: number, temple: THREE.Vector3, house: THREE.Vector3,
): (t: number, focus: THREE.Vector3) => void {
  const [post, roof, gold, stone, light] = palettes[index];
  const floating = index === 4;
  const hall = site(scene, world, temple, floating ? 4.8 : 2.4);
  const { add, box, taper, collider } = hall;
  box(stone, 0, -0.3, 0, 24, 0.6, 24, 0, true);
  box(gold, 0, -0.61, 0, 23.8, 0.14, 23.8);
  if (floating) {
    taper(post, 0, -1.35, 0, 7, 11.7, 1.4, 4);
    taper(gold, 0, -2.52, 0, 0, 7, 1, 4);
    collider(0, -1.32, 0, 18, 1.45, 18);
  } else {
    box(roof, 0, -1.6, 0, 23.4, 2, 23.4, 0, true);
  }
  hall.stairs(stone, 12, 7, floating);
  const height = index === 2 ? 13 : 9;
  const signs = [-1, 1];
  for (const s of signs) {
    box(gold, s * 2, 0.012, 3, 0.1, 0.025, 18);
    box(post, 0, height, s * 9, 20, 0.8, 1.4);
    box(post, s * 9, height, 0, 1.4, 0.8, 20);
    for (const x of [-9, -3, 3, 9]) column(x, s * 9);
    for (const z of [-3, 3]) column(s * 9, z);
    // Suspended bronze bells with flared lips and visible clappers.
    for (const z of [-9, 9]) {
      const x = s * 6;
      taper(gold, x, height - 1.2, z, 0.06, 0.06, 2);
      taper(gold, x, height - 2.5, z, 0.63, 0.31, 1.1);
      taper(gold, x, height - 3.12, z, 0.81, 0.61, 0.18);
      add(new THREE.SphereGeometry(0.19, 8, 6), post, x, height - 3.3, z);
    }
    // Paired hooded guardians, hands folded around a votive jewel.
    const x = s * 5.6;
    box(stone, x, 0.5, 10.7, 2.2, 1, 2.2, 0, true);
    taper(stone, x, 2.25, 10.7, 1, 0.55, 2.5, 8);
    collider(x, 2.65, 10.7, 1.45, 3.3, 1.45);
    add(new THREE.SphereGeometry(0.62, 8, 6).scale(1, 1.23, 1), stone, x, 3.85, 10.7);
    taper(gold, x, 3.48, 10.7, 0.73, 0.7, 0.14);
    for (const side of signs) box(stone, x + side * 0.42, 2.95, 11.22, 0.44, 1.1, 0.5, -side * 0.66);
    add(new THREE.OctahedronGeometry(0.32), gold, x, 2.75, 11.55);
  }
  function column(x: number, z: number) {
    taper(post, x, height / 2, z, 0.59, 0.48, height, index === 3 ? 4 : 10);
    collider(x, height / 2, z, 1.32, height, 1.32);
    for (const y of [0.38, height - 0.5]) {
      taper(stone, x, y, z, 0.86, 0.76, 0.74, 8);
      taper(gold, x, y + (y < 1 ? 0.47 : -0.47), z, 0.67, 0.67, 0.2);
    }
  }

  const y = height + 0.5;
  box(roof, 0, y, 0, 21, 0.5, 21, 0, true);
  if (index === 0) {
    for (let i = 0; i < 3; i++) {
      const r = 13 - i * 3, h = y + 4.5 * i;
      taper(gold, 0, h + 0.3, 0, r, r, 0.18, 4);
      taper(roof, 0, h + 0.85, 0, r, r * 0.62, 1, 4);
      taper(roof, 0, h + 2.4, 0, r * 0.62, r * 0.36, 2.1, 4);
      if (i < 2) taper(post, 0, h + 3.9, 0, r * 0.36, r * 0.36, 1.5, 4);
      for (const s of signs) for (const k of signs) {
        box(roof, s * (r - 0.75), h + 0.76, k * (r - 0.35), 2.8, 0.38, 0.7, s * 0.44);
      }
    }
    taper(gold, 0, y + 14.5, 0, 0.86, 0, 4.2);
  } else if (index === 1) {
    for (const [x, z, r] of [[0, 0, 8], ...signs.flatMap(s => signs.map(k => [8 * s, 8 * k, 2.6]))]) {
      taper(post, x, y + 1, z, r, r, 2, 16);
      taper(gold, x, y + 2, z, r * 1.06, r * 1.06, 0.4, 16);
      add(new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), roof, x, y + 2, z);
      taper(gold, x, y + r + 3, z, 0.48, 0, 2.6);
      add(new THREE.OctahedronGeometry(0.42), gold, x, y + r + 4.4, z);
    }
  } else if (index === 2) {
    taper(roof, 0, y + 5, 0, 10, 1, 10, 4);
    for (const s of signs) for (const k of signs) {
      taper(post, s * 8, y + 3, k * 8, 2.2, 2.2, 6, 4);
      taper(roof, s * 8, y + 11, k * 8, 2.6, 0, 10, 8);
      for (const x of [-6, 0, 6]) {
        box(post, x + s * 1.5, height - 2, k * 9, 0.84, 5, 1, s * 0.67);
      }
    }
    box(post, 0, y + 2.5, 9, 5.4, 5, 3);
    add(new THREE.TorusGeometry(2.2, 0.22, 6, 24), gold, 0, y + 2.5, 10.54);
    for (let i = 0; i < 4; i++) box(gold, 0, y + 2.5, 10.54, 4.4, 0.14, 0.2, i * Math.PI / 4);
  } else if (index === 3) {
    for (const s of signs) {
      box(roof, s * 6, y + 5, 0, 16.6, 0.8, 25, -s * 0.73, true);
      box(gold, s * 6, y + 5.55, 0, 16.8, 0.34, 25.2, -s * 0.73);
      for (let i = -11; i <= 11; i++) {
        taper(gold, s * 12, y - 0.9, i, 0, 0.26, 1.2 + Math.cos(i * 4) * 0.85);
      }
      for (const k of signs) {
        box(post, s * 5, y + 6, k * 12.5, 20, 0.7, 0.6, -s * 0.73);
        box(post, s * 4.5, y + 3, k * 9, 0.6, 7, 0.6);
      }
    }
    box(post, 0, y + 10.7, 0, 0.8, 0.8, 26);
  } else {
    taper(gold, 0, y + 0.4, 0, 12, 12, 0.3, 4);
    taper(post, 0, y + 2, 0, 12, 3, 3, 4);
    for (const r of [3, 5, 7]) {
      add(new THREE.TorusGeometry(r, 0.14, 6, 48).rotateX(Math.PI / 2), gold, 0, y + 9 - r / 2, 0);
    }
    add(new THREE.OctahedronGeometry(2).scale(1, 2, 1), post, 0, y + 8, 0);
  }

  box(stone, 0, 0.45, -6, 5, 0.9, 3, 0, true);
  taper(gold, 0, 1.15, -6, 1.45, 0.94, 0.5);
  add(new THREE.TorusGeometry(2.5, 0.16, 8, 40), gold, 0, 3.55, -6.9);
  hall.flush();
  const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(1.15), new THREE.MeshBasicMaterial({ color: light }));
  jewel.scale.y = 1.5;
  jewel.position.z = -6;
  hall.root.add(jewel);

  const ruin = site(scene, world, house, 0.4);
  const plank = 0x805d44, beam = 0x46352e, lime = 0xb49c7c;
  const wall = (x: number, z: number, w: number, d: number) =>
    ruin.box(lime, x, 2.4, z, w, 4.8, d, 0, true);
  ruin.box(plank, 0, -0.25, 0, 14, 0.5, 12, 0, true);
  ruin.stairs(stone, 6, 4);
  wall(0, -5.8, 14, 0.35);
  for (const s of signs) {
    wall(s * 6.8, 0, 0.35, 11.4);
    wall(s * 5.9, 5.8, 2.2, 0.35);
    wall(s * 2, 5.8, 1, 0.35);
    ruin.box(lime, s * 3.65, 0.67, 5.8, 2.3, 1.34, 0.35, 0, true);
    ruin.box(lime, s * 3.65, 4.1, 5.8, 2.3, 1.4, 0.35, 0, true);
    ruin.box(plank, s * 3.65, 2.18, 6.04, 3, 0.3, 0.12, s * 0.38);
    for (const x of [1.5, 2.5, 4.8, 6.8]) ruin.box(beam, s * x, 2.4, 5.85, 0.23, 4.8, 0.56);
    for (const z of [-5.8, 0, 5.8]) {
      ruin.box(beam, s * 3.65, 6.27, z, 8.36, 0.34, 0.36, -s * 0.43);
      ruin.box(beam, s * 6.55, 2.4, z, 0.4, 4.8, 0.4);
    }
    for (let i = -6; i <= 6; i++) {
      const broken = s > 0 ? i >= -3 && i <= 2 : i >= 2 && i <= 4;
      const length = broken ? 1.6 + Math.cos(i * 3) : 8.4;
      ruin.box(i % 3 ? roof : beam, s * length * 0.455, 8 - length * 0.208,
        i, length, 0.2, 0.97, -s * 0.43, !broken);
    }
    for (let i = 0; i < 6; i++) {
      ruin.box(plank, 0, 5.05 + i * 0.5, s * 5.8, 12 - i * 2, 0.48, 0.21);
    }
    ruin.box(beam, 0, 4.76, s * 5.8, 14.6, 0.36, 0.62);
    for (let i = 0; i < 5; i++) {
      ruin.box(plank, s * (4 + Math.sin(i)), 0.09 + i * 0.09, -3 + i * 0.48, 2.7, 0.14, 0.44, i * 0.035);
    }
  }
  ruin.box(lime, 0, 4.1, 5.8, 3, 1.4, 0.35, 0, true);
  ruin.box(beam, 0, 3.43, 5.8, 3.5, 0.3, 0.58);
  ruin.box(beam, 0, 7.91, 0, 0.4, 0.42, 13.5);
  ruin.flush();

  // Door geometry is hinge-local; its full swing stays on the left of the passage.
  for (let i = 0; i < 6; i++) ruin.box(i % 2 ? plank : 0x71503a, 0.23 + i * 0.46, 1.63, 0, 0.45, 3.12, 0.13);
  for (const h of [0.48, 2.8]) ruin.box(beam, 1.38, h, 0, 2.8, 0.21, 0.2);
  ruin.box(beam, 1.38, 1.62, 0.09, 3.25, 0.19, 0.08, 0.72);
  ruin.add(new THREE.SphereGeometry(0.11, 8, 6), gold, 2.48, 1.5, 0.16);
  const door = ruin.flush();
  door.position.set(-1.48, 0, 6.12);
  door.rotation.y = -1.47;

  const shafts = [-1, 1].map(s => new THREE.CylinderGeometry(0.72, 1.76, 6.4, 12, 1, true)
    .rotateZ(0.21).translate(s * 3.8, 3.2, s > 0 ? -0.5 : 3));
  ruin.root.add(new THREE.Mesh(mergeGeometries(shafts), new THREE.MeshBasicMaterial({
    color: 0xffe1a2, transparent: true, opacity: 0.065, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  const dust = new THREE.BufferGeometry();
  const coords = new Float32Array(120 * 3);
  for (let i = 0; i < coords.length; i += 3) {
    coords[i] = (i % 2 ? 3.8 : -3.8) + Math.sin(i * 12.7) * 1.35;
    coords[i + 1] = 0.5 + (i * 0.317) % 4.6;
    coords[i + 2] = (i % 2 ? -0.5 : 3) + Math.cos(i * 7.1);
  }
  dust.setAttribute('position', new THREE.BufferAttribute(coords, 3));
  const motes = new THREE.Points(dust, new THREE.PointsMaterial({
    color: 0xffedbf, size: 0.034, transparent: true, opacity: 0.73, depthWrite: false,
  }));
  ruin.root.add(motes);
  return (t, focus) => {
    jewel.rotation.y = t * 0.65;
    jewel.position.y = 3.55 + 0.17 * Math.sin(t * 1.6);
    door.rotation.y = -1.47 + 0.21 * Math.sin(t * 0.86) + 0.07 * Math.sin(t * 2.11);
    motes.visible = focus.distanceToSquared(ruin.root.position) < 65 ** 2;
    if (motes.visible) motes.position.set(0.19 * Math.sin(t * 0.53), 0.37 * Math.sin(t * 0.38), 0);
  };
}
