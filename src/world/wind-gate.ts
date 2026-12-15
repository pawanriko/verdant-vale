import * as THREE from 'three';
import { GATES, WORLDS, tieKnot, type Progress } from '../core/save.ts';
import type { Terrain } from './terrain.ts';
import type { MapMarker } from '../ui/minimap.ts';

export class WindGate {
  readonly position: THREE.Vector3;
  readonly marker: MapMarker;
  private readonly light = new THREE.MeshBasicMaterial({color:0xffdd88});
  private readonly list = document.createElement('nav');
  private readonly ring = new THREE.Group();
  constructor(scene: THREE.Scene, terrain: Terrain, anchor: THREE.Vector3, progress: Progress, go: (i:number)=>void) {
    const i = progress.thread.world;
    this.position = anchor.clone();
    if (i!==4) {
      this.position.z+=15;
      this.position.y = terrain.heightAt(this.position.x,this.position.z);
    }
    this.marker = {id:'gate',label:GATES[i],x:this.position.x,z:this.position.z,color:'#ffdc78'};
    const brass = new THREE.MeshStandardMaterial({color:0xdf9743,metalness:.62,roughness:.33});
    const arch = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.3,.22,8,48),brass);
    rim.position.y = 3;
    arch.add(rim);
    this.ring.position.y = 3;
    this.ring.add(new THREE.Mesh(new THREE.TorusGeometry(3,.055,6,48),this.light));
    for (let j=0;j<5;j++) {
      const stone = new THREE.Mesh(new THREE.OctahedronGeometry(.36), this.light);
      stone.position.set(3*Math.sin(j*1.257),3*Math.cos(j*1.257),0);
      this.ring.add(stone);
    }
    arch.add(this.ring);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(.26,.7,1,12),brass);
    bell.position.y=5.4;
    arch.add(bell);
    arch.position.copy(this.position);
    scene.add(arch);
    this.list.id='worlds';
    this.list.setAttribute('aria-label','Wind Map worlds');
    WORLDS.forEach((name,n)=>{
      const btn=document.createElement('button');
      btn.onclick=()=>go(n);
      btn.dataset.world=String(n);
      btn.textContent=name;
      this.list.append(btn);
    });
    document.querySelector('#full-map-panel')!.append(this.list);
    this.refresh(progress);
  }
  refresh(p:Progress) {
    const {world,knots}=p.thread;
    this.light.color.set(world<knots?'#88ffff':'#ffdd88');
    this.list.querySelectorAll('button').forEach((b,n)=>{
      b.disabled=n>knots || n===world;
      b.setAttribute('aria-current',String(n===world));
      b.textContent=WORLDS[n]+(n>knots?` · ${GATES[n-1]}`:'');
    });
    this.marker.fastTravel = world<knots;
    document.body.classList.toggle('restored',world<knots);
  }
  update(t:number) { this.ring.rotation.z = t*.23; }
  activate(p:Progress) {
    if (!tieKnot(p.thread)) return false;
    this.refresh(p);
    return true;
  }
}
