import * as THREE from 'three';
import type { Terrain } from './terrain.ts';
import type { Sites } from './sites.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';

type Portrait = [id: string, name: string, role: string, line: string];
const friends: Portrait[] = [
  ['moru', 'Dada Moru', 'Elder', 'This little sapling and the Great Tree once shared a single seedpod.'],
  ['piku', 'Piku', 'Child', 'I tied a bell to my kite so I could find it in the clouds.'],
  ['bhanu', 'Bhanu', 'Blacksmith', 'I set a tiny bell inside each lantern. Listen when the wind returns.'],
  ['tila', 'Tila', 'Traveller', 'I stitch each road into my scarf so I can always find my way back.'],
  ['sona', 'Sona', 'Orchard keeper', 'In Amberfall we leave the highest apples for the swallows.'],
  ['vesper', 'Vesper', 'Lantern-keeper', 'The little lights at the cave mouth are there to guide lost feet home.'],
  ['yuki', 'Yuki', 'Skater', 'I wrote my name across Frostmere in one long sweep of my skates.'],
  ['lumo', 'Captain Lumo', 'Sailor', 'Watch the ribbons on the mast. They know where Skyhaven is drifting.'],
];

type Person = {
  id: string; name: string; role: string; line: string; position: THREE.Vector3;
  home: THREE.Vector3; yaw: number; scale: number; phase: number; stride: number;
  patrol: number; label?: THREE.Sprite;
};

const coats = [0x418770, 0xd26849, 0x5866a6, 0xdb9339, 0x317d99, 0xa65074, 0x8862a4];
const skins = [0xc58058, 0xf2bb8e, 0x9c6048, 0xe8a06c];
const hair = [0x382736, 0x64392a, 0x252640, 0x974d30, 0xd69c52];
const gold = 0xffcd65, cream = 0xffedc3, boots = 0x493445;

function nameplate(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 42px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#241d34';
  ctx.fillStyle = '#fff5d7';
  ctx.strokeText(name, 192, 40, 360);
  ctx.fillText(name, 192, 40, 360);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false }));
  sprite.scale.set(2.4, .5, 1);
  return sprite;
}

export class Residents {
  readonly people: Person[] = [];
  private readonly group = new THREE.Group();
  private readonly terrain: Terrain;
  private readonly sites: Sites;
  private readonly index: number;
  private following = false;
  private celebrating = false;
  private readonly root = new THREE.Matrix4();
  private readonly joint = new THREE.Matrix4();
  private readonly part = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly material = new THREE.MeshStandardMaterial({ flatShading: true, roughness: .86 });
  private readonly ball = this.batch(new THREE.DodecahedronGeometry(.5));
  private readonly drum = this.batch(new THREE.CylinderGeometry(.42, .5, 1, 9));
  private readonly box = this.batch(new THREE.BoxGeometry());

  constructor(scene: THREE.Scene, terrain: Terrain, sites: Sites, index: number, tree: THREE.Vector3) {
    this.terrain = terrain;
    this.sites = sites;
    this.index = index;
    this.group.name = 'Residents';
    scene.add(this.group);
    const spawn = terrain.findSpawn(), city = sites.capital;
    this.add(friends[index ? index + 3 : 0], spawn, -4, -7);
    this.add(friends[3], spawn, -7, 3);
    if (!index) {
      this.add(friends[1], spawn, 6, -5);
      this.add(friends[2], city, 11, 19);
      const camp = this.people[0].position;
      const sapling = tree.clone().sub(camp).setY(0).setLength(1.65).add(camp);
      sapling.y = terrain.heightAt(sapling.x, sapling.z);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.035, .09, 1.2, 6),
        new THREE.MeshStandardMaterial({ color: 0x82492a }));
      trunk.position.copy(sapling);
      trunk.position.y += .6;
      const leaf = new THREE.Mesh(new THREE.OctahedronGeometry(1),
        new THREE.MeshStandardMaterial({ color: 0x98ce50 }));
      for (let j = 0; j < 5; j++) {
        const sprig = leaf.clone();
        sprig.scale.set(.19, .41, .15);
        sprig.rotation.set(0, j * 2.4, j === 4 ? 0 : -1, 'YXZ');
        sprig.translateY(.34);
        sprig.position.y += .13 + j * .1;
        trunk.add(sprig);
      }
      this.group.add(trunk);
    } else {
      this.add(['spices', 'Kesar', 'Merchant', 'Rub a pinch between your palms. Smell the orange peel?'], city, 11, 19);
    }
    if (index === 2) {
      this.add(['child', 'Mina', 'Child', 'I followed a blue moth and lost the road. Can I walk with you?'], sites.cave, 2, 28);
    }

    const names = [
      'Ravi Uma Bela Hari Mahi Nandu Rupa Kavi Tara Dev Isha Giri Anu Manu Neel',
      'Amar Noor Lali Jaya Mir Rani Sahil Roza Pari Jai Hira Salim Kiran Dara Zoya',
      'Bram Iris Oona Moss Fen Orin Luna Rue Nox Ash Briar Vale Elio Wynn Sylvie',
      'Finn Liv Arne Elsa Rune Freya Knut Lumi Asta Sven Eira Tove Bo Leif Inga',
      'Ciel Pia Aero Sol Lyra Gale Kai Mira Pip Altair Ora Dawn Wren Alba Zeph',
    ][index].split(' ');
    let n = 0;
    const local = (role: string, line: string, site: THREE.Vector3, x: number, z: number, patrol = 0) => {
      const name = names[n++];
      this.add([name.toLowerCase(), name, role, line], site, x, z, patrol);
    };
    local('Baker', 'The first loaf is for whoever lights the ovens.', city, -11, 19);
    local('Weaver', 'I count seven colours in the shadow of a cloud.', city, -11, 29);
    local('Merchant', 'Two buttons for a story, three if it makes me laugh.', city, 11, 29);
    local('Musician', 'The fountain keeps better time than my old drummer.', city, 11, 5);
    local('Guard', 'Follow the lanterns if the mist rolls in.', city, -3, 50, 2);
    local('Guard', 'I can tell who’s coming by the sound of their boots.', city, 3, 45, 4);
    local('Elder', 'I remember dancing here before they laid these stones.', city, 3, -24);
    local('Child', 'Race you to the striped awning!', city, -3, 34, 4);
    local('Potter', 'Tap the rim gently. A good bowl sings.', city, 3, 25);
    local('Courier', 'One more letter and I can sit down for supper.', city, -3, -10, 6);
    local('Bell keeper', 'The temple bell still hums long after the wind drops.', sites.temple, 3, 28);
    local('Carpenter', 'Someone keeps oiling the hinges of that empty house.', sites.house, -4, 25);
    local('Miner', 'I leave the brightest crystals for the moths.', sites.cave, -2, 32);
    local('Musician', 'Whistle the first bar and I’ll find the rest.', spawn, 8, 6);
    const road = city.clone();
    road.z += 62;
    road.lerp(spawn, .5);
    road.x += 35 * Math.cos(index);
    local('Traveller', 'I’m halfway there, whichever way I turn.', road, 0, 0);
  }

  private add([id, name, role, line]: Portrait, site: THREE.Vector3, x: number, z: number, patrol = 0) {
    const position = new THREE.Vector3(site.x + x, 0, site.z + z);
    position.y = this.floor(position);
    if (role === 'Traveller' && id !== 'tila') position.y += .105;
    const seed = [...id].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 0);
    const scale = role === 'Child' ? .69 : role === 'Guard' ? 1.09 : .92 + (seed % 13) * .01;
    const person = { id, name, role, line, position, home: position.clone(), scale, patrol,
      phase: seed % 97 * .37, stride: 0, yaw: Math.atan2(-x, -z) };
    this.people.push(person);
    return person;
  }

  private floor({ x, z }: THREE.Vector3) {
    if (this.index === 4) {
      for (const { p, radius, floating } of this.sites.pads) {
        if (floating && Math.hypot(x - p.x, z - p.z) < radius) return p.y + .035;
      }
    }
    const y = this.terrain.heightAt(x, z);
    return Math.abs(x - riverCenterX(z)) < 36 ? Math.max(y, riverSurfaceY(z) + 1) : y;
  }

  escort(active: boolean): void {
    this.following = active;
  }

  festival(): void {
    if (this.index !== 4 || this.celebrating) return;
    this.celebrating = true;
    friends.forEach((friend, i) => {
      const x = i % 2 ? 3 : -3, z = -4 + 5 * Math.floor(i / 2);
      const guest:Person = this.people.find(p => p.id === friend[0]) ?? this.add(friend, this.sites.capital, x, z);
      guest.home.copy(this.sites.capital);
      guest.home.x += x;
      guest.home.z += z;
      guest.home.y = this.floor(guest.home);
      guest.position.copy(guest.home);
      guest.yaw = -Math.sign(x) * Math.PI / 2;
      if (guest.label) guest.label.visible = false;
    });
  }

  private batch(geometry: THREE.BufferGeometry) {
    const mesh = new THREE.InstancedMesh(geometry, this.material, 512);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.count = 0;
    this.group.add(mesh);
    return mesh;
  }

  private put(mesh: THREE.InstancedMesh, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number, roll = 0, parent = this.root) {
    const part = this.part;
    part.position.set(x, y, z);
    part.rotation.set(0, 0, roll);
    part.scale.set(w, h, d);
    part.updateMatrix();
    mesh.setMatrixAt(mesh.count, part.matrix.premultiply(parent));
    mesh.setColorAt(mesh.count++, this.tint.setHex(color));
  }

  update(t: number, dt: number, focus: THREE.Vector3, camera: THREE.Camera): void {
    const labels = !document.body.matches('.at-home, .photo-mode');
    this.ball.count = this.drum.count = this.box.count = 0;
    for (const p of this.people) {
      const pos = p.position;
      const dist = pos.distanceTo(focus);
      const phase = t + p.phase;
      let dx = focus.x - pos.x, dz = focus.z - pos.z;
      let speed = 0;
      if (p.id === 'child' && this.following) {
        const gap = Math.hypot(dx, dz);
        const step = gap > 32 ? gap - 2 : Math.min(Math.max(0, gap - 1.8), dt * Math.min(12, gap * 1.9));
        if (step > 0) {
          pos.x += dx * step / gap;
          pos.z += dz * step / gap;
          pos.y = this.floor(pos);
          speed = Math.min(2, step / Math.max(dt, .001));
        }
      } else if (p.patrol && dist > 4) {
        dx = 0;
        dz = p.home.z + Math.sin(phase * .39) * p.patrol - pos.z;
        const step = THREE.MathUtils.clamp(dz, -dt * 1.65, dt * 1.65);
        pos.z += step;
        pos.y = this.floor(pos);
        speed = Math.abs(step) / Math.max(dt, .001);
      }
      if (dist < 5 || speed > .05) {
        const angle = Math.atan2(dx, dz) - p.yaw;
        p.yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-dt * 6));
      }
      p.stride += speed * dt * 5.6 / p.scale;
      if (p.label) p.label.visible = false;
      if (dist > 115 && camera.position.distanceToSquared(pos) > 115 ** 2) continue;
      this.pose(p, phase, speed, dist);
      if (labels && dist < 10 && camera.position.distanceToSquared(pos) < 26 ** 2) {
        if (!p.label) {
          p.label = nameplate(p.name);
          this.group.add(p.label);
        }
        p.label.visible = true;
        p.label.position.copy(pos);
        p.label.position.y += 2.28 * p.scale + .15;
        p.label.material.opacity = 1 - THREE.MathUtils.smoothstep(dist, 7, 10);
      }
    }
    for (const mesh of [this.ball, this.drum, this.box]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private pose(p: Person, t: number, speed: number, distance: number) {
    const { role, phase, scale, position } = p;
    const variant = Math.round(phase * 100);
    const guard = role === 'Guard', elder = role === 'Elder', music = role === 'Musician';
    const coat = guard ? 0x385575 : coats[variant % coats.length];
    const skin = skins[variant % skins.length], locks = elder ? 0xebe0cd : hair[variant % hair.length];
    const accent = variant % 2 ? cream : gold;
    const beat = Math.sin(t * 5);
    const walk = Math.min(1, speed);
    const swing = Math.sin(p.stride) * walk;
    const gesture = THREE.MathUtils.smoothstep(Math.cos(t * .91), .42, .94) * (1 - walk);
    const dance = this.celebrating && position.distanceToSquared(this.sites.capital) < 160;
    const bounce = (music || dance ? .037 * (1 + beat) : .015 * Math.sin(t * 2))
      + .055 * Math.abs(swing) + (role === 'Child' ? gesture * .14 * beat ** 2 : 0);
    this.root.makeRotationY(p.yaw).scale(this.part.scale.setScalar(scale)).setPosition(position);
    const { ball, drum, box } = this;
    this.put(drum, coat, 0, .88 + bounce, 0, .68, .77, .51);
    this.put(drum, boots, 0, .78 + bounce, 0, .66, .1, .51);
    this.put(box, gold, 0, .78 + bounce, .243, .13, .09, .04);
    this.put(drum, accent, 0, 1.24 + bounce, 0, .61, .14, .52);
    const head = 1.55 + bounce + .016 * Math.sin(t * 2 - .4);
    this.put(ball, skin, 0, head, .025, .67, .67, .63);
    this.put(ball, locks, 0, head + .13, -.06, .75, .62, .68);
    if (elder) this.put(ball, locks, 0, head - .19, .2, .46, .4, .27);
    if (guard || role === 'Sailor' || role === 'Merchant' || role === 'Orchard keeper') {
      this.put(drum, guard ? 0x708ca3 : accent, 0, head + .32, 0, .73, .25, .7);
      this.put(drum, coat, 0, head + .23, .04, guard ? .8 : 1, .065, .87);
      this.put(ball, gold, 0, head + .33, .31, .12, .15, .1);
    } else if (variant % 2) this.put(ball, locks, 0, head + .36, -.15, .32, .33, .34);
    if (role === 'Traveller' || role === 'Courier') {
      this.put(box, 0x975335, 0, .98 + bounce, -.32, .57, .6, .29);
      this.put(box, accent, 0, 1.2 + bounce, -.34, .61, .11, .31);
    }
    if (music) {
      this.put(drum, 0x995432, 0, .92 + bounce, .47, .55, .38, .55);
      this.put(drum, cream, 0, 1.12 + bounce, .47, .5, .05, .5);
    }
    for (let side = -1; side <= 1; side += 2) {
      this.put(ball, 0x291e35, side * .122, head, .301, .062, .095, .052);
      this.joint.makeRotationX(side * swing * .54).setPosition(side * .155, .59 + bounce, 0).premultiply(this.root);
      this.put(drum, 0x3c3954, 0, -.21, 0, .23, .46, .24, 0, this.joint);
      this.put(box, boots, 0, -.49, .055, .235, .2, .34, 0, this.joint);
      let lift = .15 + side * swing * .54;
      if (music) lift = 1.36 + side * beat * .36;
      else if (dance) lift = 1.65 + side * beat * .52;
      else if (role === 'Potter' || role === 'Weaver' || role === 'Carpenter') lift = .92 + side * beat * .28;
      else if (side === 1) lift += gesture * (guard || elder ? .88 : 2.18 + .25 * beat);
      this.part.rotation.set(-lift, 0, side * (.17 + .2 * gesture));
      this.joint.makeRotationFromEuler(this.part.rotation).setPosition(side * .325, 1.16 + bounce, 0).premultiply(this.root);
      this.put(drum, coat, 0, -.19, 0, .225, .47, .23, 0, this.joint);
      this.put(ball, skin, 0, -.47, 0, .205, .23, .21, 0, this.joint);
      if (role === 'Lantern-keeper' && side < 0) {
        this.put(box, gold, 0, -.72, 0, .22, .3, .22, 0, this.joint);
        this.put(drum, boots, 0, -.56, 0, .35, .09, .35, 0, this.joint);
      }
    }
    if (distance < 18 && role === 'Child') this.put(ball, 0xe65e47, 0, head + .44, -.07, .2, .19, .21);
  }
}
