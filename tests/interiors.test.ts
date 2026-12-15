import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Player } from '../src/gameplay/player.ts';
import type { Input } from '../src/core/input.ts';
import { buildCapital } from '../src/world/capital.ts';
import { buildCave } from '../src/world/caverns.ts';
import { buildHeritage } from '../src/world/heritage.ts';

await RAPIER.init();
test('Aira can walk through each southern entrance without jumping or teleporting',()=>{
  for(let i=0;i<5;i++){
    const scene=new THREE.Scene();
    const world=new RAPIER.World({x:0,y:-26,z:0});
    try {
      world.createCollider(RAPIER.ColliderDesc.heightfield(192,192,new Float32Array(193*193),{x:1000,y:1,z:1000}));
      buildCapital(scene,world,i,new THREE.Vector3());
      buildCave(scene,world,i,new THREE.Vector3(120,0,0));
      buildHeritage(scene,world,i,new THREE.Vector3(240,0,0),new THREE.Vector3(360,0,0));
      const player=new Player(world,new THREE.Vector3(0,1,60),new THREE.Group());
      const input={moveAxis:()=>({x:0,y:1}),consumeJump:()=>false,running:true} as unknown as Input;
      for(const [x,start,end] of [[0,60,-21],[120,35,-6],[240,32,1],[360,15,1]]){
        player.teleport(x,1,start);
        world.step();
        for(let n=0;n<1000 && player.position.z>end;n++){
          player.update(1/60,input,0);world.step();
        }
        assert.ok(player.position.z<=end,`world ${i}, entrance ${x}, stopped at ${player.position.toArray()}`);
      }
    } finally {world.free()}
  }
});
