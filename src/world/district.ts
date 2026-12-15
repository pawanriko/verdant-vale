import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CAPITALS, type Sites } from './sites.ts';
import type { Terrain } from './terrain.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';
import { buildCapital } from './capital.ts';
import { buildCave } from './caverns.ts';
import { buildHeritage } from './heritage.ts';
import type { MapMarker } from '../ui/minimap.ts';
import type { Progress } from '../core/save.ts';

// Terrain-following lanes; bridge strips get physical decks above water.
function roads(scene:THREE.Scene,world:RAPIER.World,terrain:Terrain,s:Sites,i:number) {
  const vertices:number[]=[], indices:number[]=[], bridge:number[]=[];
  const hub=s.capital.clone(); hub.z+=62;
  const posts:THREE.Vector3[]=[];
  for (const [j,p] of [terrain.findSpawn(),s.temple,s.cave,s.house].entries()) {
    const end=p.clone(); end.z+=j===0?0:32;
    const bend=hub.clone().lerp(end,.5); bend.x+=35*Math.cos(i+j);
    const curve=new THREE.CatmullRomCurve3([hub,bend,end]);
    const count=Math.ceil(curve.getLength()/2);
    for(let k=0;k<=count;k++){
      const a=curve.getPoint(k/count), d=curve.getTangent(k/count);
      const offset=vertices.length/3;
      const crossing=Math.abs(a.x-riverCenterX(a.z))<36;
      for(const side of [-1,1]){
        const x=a.x+side*d.z*2.2, z=a.z-side*d.x*2.2;
        const y=Math.max(terrain.heightAt(x,z),crossing?riverSurfaceY(z)+1:-100)+.105;
        vertices.push(x,y,z);
        if (k%21===0 && side===1) posts.push(new THREE.Vector3(x,y,z));
      }
      if(k){
        const pair=[offset-2,offset-1,offset,offset,offset-1,offset+1];
        indices.push(...pair);
        if(crossing) bridge.push(...pair);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const path=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({
    color:[0xbfa477,0xd18a53,0x766c9d,0x87b3cb,0xf1c794][i],side:THREE.DoubleSide,roughness:.94,
  }));
  path.receiveShadow=true;
  scene.add(path);
  if(bridge.length)world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(vertices),new Uint32Array(bridge)));
  const pegs=new THREE.InstancedMesh(new THREE.CylinderGeometry(.08,.15,1.4,6),new THREE.MeshStandardMaterial({color:0x785042}),posts.length);
  const lights=new THREE.InstancedMesh(new THREE.OctahedronGeometry(.28),new THREE.MeshBasicMaterial({color:0xffe895}),posts.length);
  const m=new THREE.Matrix4();
  posts.forEach(({x,y,z},k)=>{
    pegs.setMatrixAt(k,m.makeTranslation(x,y+.64,z));
    lights.setMatrixAt(k,m.makeTranslation(x,y+1.48,z));
  });
  scene.add(pegs,lights);
}

export function district(scene:THREE.Scene,world:RAPIER.World,terrain:Terrain,s:Sites,i:number,p:Progress) {
  for(const {p:pos,radius,floating} of s.pads) if(floating){
    const base=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius*.27,36,24),
      new THREE.MeshStandardMaterial({color:0xc7bacd,flatShading:true}));
    base.position.copy(pos); base.position.y-=18;
    scene.add(base);
    world.createCollider(RAPIER.ColliderDesc.cylinder(2,radius).setTranslation(pos.x,pos.y-2,pos.z));
  }
  roads(scene,world,terrain,s,i);
  buildCapital(scene,world,i,s.capital);
  buildCave(scene,world,i,s.cave);
  const animate=buildHeritage(scene,world,i,s.temple,s.house);
  const places=[s.capital,s.cave,s.temple.clone(),s.house];
  places[2].y+=i===4?4.8:2.4;
  const tales=[
    `Welcome to ${CAPITALS[i]}. Lanterns mark the old roads.`,
    'A river sings below the stone. You found a crystal feather.',
    'The sanctum answers your chime. The shrine is now a waypoint.',
    ['A pressed leaf hides a little brass key. The family left by wind.',
     'A ledger lists a feast for a thousand missing swallows.',
     'Dust surrounds two fresh footprints. A moth lifts from the cradle.',
     'An unfinished letter waits for the thaw. It is addressed to Yuki.',
     'Grandmother’s ink! She charted this house when it still had wings.'][i],
  ];
  const markers:MapMarker[]=places.map(({x,z},j)=>({
    x,z,id:`site-${j}`,label:[CAPITALS[i],'Echo cavern','Temple of Winds','Silent manor'][j],
    color:['#ffbb68','#70edee','#ffdf80','#c4a0fc'][j],fastTravel:p.discoveries.includes(`site-${j}`),
  }));
  const rewards=places.slice(1).map((pos,j)=>{
    const gem=new THREE.Mesh(new THREE.OctahedronGeometry(.39),new THREE.MeshBasicMaterial({color:markers[j+1].color}));
    gem.position.copy(pos);
    if(j===0) gem.position.z-=7;
    gem.visible=!markers[j+1].fastTravel;
    scene.add(gem);
    return gem;
  });
  let nearHouse=false;
  function update(t:number,focus:THREE.Vector3,creak:()=>void) {
    animate(t,focus);
    const near=focus.distanceToSquared(s.house)<144;
    if(near&&!nearHouse) creak();
    nearHouse=near;
    rewards.forEach((gem,j)=>{
      gem.rotation.y=t*1.3;
      gem.position.y=places[j+1].y+1.6+Math.sin(t*1.6)*.18;
    });
    for(let j=0;j<places.length;j++){
      const marker=markers[j];
      if(marker.fastTravel || focus.distanceToSquared(places[j])>(j===0?29:j===1?9:6)**2)continue;
      marker.fastTravel=true;
      p.discoveries.push(marker.id!);
      if(j>0)rewards[j-1].visible=false;
      if(j===1)p.materials.feather++;
      if(j===3)p.materials.stone++;
      return tales[j];
    }
  }
  return {markers,update,places};
}
