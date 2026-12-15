import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Terrain } from './terrain.ts';
import type { RealmAmbience } from './sky-cycle.ts';
import { riverSurfaceY } from './river-path.ts';

// docs/THREAD-PLAN.md, phase 1. Chapter order matches the atlas.
const skies: RealmAmbience[] = [
  { skyTop:'#408dcd', horizon:'#ffe3bd', fog:'#d4e5dc', sun:'#ffe2ac', moon:'#aecfff',
    hemiSky:'#d6edff', hemiGround:'#ac965d', sunIntensity:2, hemiIntensity:1.5 },
  { skyTop:'#746da6', horizon:'#ffbe77', fog:'#edb688', sun:'#ffca83', moon:'#ffdbbe',
    hemiSky:'#ffdfcb', hemiGround:'#ba6742', sunIntensity:2.25, hemiIntensity:1.5, fogFar:660 },
  { skyTop:'#191544', horizon:'#976fb9', fog:'#65558e', sun:'#c3baff', moon:'#5effea',
    hemiSky:'#9796ff', hemiGround:'#775493', sunIntensity:1.35, hemiIntensity:1.6, fogNear:95, fogFar:520 },
  { skyTop:'#274579', horizon:'#b6f4ed', fog:'#bfd9ea', sun:'#ffece6', moon:'#85ffdc',
    hemiSky:'#cdeaff', hemiGround:'#91aacc', sunIntensity:1.5, hemiIntensity:1.3, fogFar:720 },
  { skyTop:'#347ad4', horizon:'#ffe6df', fog:'#daeaff', sun:'#ffebbe', moon:'#ebcfff',
    hemiSky:'#c6ecff', hemiGround:'#cca9be', sunIntensity:1.85, hemiIntensity:1.5, fogFar:940 },
];

// Shade, meadow, stone, summit. All chunk LODs reference the same material.
const ground = [
  [0x447c50, 0xa6c965, 0x867e75, 0xf4faff],
  [0x995036, 0xedb546, 0x805452, 0xffdfad],
  [0x242052, 0x6554a7, 0x343866, 0xc39bff],
  [0x87accd, 0xf2fbff, 0x62849f, 0xffffff],
  [0x338881, 0x95e1bd, 0x706790, 0xffdae9],
];

function colourTerrain(terrain: Terrain, index: number): void {
  const material = (terrain.mesh.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
  const compile = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}:chapter-ground`;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.uniforms.chapterGround = { value: ground[index].map(hex => new THREE.Color(hex)) };
    shader.uniforms.localRealm = { value: index === 0 ? 1 : 0 };
    shader.vertexShader = `uniform vec3 chapterGround[4];
      uniform float localRealm;
      ` + shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      float patchTone = sin(position.x*.048 + sin(position.z*.061)*1.7) * cos(position.z*.033);
      float lush = clamp(.64 + .25*patchTone - position.y*.006 + (color.g-.22)*.66, .0, 1.);
      vec3 field = mix(chapterGround[0], chapterGround[1], lush);
      float crag = max(smoothstep(68.,112.,position.y),1.-smoothstep(.62,.94,normal.y));
      field = mix(field, chapterGround[2], crag);
      field = mix(field, chapterGround[3], smoothstep(111.,145.,position.y)*max(normal.y,0.));
      // Retain the original Vale's portal districts and sandy riverbanks.
      float district = 1.-smoothstep(110.,220.,length(abs(position.xz)-vec2(500.)));
      float bank = smoothstep(.07,.18,color.r-color.g);
      vColor.rgb = mix(field*(.90+.36*color.g),color.rgb,localRealm*max(district,bank));`);
  };
  material.needsUpdate = true;
}

const drift = [
  { count:135, fall:-.32, size:.048, tint:0xffef95 },
  { count:270, fall:1.35, size:.155, tint:0xff7614 },
  { count:190, fall:-.46, size:.075, tint:0x62ffed },
  { count:480, fall:1.7, size:.064, tint:0xffffff },
  { count:145, fall:.38, size:.086, tint:0xffd6f2 },
];

export class Biome {
  readonly ambience: RealmAmbience;
  readonly islands: THREE.Vector3[] = [];
  private readonly motes: THREE.InstancedMesh;
  private readonly particle = new THREE.Object3D();
  private readonly style: typeof drift[number];
  private aurora?: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;

  constructor(scene: THREE.Scene, terrain: Terrain, world: RAPIER.World, index: number) {
    this.ambience = { ...skies[index] };
    colourTerrain(terrain, index);
    const style = this.style = drift[index];
    const shape = new THREE.OctahedronGeometry(style.size);
    if (index === 1 || index === 4) shape.scale(.52, 1, .16);
    this.motes = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial(), style.count);
    this.motes.frustumCulled = false;
    this.motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < style.count; i++) {
      this.motes.setColorAt(i, new THREE.Color(style.tint).offsetHSL((i % 7 - 3) * .014, 0, .035 * (i % 4)));
    }
    scene.add(this.motes);
    if (index === 3) {
      this.aurora = frostmere(scene, world);
    } else if (index === 4) {
      skyhaven(scene, terrain, world, this.islands);
    }
  }

  update(t: number, focus: THREE.Vector3): void {
    if (this.aurora) {
      this.aurora.position.copy(focus);
      this.aurora.material.uniforms.clockTime.value = t;
    }
    // Wrap a small world-space volume, not a particle cloud glued to the camera.
    const p = this.particle;
    const wrap = THREE.MathUtils.euclideanModulo;
    for (let i = 0; i < this.style.count; i++) {
      const phase = i * 2.39996 + t;
      p.position.set(
        wrap(i * 31.423 + t * .72 + Math.sin(phase) - focus.x, 48) - 24,
        wrap(i * 11.133 - t * this.style.fall - focus.y, 22) - 9,
        wrap(i * 13.725 + Math.cos(phase * .75) - focus.z, 48) - 24,
      );
      p.scale.setScalar(1 - THREE.MathUtils.smoothstep(p.position.length(), 15, 24));
      p.rotation.set(phase, phase * .53, Math.sin(phase));
      p.updateMatrix();
      this.motes.setMatrixAt(i, p.matrix);
    }
    this.motes.position.copy(focus);
    this.motes.instanceMatrix.needsUpdate = true;
  }
}

function frostmere(scene: THREE.Scene, world: RAPIER.World) {
  // The river crosses (0,0) for every seed. The banks mask the disk edge.
  const radius = 35, y = riverSurfaceY(0) + .48;
  const ice = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, .8, 64),
    new THREE.MeshStandardMaterial({ color:0x83deff, roughness:.16, metalness:.18 }));
  ice.position.y = y - .4;
  scene.add(ice);
  world.createCollider(RAPIER.ColliderDesc.cylinder(.4, radius).setTranslation(0, y - .4, 0));

  const curtain = new THREE.Mesh(new THREE.CylinderGeometry(350, 350, 230, 80, 1, true),
    new THREE.ShaderMaterial({
      uniforms:{ clockTime:{ value:0 } }, side:THREE.BackSide, depthWrite:false,
      transparent:true, blending:THREE.AdditiveBlending,
      vertexShader:`varying vec2 st;
        void main(){st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 st;
        uniform float clockTime;
        void main(){
          float x=st.x*6.2831853, t=clockTime*.25;
          float y=st.y-.27-.12*sin(4.*x+t)-.065*cos(9.*x-t);
          float ray=.65+.22*sin(48.*x+sin(17.*x+t)*3.)+.13*cos(151.*x+t);
          float a=smoothstep(-.05,.025,y)*(1.-smoothstep(.025,.46,y));
          gl_FragColor=vec4(mix(vec3(.04,1.,.65),vec3(.53,.14,1.),smoothstep(.0,.3,y)),ray*a*.55);
          #include <colorspace_fragment>
        }`,
    }));
  curtain.geometry.translate(0, 166, 0);
  scene.add(curtain);
  return curtain;
}

function skyhaven(scene: THREE.Scene, terrain: Terrain, world: RAPIER.World, tops: THREE.Vector3[]) {
  const spawn = terrain.findSpawn();
  const count = 36;
  const stone = new THREE.MeshStandardMaterial({ flatShading:true });
  const roots = new THREE.InstancedMesh(new THREE.CylinderGeometry(1,.09,1,11), stone, count);
  const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,40), stone, count);
  const clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1),
    new THREE.MeshBasicMaterial({ color:0xeff6ff, transparent:true, opacity:.42, depthWrite:false }), count*4);
  const crowns = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1), stone, count*5);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const angle = i*2.399963;
    const distance = 54 + 81*Math.sqrt(i);
    const x = spawn.x + Math.cos(angle)*distance, z = spawn.z + Math.sin(angle)*distance;
    const r = 15 + (i*7 % 19);
    const y = Math.min(185, Math.max(78 + (i%6)*20, terrain.heightAt(x,z) + 55));
    tops.push(new THREE.Vector3(x,y,z));
    caps.setMatrixAt(i, m.makeScale(r,2,r).setPosition(x,y-1,z));
    caps.setColorAt(i, new THREE.Color(i%2 ? 0x7dd4a9 : 0xade2ac));
    roots.setMatrixAt(i, m.makeScale(r,r*1.35,r).setPosition(x,y-2-r*.675,z));
    roots.setColorAt(i, new THREE.Color(i%2 ? 0x766989 : 0x807fa4));
    world.createCollider(RAPIER.ColliderDesc.cylinder(1,r).setTranslation(x,y-1,z));
    for (let j = 0; j < 5; j++) {
      const a = angle+j*.46, h = 2+((i+j*3)%5);
      crowns.setMatrixAt(i*5+j, m.makeScale(3,h,3).setPosition(x+r*.78*Math.cos(a), y+h*.38, z+r*.78*Math.sin(a)));
      crowns.setColorAt(i*5+j, new THREE.Color(j%2 ? 0xffadbd : 0x46ada5));
      if (j < 4) clouds.setMatrixAt(i*4+j, m.makeScale(43,8+j*2,29)
        .setPosition(x+56*Math.cos(a*3), y*.37+j*1.8, z+56*Math.sin(a*3)));
    }
  }
  scene.add(roots, caps, clouds, crowns);
}
