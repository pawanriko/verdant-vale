import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Chapter ground, sky and mote colours from biomes.ts; stone and water from realms.ts.
//                  masonry   beams     roofs     heraldry  trim      glass
const finishes = [
  [0xe8d9a8, 0x57534c, 0x447c50, 0x447c50, 0xb3a78f, 0xffef95],
  [0xffdfad, 0x995036, 0xedb546, 0xba6742, 0xedb546, 0xffdfcb],
  [0x343866, 0x191544, 0x242052, 0x6554a7, 0x9796ff, 0x5effea],
  [0x8d8578, 0x57534c, 0xf2fbff, 0x274579, 0x87accd, 0xffece6],
  [0xffffff, 0x706790, 0xffdae9, 0x338881, 0xffe6df, 0xebcfff],
];

/** Local +Z is south. Market visitors: (±11, 19), (±11, 29); hall guest: (4, -24). */
export function buildCapital(scene: THREE.Scene, world: RAPIER.World, index: number, center: THREE.Vector3): void {
  const [stone, wood, roof, silk, trim, glass] = finishes[index];
  const desert = index === 1, gothic = index === 2, nordic = index === 3, sky = index === 4;
  const group = new THREE.Group();
  group.name = `capital-${index}`;
  group.position.copy(center);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z));
  const opaque = new THREE.MeshStandardMaterial({ roughness: .83, flatShading: true });
  const polished = new THREE.MeshStandardMaterial({ roughness: .33, metalness: .43, flatShading: true });
  const lit = new THREE.MeshStandardMaterial({ emissive: glass, emissiveIntensity: .65, roughness: .4 });
  const sides = [-1, 1];
  const pi = Math.PI;

  // One draw per primitive/material pair, independent of the number of buildings.
  const flush: (() => void)[] = [];
  function kit(shape: THREE.BufferGeometry, material = opaque) {
    const poses: THREE.Matrix4[] = [], colours: number[] = [];
    flush.push(() => {
      if (!poses.length) { shape.dispose(); return; }
      const mesh = new THREE.InstancedMesh(shape, material, poses.length);
      const tint = new THREE.Color();
      poses.forEach((pose, i) => {
        mesh.setMatrixAt(i, pose);
        mesh.setColorAt(i, tint.setHex(colours[i]));
      });
      mesh.receiveShadow = material !== lit;
      mesh.castShadow = material === opaque;
      group.add(mesh);
    });
    return (colour: number, x: number, y: number, z: number, w: number, h: number, d: number,
      roll = 0, yaw = 0, pitch = 0) => {
      const pose = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
      poses.push(pose.scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z));
      colours.push(colour);
    };
  }
  const box = kit(new THREE.BoxGeometry());
  const glow = kit(new THREE.BoxGeometry(), lit);
  const drum = kit(new THREE.CylinderGeometry(1, 1, 1, 12));
  const band = kit(new THREE.CylinderGeometry(1, 1, 1, 16), polished);
  const gem = kit(new THREE.OctahedronGeometry(1), polished);
  const hip = kit(new THREE.CylinderGeometry(.24, 1, 1, 4).rotateY(pi / 4).scale(Math.SQRT2, 1, Math.SQRT2));
  const profile = desert ? [[0,0],[.75,0],[1,.26],[.97,.45],[.78,.64],[.28,.86],[0,1]]
    : sky ? [[0,0],[1,0],[.94,.17],[.56,.3],[.38,.68],[0,1]]
    : gothic ? [[0,0],[1,0],[.7,.12],[.42,.52],[0,1]]
    : [[0,0],[1,0],[.93,.1],[.73,.2],[0,1]];
  const crown = kit(new THREE.LatheGeometry(profile.map(([r,y]) => new THREE.Vector2(r,y)), 16),
    desert ? polished : opaque);

  function block(x: number, y: number, z: number, w: number, h: number, d: number) {
    world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x,y,z), body);
  }
  function solid(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    box(c,x,y,z,w,h,d);
    block(x,y,z,w,h,d);
  }
  function round(x: number, z: number, r: number, h: number) {
    world.createCollider(RAPIER.ColliderDesc.cylinder(h / 2,r).setTranslation(x,h / 2,z), body);
  }
  function banner(x: number, y: number, z: number) {
    box(wood,x,y+1.9,z,2.35,.14,.22);
    box(silk,x,y,z,1.8,3.8,.1);
    box(silk,x,y-1.85,z,1.27,1.27,.1,pi/4);
    box(trim,x,y+.2,z+.07,.92,.92,.05,pi/4);
    box(silk,x,y+.2,z+.11,.53,.53,.05,pi/4);
  }
  function windowBay(x: number, y: number, z: number, yaw = 0) {
    const sx = Math.sin(yaw), sz = Math.cos(yaw);
    const h = gothic ? 2.7 : 1.75;
    box(wood,x,y,z,1.55,h+.32,.25,0,yaw);
    glow(glass,x+sx*.14,y,z+sz*.14,1.18,h,.08,0,yaw);
    box(wood,x+sx*.2,y,z+sz*.2,.09,h,.09,0,yaw);
    box(trim,x+sx*.15,y-h/2-.12,z+sz*.15,1.84,.19,.49,0,yaw);
    if (gothic) glow(glass,x+sx*.14,y+h/2,z+sz*.14,.82,.82,.08,pi/4,yaw);
  }
  function spire(x: number, y: number, z: number, r: number) {
    const height = r * [1.65,1.32,2.9,1.9,.98][index];
    band(trim,x,y,z,r,.32,r);
    crown(roof,x,y+.12,z,r,height,r);
    box(wood,x,y+height+.42,z,.15,1.9,.15);
    gem(trim,x,y+height+1.3,z,.38,.83,.38);
    if (sky) {
      band(stone,x,y+height+2.4,z,r*.49,.19,r*.49);
      gem(silk,x,y+height+3.7,z,.69,1.25,.69);
    }
  }
  function tower(x: number, z: number, r: number, h: number) {
    drum(stone,x,h/2,z,r,h,r);
    round(x,z,r,h);
    drum(wood,x,.51,z,r+.18,1.02,r+.18);
    drum(wood,x,h-4.6,z,r+.29,.48,r+.29);
    drum(stone,x,h-2.18,z,r+.22,4.36,r+.22);
    for (let i = 0; i < 8; i++) {
      const a = i*pi/4;
      windowBay(x+Math.sin(a)*(r+.16),h-2.28,z+Math.cos(a)*(r+.16),a);
    }
    spire(x,h,z,r+1);
  }

  // Perimeter corners stay inside the 68 m flat disc. Split the gate at ground level.
  solid(stone,0,2.3,-44,86,4.6,1.6);
  for (const s of sides) {
    solid(stone,s*43,2.3,0,1.6,4.6,88);
    solid(stone,s*25,2.3,44,36,4.6,1.6);
    box(wood,s*43,4.72,0,2,.28,88);
    box(wood,s*25,4.72,44,36,.28,2);
    for (let n = -40; n <= 40; n += 4) {
      box(stone,s*43,5.3,n,1.65,1,1.85);
      if (n > 8) box(stone,s*n,5.3,44,1.85,1,1.65);
    }
    for (const z of [-44,44]) tower(s*43,z,3.25,13);
    tower(s*10,44,3.4,15);
    banner(s*10,7,47.48);
  }
  box(wood,0,4.72,-44,86,.28,2);
  for (let x = -40; x <= 40; x += 4) box(stone,x,5.3,-44,1.85,1,1.65);
  solid(wood,0,9,44,16,2,3);
  hip(roof,0,11.15,44,8.3,2.3,2.5);
  gem(trim,0,9,45.56,1.15,1.15,.3);

  // Shallow paving only: the existing terrain remains the continuous walk surface.
  box(trim,0,-.08,13,10,.2,94);
  for (let i = 0; i < 23; i++) {
    for (const s of sides) box(i%2 ? stone : trim,s*2.42,.022,58-4*i,4.79,.026,3.96);
  }
  box(stone,0,-.06,5,46,.14,21);
  box(stone,0,-.05,-24,26,.13,20);
  box(silk,0,.039,-20,5,.018,25);
  for (const s of sides) box(trim,s*2.25,.055,-20,.12,.018,25);

  // Palace shell: 9 m clear doorway with a high lintel, real ceiling and open nave.
  solid(stone,0,6,-34,26,12,.8);
  solid(wood,0,10.25,-14,9,3.5,.8);
  solid(wood,0,12,-24,26,.5,20);
  for (const s of sides) {
    solid(stone,s*12.6,6,-24,.8,12,20);
    solid(stone,s*8.75,6,-14,8.5,12,.8);
    banner(s*8.5,6.7,-13.46);
    tower(s*15,-15,3.9,18);
    tower(s*15,-33,4.45,23);
    for (const z of [-18,-24,-30]) {
      windowBay(s*12.15,5,z,-s*pi/2);
      drum(wood,s*8,5.75,z,.48,11.5,.48);
      round(s*8,z,.48,11.5);
      for (const y of [.5,10.85]) band(trim,s*8,y,z,.78,.8,.78);
    }
    for (const x of [3,7,10]) windowBay(s*x,6,-33.53);
    box(trim,s*4.78,4.25,-13.42,.56,8.5,.54);
    box(trim,s*3.53,7.55,-13.42,3,.38,.5,s*pi/4);
  }
  for (const z of [-18,-24,-30]) box(wood,0,11.4,z,25,.75,.52);
  banner(0,6,-33.46);
  box(trim,0,8.58,-13.41,10,.42,.62);
  gem(trim,0,10.15,-13.43,1.35,1.35,.56);
  hip(roof,0,14.6,-24,14.65,5,11.65);
  drum(stone,0,18,-24,5,5,5);
  for (let n = 0; n < 12; n++) {
    const a = n*pi/6;
    windowBay(5*Math.sin(a),18.55,-24+5*Math.cos(a),a);
  }
  spire(0,20.5,-24,6.6);
  if (sky) {
    for (const s of sides) {
      const x = s*28;
      gem(wood,x,16,-25,6,5,6);
      drum(stone,x,19,-25,5,.75,5);
      for (const dx of sides) for (const dz of sides) drum(stone,x+dx*3,22,-25+dz*3,.32,6,.32);
      spire(x,25,-25,5.8);
    }
  }

  // Great houses: cross-braced bays, projecting eaves, regional roof silhouettes.
  function house(x: number, z: number, h: number) {
    solid(stone,x,h/2,z,12,h,11);
    for (const y of [.42,h/2,h-.2]) box(wood,x,y,z,12.34,.4,11.35);
    for (const dx of [-5.85,-2,2,5.85]) box(wood,x+dx,h/2,z+5.57,.28,h,.29);
    for (const s of sides) {
      for (const y of [h*.25,h*.74]) {
        windowBay(x+s*3.9,y,z+5.56);
        for (const dz of [-3,0,3]) windowBay(x+s*6.05,y,z+dz,s*pi/2);
      }
      box(wood,x+s*1.04,h*.75,z+5.58,.21,h*.52,.23,s*.44);
    }
    banner(x,2.6,z+5.79);
    if (nordic || index === 0) {
      const rise = nordic ? 8 : 4.7;
      const length = Math.hypot(7,rise);
      const slope = Math.atan2(rise,7);
      for (let i = 0; i < 10; i++) box(wood,x,h+rise*(i+.5)/10,z,12*(1-i/10),rise/10,11);
      for (const s of sides) {
        box(roof,x+s*3.5,h+rise/2,z,length,.55,13,-s*slope);
        box(trim,x+s*3.5,h+rise/2,z+6.53,length+(nordic ? 2.5 : 0),.42,.36,-s*slope);
      }
      windowBay(x,h+rise*.36,z+5.6);
    } else {
      hip(roof,x,h+2,z,7,4,6.5);
      spire(x,h+4,z,desert ? 4 : 2.2);
    }
  }
  for (const s of sides) {
    for (const z of [-26,-7,12,31]) house(s*31,z,z === -7 ? 11 : 8.5);
    for (const z of [19,29]) {
      const x = s*16;
      solid(wood,x, .58,z,3,1.16,5.6);
      for (const dz of sides) for (const dx of sides) box(wood,x+dx*1.37,1.84,z+dz*2.62,.16,3.68,.16);
      for (let i = -3; i <= 3; i++) {
        const stripe = i%2 ? silk : stone;
        box(stripe,x,3.64,z+i*.9,5,.16,.9,s*.21);
        box(stripe,x-s*2.41,2.93,z+i*.9,.13,.52,.9);
        gem(i%2 ? roof : trim,x-s*.94,1.37,z+i*.75,.34,.31,.34);
      }
    }
  }

  // Offset fountain keeps the gate-to-hall sightline and walking route unobstructed.
  const fx = -11, fz = 5;
  round(fx,fz,3.7,.84);
  round(fx,fz,.6,3.65);
  drum(stone,fx,.4,fz,3.7,.8,3.7);
  band(0x7fc4bd,fx,.81,fz,3.36,.08,3.36);
  drum(trim,fx,1.8,fz,.57,3.6,.57);
  for (const y of [2.25,3.6]) {
    const radius = y < 3 ? 1.85 : 1;
    band(trim,fx,y,fz,radius,.23,radius);
    band(0x7fc4bd,fx,y+.14,fz,radius-.08,.09,radius-.08);
    for (let i = 0; i < 8; i++) {
      const a = i*pi/4;
      box(0xcfe9e2,fx+radius*Math.sin(a),y-.66,fz+radius*Math.cos(a),.09,1.51,.1);
    }
  }
  gem(trim,fx,4.55,fz,.53,.84,.53);
  flush.forEach(commit => commit());
  scene.add(group);
}
