import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Player } from '../gameplay/player.ts';
import type { Terrain } from './terrain.ts';
import type { Sites } from './sites.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';

const { sin, cos, PI } = Math;
const { smoothstep, lerp, damp } = THREE.MathUtils;
const sides = [-1, 1];
const cream = 0xffedc0, ink = 0x292336, amber = 0xe89032;

function batch(scene: THREE.Scene, glow: boolean, capacity: number) {
  const mesh = new THREE.InstancedMesh(
    glow ? new THREE.OctahedronGeometry() : new THREE.IcosahedronGeometry(),
    glow ? new THREE.MeshBasicMaterial() : new THREE.MeshStandardMaterial({ flatShading: true }),
    capacity,
  );
  mesh.name = glow ? 'wildlife-light' : 'wildlife';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; // Only nearby animals enter the moving batches.
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

export class Wildlife {
  readonly guidePosition = new THREE.Vector3();
  readonly counts = { herds: 0, deer: 0, foxes: 0, turtles: 0, fireflies: 0, moths: 0, flocks: 3, birds: 21 };
  private readonly terrain: Terrain;
  private readonly sites: Sites;
  private readonly fur: THREE.InstancedMesh;
  private readonly light: THREE.InstancedMesh;
  private readonly root = new THREE.Object3D();
  private readonly part = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly herds: THREE.Vector3[] = [];
  private readonly turtles: THREE.Vector3[] = [];
  private readonly lights: THREE.Vector3[] = [];
  private readonly scatter = new Float32Array(4);
  private gathering = false;
  private gathered = 0;
  private kind = '';
  private readonly start = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private distance = 0;
  private travelled = 0;
  private speed = 0;
  private stride = 0;

  constructor(scene: THREE.Scene, world: RAPIER.World, terrain: Terrain, sites: Sites, index: number, loot: THREE.Vector3[]) {
    this.terrain = terrain;
    this.sites = sites;
    const spawn = terrain.findSpawn();
    const anchors = [spawn, sites.capital, sites.house, sites.temple, sites.cave, ...loot.slice(0, 12)];
    for (const [i, p] of anchors.entries()) {
      const radius = i === 1 ? 101 : i > 1 && i < 5 ? 69 : 24;
      for (let j = 0; j < 12; j++) {
        const a = index + i * 2.4 + j * PI / 6;
        const x = p.x + radius * sin(a), z = p.z + radius * cos(a);
        if (Math.abs(x - riverCenterX(z)) < 56 || terrain.builtUp(x,z)) continue;
        const center = new THREE.Vector3(x, terrain.heightAt(x,z), z);
        if (this.herds.some(h => h.distanceToSquared(center) < 50 ** 2)) continue;
        this.herds.push(center);
        break;
      }
    }
    for (let i = 0; i < 15; i++) {
      const z = i ? (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 112 : spawn.z;
      const x = riverCenterX(z) + (i % 2 ? 12 : -12), y = riverSurfaceY(z);
      const p = new THREE.Vector3(x, y, z);
      if (this.turtles.some(q => q.distanceToSquared(p) < 12 ** 2)) continue;
      this.turtles.push(p);
      // The crown stays level with the fixed landing surface throughout the paddle cycle.
      world.createCollider(RAPIER.ColliderDesc.cylinder(.48, 1.22).setTranslation(x, y + .16, z).setFriction(1));
    }
    this.lights.push(...anchors, ...this.herds, ...this.turtles);
    this.counts.herds = this.counts.foxes = this.herds.length;
    this.counts.deer = this.herds.length * 4;
    this.counts.turtles = this.turtles.length;
    this.counts.fireflies = this.lights.length * 10;
    this.counts.moths = this.lights.length * 3;
    this.fur = batch(scene, false, this.herds.length * 110 + this.turtles.length * 12 + 256);
    this.light = batch(scene, true, this.lights.length * 19 + 128);
  }

  guide(kind: string, from: THREE.Vector3, to: THREE.Vector3): void {
    this.kind = kind;
    this.start.copy(from);
    this.end.copy(to);
    this.guidePosition.copy(from);
    this.distance = Math.hypot(to.x - from.x, to.z - from.z);
    this.travelled = this.speed = this.stride = this.scatter[3] = 0;
  }

  festival(): void { this.gathering = true; }

  private floor(x: number, z: number) {
    const y = this.terrain.heightAt(x,z);
    return Math.abs(x - riverCenterX(z)) < 40 ? Math.max(y, riverSurfaceY(z)) : y;
  }

  private pose(x: number, y: number, z: number, yaw: number, size = 1) {
    this.root.position.set(x,y,z);
    this.root.rotation.y = yaw;
    this.root.scale.setScalar(size);
    this.root.updateMatrix();
  }

  private shape(color: number, x: number, y: number, z: number, w: number, h: number, d: number,
    roll = 0, pitch = 0, glow = false) {
    const mesh = glow ? this.light : this.fur;
    this.part.position.set(x,y,z);
    this.part.rotation.set(pitch,0,roll);
    this.part.scale.set(w,h,d);
    this.part.updateMatrix();
    mesh.setMatrixAt(mesh.count, this.part.matrix.premultiply(this.root.matrix));
    mesh.setColorAt(mesh.count++, this.tint.setHex(color));
  }

  private runner(fox: boolean, phase: number, gait: number, stag: boolean, guide = false) {
    const coat = fox ? 0xd65023 : guide ? 0xffb63a : amber;
    const lift = Math.abs(sin(phase)) * gait * .16;
    const hip = (fox ? .51 : 1.04) + lift;
    const nod = (fox ? .18 : .78) + .065 * sin(phase - .6) - (1-gait) * .22;
    const head = hip + nod;
    this.shape(coat,0,hip,0,.4,.44,.89);
    this.shape(cream,0,hip-.11,.44,.32,.35,.47);
    this.shape(coat,0,hip+nod*.5,.59,.28,.31+nod*.4,.31,0,.42);
    this.shape(coat,0,head,.81,.34,.34,.43);
    this.shape(cream,0,head-.08,1.1,.21,.17,.27);
    this.shape(ink,0,head-.04,1.32,.1,.085,.09);
    for (const s of sides) {
      this.shape(coat,s*.21,head+.26,.74,.115,.28,.12,-s*.4);
      this.shape(ink,s*.215,head+.045,1.02,.061,.07,.06);
      if (stag) {
        this.shape(cream,s*.28,head+.52,.74,.065,.52,.065,-s*.42,-.28,guide);
        this.shape(cream,s*.42,head+.62,.8,.055,.27,.055,-s*.87,.4,guide);
      }
      for (const f of sides) {
        const swing = s * f * sin(phase) * gait * .68;
        this.shape(fox ? ink : 0x874120,s*.2,hip*.49,f*.48 - sin(swing)*hip*.48,
          .099,hip*.6,.115,0,swing);
      }
    }
    const flick = .24 * sin(phase - .9);
    this.shape(coat,flick,hip+.11,-.86,.24,.27,fox ? .68 : .26,0,.24);
    if (fox) this.shape(cream,flick*1.6,hip+.26,-1.37,.17,.18,.32,0,.24);
    if (guide) this.shape(0xffed89,0,head+.18,1.13,.11,.18,.1,0,0,true);
  }

  private turtle(t: number) {
    this.shape(0x265953,0,.07,0,1.91,.65,2.07);
    this.shape(0x709d51,0,.47,0,1.56,.2,1.56);
    const y = .28 + .09 * sin(t);
    this.shape(0x91b86b,0,y,1.9,.52,.44,.69);
    for (const s of sides) {
      this.shape(ink,s*.33,y+.13,2.18,.083,.1,.092);
      for (const f of sides) {
        this.shape(0x4c886e,s*1.47,-.06,f*.98,.75,.16,.4,s*.29*sin(t*1.6+f));
        this.shape(0xc6cd6d,s*.64,.59,f*.53,.44,.06,.42);
      }
    }
  }

  private moth(phase: number) {
    this.shape(0xffec91,0,0,0,.055,.06,.2,0,0,true);
    const a = .42 + .87 * sin(phase);
    for (const s of sides)
      this.shape(0x86fff4,s*.18*cos(a),.18*sin(a),0,.23,.05,.19,s*a,0,true);
  }

  private birds(id: number, t: number, dt: number, player: Player, x: number, y: number, z: number,
    yaw: number, flight: number, perchX = 0, perchZ = 0) {
    const guide = id === 3;
    let hit = false;
    const burst = this.scatter[id];
    for (let i = 0; i < 7; i++) {
      const rank = Math.ceil(i/2), side = i%2 ? 1 : -1;
      const spread = guide && !i ? 0 : smoothstep(burst,0,1.9) * (1-smoothstep(burst,2.12,2.4));
      const lateral = side * (rank*1.85 + spread*(5+rank));
      const back = rank*1.47 + spread * sin(i*4)*6;
      const bx = x + lerp((i-3)*perchX, lateral*cos(yaw)-back*sin(yaw), flight) + (1-flight)*side*spread*7;
      const bz = z + lerp((i-3)*perchZ, -lateral*sin(yaw)-back*cos(yaw), flight);
      const phase = t*8 - rank*.53 + side*.22;
      const by = guide && !i ? y : Math.max(this.floor(bx,bz)+.3, y + flight*.18*sin(phase*.5) + spread*(4+i));
      const p = player.position;
      if (!player.isGrounded && (bx-p.x)**2+(by-p.y)**2+(bz-p.z)**2 < 10) hit = true;
      this.pose(bx,by,bz,yaw + side*spread,guide ? 1.32 : 1);
      this.shape(cream,0,0,0,.23,.235,.59);
      this.shape(guide ? amber : 0x255471,0,.15,.39,.2,.21,.25);
      this.shape(0xffb43e,0,.12,.64,.085,.08,.19,0,0,guide);
      const flap = Math.max(flight,spread);
      const a = lerp(-1.29,.16 + .77*sin(phase)*smoothstep(sin(t*1.9),-.9,.35),flap);
      for (const s of sides) {
        this.shape(guide ? 0xffdc74 : 0x284561,s*(.15+.45*cos(a)),.09+.45*sin(a)*flap,-.09,
          .56,.085,.32,s*a,0,guide);
      }
    }
    this.scatter[id] = hit && burst <= 0 ? 2.4 : Math.max(0,burst-dt);
  }

  private flocks(t: number, dt: number, player: Player) {
    if (this.gathering) this.gathered = Math.min(1,this.gathered+dt/14);
    const gather = smoothstep(this.gathered,0,1);
    const { capital, house } = this.sites;
    for (let i = 0; i < 3; i++) {
      const base = i === 2 ? house : capital;
      const side = i === 0 ? -1 : 1;
      const cycle = (t+i*13)%42;
      const flight = smoothstep(Math.min(cycle,36-cycle),0,5);
      const a = 2*PI*Math.min(1,cycle/36);
      const orbit = t*.31 + i*2*PI/3;
      const x = lerp(base.x + (i === 2 ? 0 : side*28) + 64*sin(a),capital.x+36*sin(orbit),gather);
      const z = lerp(base.z + (i === 2 ? 0 : 44) + 57*(1-cos(a)),capital.z+36*cos(orbit),gather);
      const y = lerp(base.y + (i === 2 ? 8.74 : 6.02) + flight*(19+3*sin(a*2)),capital.y+36+i*5,gather)
        + 55*sin(PI*gather);
      if ((x-player.position.x)**2 + (z-player.position.z)**2 > 290**2) {
        this.scatter[i] = 0;
        continue;
      }
      const yaw = Math.atan2(lerp(cos(a),cos(orbit),gather),lerp(sin(a),-sin(orbit),gather));
      this.birds(i,t,dt,player,x,y,z,yaw,
        Math.max(flight,gather),i === 2 ? 0 : 4,i === 2 ? 1.7 : 0);
    }
  }

  private lead(t: number, dt: number, player: Player) {
    const p = player.position, q = this.guidePosition;
    const yaw = Math.atan2(this.end.x-this.start.x,this.end.z-this.start.z);
    const dx = sin(yaw), dz = cos(yaw);
    const lag = (q.x-p.x)*dx + (q.z-p.z)*dz;
    const pace = this.kind === 'flock' ? 20 : 12;
    const lateral = (q.x-p.x)*dz - (q.z-p.z)*dx;
    const wait = smoothstep(Math.hypot(Math.max(0,lag),lateral),10,22);
    this.speed = damp(this.speed,pace*(1-wait),5,dt);
    const step = Math.min(this.distance-this.travelled,this.speed*dt);
    this.travelled += step;
    this.stride += step*1.45;
    const f = this.distance ? this.travelled/this.distance : 1;
    q.lerpVectors(this.start,this.end,f);
    const ground = this.floor(q.x,q.z);
    q.y = this.kind === 'deer' ? ground : Math.max(ground,q.y) + (this.kind === 'flock' ? 5 : 1.8);
    if (p.distanceToSquared(q) > 300**2) return;
    if (this.kind === 'flock') {
      this.birds(3,t,dt,player,q.x,q.y,q.z,yaw,1);
    } else if (this.kind === 'deer') {
      for (let i = -1; i <= 1; i++) {
        const x = q.x + i*2*dz - Math.abs(i)*3*dx, z = q.z - i*2*dx - Math.abs(i)*3*dz;
        this.pose(x,this.floor(x,z),z,yaw,i ? .9 : 1.22);
        this.runner(false,this.stride+i+.16*sin(t*2),Math.min(1,step/Math.max(.001,dt*5)),!i,true);
      }
    } else {
      for (let i = 0; i < 15; i++) {
        const a = t*1.8 + i*2.4;
        const x = q.x+sin(a)*1.35-i*.38*dx, z = q.z+cos(a)*1.35-i*.38*dz;
        if (!i) this.pose(q.x,q.y,q.z,yaw,2.4);
        else this.pose(x,Math.max(this.floor(x,z)+.6,q.y+cos(a*1.4)),z,yaw,1.7);
        this.moth(t*19+i);
      }
    }
  }

  update(t: number, dt: number, player: Player): void {
    this.fur.count = this.light.count = 0;
    const p = player.position;
    if(this.gathering && p.distanceToSquared(this.sites.capital)<180**2) {
      const c=this.sites.capital;
      for(let j=0;j<6;j++){
        const a=t*.35+j*PI/3;
        this.pose(c.x+7*sin(a),c.y+.08,c.z+14+6*cos(a),a+PI/2,1);
        this.runner(j%3===1,a*12,.6,j%3===0);
      }
      for(let j=0;j<75;j++){
        const age=(t*.46+Math.floor(j/25)*.32)%1;
        const r=10*(1-(1-age)**3),a=j*2.4;
        this.pose(c.x+Math.floor(j/25)*14-14+r*sin(a),c.y+21+r*cos(a)-age*age*6,c.z+3+3*sin(a*4),0,1);
        this.shape([0xffcd62,0xb1ffeb,0xff9973][j%3],0,0,0,.19*(1-age),.35*(1-age),.19*(1-age),0,0,true);
      }
    }
    for (const [i, h] of this.herds.entries()) {
      if (p.distanceToSquared(h) > 155**2) continue;
      for (let j = 0; j < 5; j++) {
        const fox = j === 4;
        const phase = t*(fox ? .51 : .16) + i*4 + j*.62;
        const a = phase + (fox ? .23 : .97)*sin(phase);
        const r = fox ? 18 : 8+j*1.35;
        let x = h.x+r*sin(a), z = h.z+r*cos(a);
        const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz);
        if(d<7 && d>.001){
          const retreat=3*(1-smoothstep(d,0,7));
          x+=dx/d*retreat; z+=dz/d*retreat;
        }
        this.pose(x,this.floor(x,z),z,a+PI/2,fox ? .84 : j === 3 ? .74 : 1);
        this.runner(fox,a*(fox ? 26 : 21),fox ? 1 : .36*(1+cos(phase)),j === 0);
      }
    }
    for (const [i, q] of this.turtles.entries()) {
      if (p.distanceToSquared(q) > 165**2) continue;
      this.pose(q.x,q.y,q.z,i*2.4);
      this.turtle(t*1.7+i);
    }
    for (const [i,h] of this.lights.entries()) {
      if (p.distanceToSquared(h) > 78**2) continue;
      for (let j = 0; j < 13; j++) {
        const a = t*.47+j*2.4+i;
        const x = h.x+(3+j*.52)*sin(a), z = h.z+(4+j*.45)*cos(a);
        const y = Math.max(h.y,this.floor(x,z))+1.65+.83*sin(a*3.2);
        this.pose(x,y,z,a+PI/2);
        if (j < 3) this.moth(t*20+j);
        else {
          const r = .065+.041*sin(t*3+j*7);
          this.shape(0xfffc78,0,0,0,r,r,r,0,0,true);
        }
      }
    }
    this.flocks(t,dt,player);
    if (this.kind) this.lead(t,dt,player);
    for (const mesh of [this.fur,this.light]) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.clearUpdateRanges();
      mesh.instanceColor!.addUpdateRange(0,mesh.count*3);
      mesh.instanceColor!.needsUpdate = true;
    }
  }
}
