import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Progress } from '../core/save.ts';
import type { Terrain } from '../world/terrain.ts';
import type { Player } from './player.ts';

// THREAD-PLAN, phase 3. Movement values in metres/second, response in inverse seconds.
export interface MountMotion {
  speed: number; sprint: number; response: number; climb: number; sink: number;
}
interface Breed extends MountMotion {
  seat: number; beat: number; coat: number; trim: number; span: number;
}
export const MOUNTS = {
  nila:     { speed: 15, sprint: 1.2, response: 4, climb: 7, sink: 1.2, seat: 1.38, beat: 2.3, coat: 0x2466be, trim: 0x73ebff, span: 5 },
  deer:     { speed: 11, sprint: 1.3, response: 11, climb: 0, sink: 0, seat: 1.48, beat: 12, coat: 0xda7728, trim: 0xffce62, span: 0 },
  owl:      { speed: 12, sprint: 1.2, response: 7, climb: 6, sink: 1.5, seat: 1.46, beat: 4.6, coat: 0x775276, trim: 0xf9dab1, span: 2.9 },
  roc:      { speed: 18, sprint: 1.2, response: 5, climb: 9, sink: 1.9, seat: 1.66, beat: 3.2, coat: 0x658bbe, trim: 0xd8fbff, span: 4.4 },
  serpent:  { speed: 16, sprint: 1.25, response: 6, climb: 8, sink: 1.6, seat: 1.43, beat: 3.5, coat: 0x258da8, trim: 0xacf6ff, span: 0 },
  steed:    { speed: 14, sprint: 1.2, response: 8, climb: 7.5, sink: 1.7, seat: 1.58, beat: 4, coat: 0xf1e9ff, trim: 0x9275de, span: 3.1 },
  horse:    { speed: 13, sprint: 1.3, response: 9, climb: 0, sink: 0, seat: 1.58, beat: 11, coat: 0x984c35, trim: 0x402835, span: 0 },
  tortoise: { speed: 6, sprint: 1.4, response: 5, climb: 0, sink: 0, seat: 1.35, beat: 6, coat: 0x416e53, trim: 0xbdcb70, span: 0 },
} satisfies Record<string, Breed>;
type Id = keyof typeof MOUNTS;
const petTuning = { range: 10, interest: 2.8, response: 5, recall: 20, brightness: 6, reach: 8 };
const sides = [-1, 1];
const gold = 0xffc556, ink = 0x20203c, milk = 0xfff4d9;
const surface = new THREE.MeshStandardMaterial({vertexColors: true, flatShading: true, roughness: .78});
const v = (x: number, y: number, z: number) => new THREE.Vector3(x,y,z);

// Bake coloured parts once per moving joint rather than submitting each spot or feather.
class Joint extends THREE.Group {
  private parts: THREE.BufferGeometry[] = [];
  joint(x: number, y: number, z: number) {
    const pivot = new Joint();
    pivot.position.set(x,y,z);
    this.add(pivot);
    return pivot;
  }
  shape(g: THREE.BufferGeometry, tint: number) {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    const color = new THREE.Color(tint);
    const values = new Float32Array(flat.getAttribute('position').count * 3);
    for (let i=0; i<values.length; i+=3) color.toArray(values, i);
    flat.setAttribute('color', new THREE.BufferAttribute(values,3));
    this.parts.push(flat);
  }
  oval(c:number, x:number,y:number,z:number, w:number,h:number,d:number, pitch=0, roll=0) {
    this.shape(new THREE.DodecahedronGeometry(1,1).scale(w,h,d).rotateX(pitch).rotateZ(roll).translate(x,y,z), c);
  }
  rod(c:number, a:THREE.Vector3, b:THREE.Vector3, r:number, tip=0) {
    const axis = b.clone().sub(a);
    const centre = a.clone().lerp(b,.5);
    const g = new THREE.CylinderGeometry(tip,r,axis.length(),7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0,1,0),axis.normalize()));
    this.shape(g.translate(centre.x,centre.y,centre.z),c);
  }
  finish() {
    for (const child of this.children) if (child instanceof Joint) child.finish();
    if (!this.parts.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(this.parts,false)!,surface);
    mesh.castShadow = true;
    this.add(mesh);
    this.parts.length = 0;
  }
}

type Motion = (phase:number, stride:number, air:number)=>void;
function buildMount(id:Id) {
  const {coat, trim, seat, span, climb, beat} = MOUNTS[id];
  const manta = id==='nila', shell = id==='tortoise', dragon = id==='serpent';
  const bird = id==='owl'||id==='roc', hoof = !bird&&!manta&&!dragon&&!shell;
  const root = new Joint(), body = root.joint(0,seat,0);
  root.name = `mount-${id}`;
  const motions:Motion[] = [];
  const width = manta ? 1.5 : shell ? 1 : bird ? .83 : .49;
  body.oval(coat,0,-.53,0,width,.46,manta?1.9:1.14);
  body.oval(manta?trim:milk,0,-.72,0,width*.91,.29,manta?1.74:.96);
  if (shell) {
    body.oval(trim,0,-.68,0,1.12,.16,1.35);
    body.oval(coat,0,-.56,0,1.07,.55,1.31);
    for(let i=0;i<10;i++){
      const a = i*Math.PI/5;
      body.oval(i%2?0x608958:0x82a357,.75*Math.cos(a),-.25,.92*Math.sin(a),.26,.14,.31);
    }
  }
  const neckZ = dragon?-1.74:bird?-1.09:shell?-1.34:manta?-1.43:-1.04;
  const neckY = manta?-.48:shell?-.62:bird?-.03:.49;
  if (!manta) {
    body.rod(coat,v(0,-.55,-.61),v(0,neckY,neckZ),.42,.26);
    const head = body.joint(0,neckY,neckZ);
    head.oval(shell?trim:coat,0,0,0,bird?.62:.37,bird?.55:.38,bird?.53:.44);
    if (bird) {
      head.rod(gold,v(0,-.05,-.38),v(0,-.27,-.93),.2);
      for (let i=-2;i<=2;i++) body.oval(i%2?coat:trim,i*.17,-.52,1.17,.17,.09,.73,.13);
    } else if (!shell) {
      head.oval(dragon?trim:milk,0,-.13,-.32,.26,.21,.38,-.24);
      head.oval(ink,0,-.2,-.62,.21,.12,.1);
      if (!dragon) for (let i=0;i<6;i++) body.oval(trim,0,.46-i*.16,-.74+i*.07,.14,.23,.17);
    }
    for(const s of sides) {
      const x = s*(bird?.255:.27);
      if (bird) head.oval(trim,x,.02,-.36,.32,.36,.17);
      head.oval(gold,x,.04,bird?-.5:-.256,bird?.18:.081,bird?.2:.09,.075);
      head.oval(ink,x,.04,bird?-.55:-.29,bird?.115:.057,bird?.14:.064,.055);
      head.oval(milk,x+.023,.074,bird?-.6:-.34,.025,.025,.018);
      if (!shell) head.rod(trim,v(s*.23,.21,0),v(s*.48,.67,.24),.13);
      if (dragon||id==='deer') {
        head.rod(gold,v(.16*s,.22,0),v(.51*s,.98,.49),.081);
        for(let i=0;i<3;i++) head.rod(trim,v((.21+i*.09)*s,.34+i*.2,.08+i*.13),
          v((.49+i*.14)*s,.61+i*.19,-.09+i*.11),.05);
      }
      if(id==='deer') for(let i=0;i<5;i++) body.oval(milk,s*.41,-.39,.12*i,.042,.052,.052);
    }
    motions.push((p,k)=>{head.rotation.x=Math.sin(p-.6)*(.045+.09*k);head.rotation.y=.08*Math.sin(p*.43);});
  }
  for (const s of sides) {
    if(manta) {
      body.rod(trim,v(s*.79,-.48,-1.24),v(s*1.23,-.16,-2.37),.23);
      body.oval(ink,s*.84,-.43,-1.43,.22,.17,.14);
      body.oval(milk,s*.87,-.39,-1.53,.085,.08,.064);
      for(let i=0;i<7;i++) body.oval(trim,s*(.62+.24*Math.sin(i*.6)),-.16,-1+i*.3,.071,.045,.08);
    }
    if (span) {
      const wing = body.joint(s*width*.72,-.45,-.21);
      const reach = span-width*.72;
      const tip = wing.joint(s*reach*.48,0,.08);
      if (manta) {
        wing.oval(coat,s*.75,0,0,1.48,.235,1.39);
        tip.rod(coat,v(0,0,0),v(s*reach*.55,.11,1.01),.85);
        tip.oval(coat,s*.31,0,.19,1.05,.17,.94);
        // Flatten the outer lobe to keep a broad, ribbon-like silhouette.
        tip.scale.y=.28;
        tip.rod(trim,v(0,0,-.79),v(s*reach*.55,.11,1.01),.11);
      } else {
        wing.oval(coat,s*reach*.26,0,0,reach*.37,.21,.48);
        for(let i=0;i<10;i++){
          const outer = i>=5;
          const x = (i%5)*reach*.093;
          const len = .94-i*.046;
          (outer?tip:wing).oval(i%3?trim:coat,s*(x+.12),-.04,.33,.19*reach/2,.105,len,.05);
        }
      }
      motions.push((p,_,air)=>{
        const amp=(manta?.23:.46)*(.32+.68*air);
        wing.rotation.z=s*(.17+amp*Math.sin(p));
        tip.rotation.z=s*(amp*Math.sin(p-.82)-.12);
      });
    }
    if(hoof||shell) for (const f of sides) {
      const leg = body.joint(s*(shell?.67:.26),-.61,f*.59);
      const len = seat-.61;
      leg.rod(shell?trim:coat,v(0,0,0),v(0,-len+.08,0),shell?.24:.145,shell?.17:.084);
      leg.oval(ink,0,-len+.095,-.035,shell?.19:.116,.1,.16);
      motions.push((p,k,air)=>{
        const swing=Math.sin(p+(s*f<0?Math.PI:0));
        leg.rotation.x=swing*k*(shell?.27:.59)*(1-air)-air*.63;
        leg.position.y=-.61+Math.max(0,-swing)*k*.075;
      });
    }
    // Leather lines run from saddle grips to the bridle.
    const grip=v(s*.24,.25,-.28), bit=v(s*(manta?.82:.32),neckY-.12,neckZ);
    const sag=grip.clone().lerp(bit,.55); sag.y-=.13;
    body.rod(0x754039,grip,sag,.022,.022);
    body.rod(0x754039,sag,bit,.022,.022);
    body.oval(gold,bit.x,bit.y,bit.z,.072,.072,.072);
  }
  if(hoof||dragon||manta) {
    const count=dragon?13:manta?10:4;
    let tail = body.joint(0,-.42,manta?1.42:.79);
    for(let i=0;i<count;i++){
      const node=tail, r=(dragon?.48:manta?.145:.18)*(1-i/(count+1));
      const length=dragon?.39:manta?.32:.22;
      node.oval(hoof?trim:coat,0,0,length*.43,r,r,length*.9);
      if(dragon) node.rod(trim,v(0,r*.6,0),v(0,r*1.72,.19),r*.39);
      if(i===count-1&&!hoof) node.oval(trim,0,0,.22,.21,.075,.36);
      motions.push(p=>{
        node.rotation.y=Math.sin(p-i*.52)*(hoof?.14:.088);
        node.rotation.x=(hoof&&i===0?1.04:0)+Math.sin(p*.78-i*.54)*.044;
      });
      tail=node.joint(0,0,length);
    }
  }
  body.oval(0x60344a,0,-.084,0,.52,.138,.5);
  body.oval(gold,0,-.03,0,.456,.089,.44);
  body.oval(0x933f48,0,.013,0,.398,.086,.4);
  root.finish();
  let phase=0, stride=0, air=0;
  return {root, animate(dt:number,speed:number,flying:boolean) {
    stride=THREE.MathUtils.damp(stride,speed,8,dt);
    air=THREE.MathUtils.damp(air,flying?1:0,5,dt);
    phase+=beat*dt*(climb?.72+.28*air:.14+.86*stride);
    const bob=climb?.083*Math.sin(phase-.7):.056*stride*Math.sin(phase*2);
    body.position.y=seat+bob;
    for(const move of motions) move(phase,stride,air);
    return body.position.y+.1;
  }};
}

function buildPet(fox:boolean) {
  const root=new Joint();
  const coat=fox?0xf38237:0xffcb60;
  root.oval(coat,0,.28,0,.19,.19,.34);
  root.oval(fox?coat:milk,0,.44,-.24,.234,.214,.225);
  const wings:Joint[]=[];
  const tail=root.joint(0,.29,.21);
  if(fox) {
    tail.oval(coat,0,.13,.23,.145,.14,.32,-.5);
    tail.oval(milk,0,.25,.45,.106,.11,.164,-.5);
    root.oval(milk,0,.38,-.4,.16,.108,.135);
    root.oval(ink,0,.4,-.516,.05,.04,.037);
  }
  for(const s of sides){
    root.oval(ink,s*.104,.474,-.437,.035,.044,.031);
    root.rod(fox?ink:gold,v(s*.129,.54,-.22),v(s*.204,.79,-.17),fox?.107:.023);
    if(fox) for(const f of sides) root.oval(ink,s*.115,.119,f*.169,.068,.12,.08);
    else {
      const wing=root.joint(s*.094,.36,0);
      wing.oval(0x79cbce,s*.23,0,0,.29,.046,.31);
      wing.oval(milk,s*.3,0,-.18,.34,.059,.224);
      wing.oval(gold,s*.43,.05,-.17,.104,.028,.089);
      wings.push(wing);
    }
  }
  root.finish();
  return {root,animate(t:number,alert:boolean){
    tail.rotation.y=Math.sin(t*(alert?14:5))*(alert?.74:.39);
    wings.forEach((wing,i)=>wing.rotation.z=sides[i]*(.39+.71*Math.sin(t*19)));
  }};
}

export class Companions {
  private readonly scene:THREE.Scene;
  private readonly player:Player;
  private readonly terrain:Terrain;
  private readonly progress:Progress;
  private readonly mounts=new Map<Id,ReturnType<typeof buildMount>>();
  private readonly rescues=new Map<Id,ReturnType<typeof buildMount>>();
  private readonly pets=new Map<string,ReturnType<typeof buildPet>>();
  private readonly light=new THREE.PointLight(0xffdfa2,0,petTuning.reach);
  private readonly target=new THREE.Vector3();
  private loot:THREE.Object3D[]=[];
  private current:Id|''='';
  get riding():string {return this.current;}

  constructor(scene:THREE.Scene,player:Player,terrain:Terrain,progress:Progress) {
    this.scene=scene; this.player=player; this.terrain=terrain; this.progress=progress;
    scene.add(this.light);
  }

  summon(id:string):void {
    if(id===this.current) return;
    if(id && (!Object.hasOwn(MOUNTS,id)||!this.progress.thread.flags.includes('mount-'+id))) return;
    this.current=id as Id|'';
    this.player.mount=this.current?MOUNTS[this.current]:null;
    if(this.current&&!this.mounts.has(this.current)){
      const rig=buildMount(this.current);
      rig.root.scale.setScalar(0);
      this.mounts.set(this.current,rig);
      this.scene.add(rig.root);
    }
  }

  setRescue(id:string,position:THREE.Vector3|null):void {
    if(id!=='nila'&&id!=='roc') return;
    let rig=this.rescues.get(id);
    if(!position){if(rig) rig.root.visible=false;return;}
    if(!rig){
      rig=buildMount(id);
      rig.root.name='rescue-'+id;
      this.rescues.set(id,rig);
      this.scene.add(rig.root);
    }
    rig.root.visible=true;
    rig.root.position.copy(position);
  }

  update(dt:number,t:number):void {
    const player=this.player, mesh=player.mesh;
    let lift=0;
    const foot=player.tuning.halfHeight+player.tuning.radius;
    for(const [id,rig] of this.mounts){
      const root=rig.root, active=id===this.current;
      const scale=THREE.MathUtils.damp(root.scale.x,active?1:0,10,dt);
      root.visible=scale>.004;
      if(!root.visible) continue;
      root.scale.setScalar(scale);
      root.position.copy(mesh.position);
      root.position.y-=foot;
      root.rotation.y=mesh.rotation.y;
      const seat=rig.animate(dt,Math.min(1,player.horizontalSpeed/MOUNTS[id].speed),!!MOUNTS[id].climb&&!player.isGrounded);
      lift+=(seat+.55-foot)*scale;
    }
    mesh.position.y+=lift;
    for(const rig of this.rescues.values()) if(rig.root.visible) rig.animate(dt,0,false);
    this.updatePet(dt,t);
  }

  private updatePet(dt:number,t:number) {
    const {pet,petName}=this.progress.thread;
    for(const [id,rig] of this.pets) rig.root.visible=id===pet;
    if(pet!=='fox'&&pet!=='moth'){this.light.intensity=0;return;}
    const fox=pet==='fox';
    let rig=this.pets.get(pet);
    const fresh=!rig;
    if(!rig){
      rig=buildPet(fox);
      this.pets.set(pet,rig);
      this.scene.add(rig.root);
      this.scene.traverse(node=>{if(/^loot-\d+$/.test(node.name)&&!this.loot.includes(node)) this.loot.push(node);});
    }
    const root=rig.root, p=this.player.mesh.position, yaw=this.player.mesh.rotation.y;
    root.name=petName||pet;
    let nearest:THREE.Object3D|undefined, best=petTuning.range**2;
    for(const item of this.loot){
      if(!item.visible||this.progress.loot.includes(item.name)) continue;
      const dist=item.position.distanceToSquared(p);
      if(dist<best){best=dist;nearest=item;}
    }
    const dest=this.target;
    if(nearest) dest.copy(nearest.position).sub(p).setY(0).clampLength(0,petTuning.interest).add(p);
    else {
      const side=this.current?1.8:1.02;
      dest.set(p.x+side*Math.cos(yaw)+.68*Math.sin(yaw),p.y,p.z-side*Math.sin(yaw)+.68*Math.cos(yaw));
    }
    const ground=this.terrain.heightAt(dest.x,dest.z);
    const bounce=nearest?.22:.06;
    dest.y=fox?Math.max(ground,this.player.position.y-.92)+bounce*Math.abs(Math.sin(t*9)):
      Math.max(ground+.7,p.y+.32)+bounce*Math.sin(t*5);
    if(fresh||!this.light.intensity||root.position.distanceToSquared(dest)>petTuning.recall**2) root.position.copy(dest);
    const look=nearest?.position??dest;
    const dx=root.position.x-look.x,dz=root.position.z-look.z;
    const angle=(dx*dx+dz*dz>.03?Math.atan2(dx,dz):yaw)-root.rotation.y;
    root.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*(1-Math.exp(-9*dt));
    root.position.lerp(dest,1-Math.exp(-petTuning.response*dt));
    rig.animate(t,!!nearest);
    this.light.position.copy(root.position).y+=.65;
    this.light.color.set(nearest?gold:fox?0xffdfa2:0x9fffee);
    this.light.intensity=petTuning.brightness*(nearest?1.5+.4*Math.sin(t*9):1);
  }
}
