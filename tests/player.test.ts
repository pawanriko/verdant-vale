import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Player } from '../src/gameplay/player.ts';
import { Companions, MOUNTS } from '../src/gameplay/companions.ts';
import { decodeProgress } from '../src/core/save.ts';
import type { Terrain } from '../src/world/terrain.ts';
import type { Input } from '../src/core/input.ts';

await RAPIER.init();
const dt = 1 / 60;

function fixture(y = 1) {
  const world = new RAPIER.World({ x: 0, y: -26, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  const player = new Player(world, new THREE.Vector3(0, y, 0), new THREE.Group());
  const intent = {
    pending: false, jumpHeldDown: false, running: false, resting: false,
    axis: { x: 0, y: 0 },
    consumeJump() { const pending = this.pending; this.pending = false; return pending; },
    moveAxis() { return this.axis; },
  };
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) { player.update(dt, intent as unknown as Input, 0); world.step(); }
  };
  return { world, player, intent, step };
}

test('all mount rigs summon only after unlock, flying mounts climb and dismount restores cape flight',()=>{
  const {world,player,intent,step}=fixture(25);
  try{
    const p=decodeProgress(null);
    const group=new THREE.Scene();
    const rides=new Companions(group,player,{heightAt:()=>0} as Terrain,p);
    rides.summon('nila');
    assert.equal(rides.riding,'');
    for(const [id,m] of Object.entries(MOUNTS)){
      p.thread.flags.push('mount-'+id);
      player.teleport(0,25,0);
      rides.summon(id);
      assert.equal(rides.riding,id);
      intent.jumpHeldDown=true;
      intent.axis.y=1;
      step(60);
      assert.equal(player.position.y>25,m.climb>0);
      assert.ok(player.horizontalSpeed>0);
      player.syncVisuals(1);rides.update(.2,2);
      group.updateMatrixWorld();
      group.traverse(o=>assert.ok(o.matrixWorld.elements.every(Number.isFinite)));
      rides.summon('');
      assert.equal(player.mount,null);
    }
  }finally{world.free()}
});

test('ground jump, held glide, fresh flap and exhaustion remain bounded', () => {
  const { world, player, intent, step } = fixture();
  try {
    step(60);
    assert.equal(player.flightMode, 'ground');
    intent.pending = true;
    intent.jumpHeldDown = true;
    step();
    assert.ok(player.verticalSpeed > 0);
    const energy = player.capeEnergy;
    step();
    assert.ok(energy - player.capeEnergy < player.tuning.flapCost);
    intent.pending = true;
    step();
    assert.ok(player.capeEnergy < energy - player.tuning.flapCost);
    assert.ok(player.verticalSpeed <= player.tuning.maxRiseSpeed);
    step(300);
    assert.ok(player.capeEnergy >= 0 && player.capeEnergy <= 1);
    assert.ok(player.horizontalSpeed <= player.tuning.maxHorizontalSpeed);
    assert.ok(player.verticalSpeed >= -player.tuning.maxFallSpeed);
  } finally { world.free(); }
});

test('exhausted airborne press stays buffered for landing; no airborne rest recharge', () => {
  const { world, player, intent, step } = fixture(100);
  try {
    player.tuning.glideDrain = 120;
    intent.jumpHeldDown = true;
    step();
    assert.equal(player.capeEnergy, 0);
    assert.equal(player.flightMode, 'fall');
    intent.resting = true;
    intent.pending = true;
    step(30);
    assert.equal(intent.pending, true);
    assert.equal(player.capeEnergy, 0);
    assert.ok(player.verticalSpeed >= -player.tuning.maxFallSpeed);
    let landed = false;
    for (let i = 0; i < 1000; i++) {
      step();
      if (player.isGrounded) { landed = true; break; }
    }
    assert.equal(landed, true);
    step();
    assert.equal(intent.pending, false);
    assert.ok(player.verticalSpeed > 0);
  } finally { world.free(); }
});

test('grounded resting recharges faster and public recharge clamps safely', () => {
  const { world, player, intent, step } = fixture(2);
  try {
    player.tuning.glideDrain = 120;
    intent.jumpHeldDown = true;
    step();
    intent.jumpHeldDown = false;
    for (let i = 0; i < 300 && !player.isGrounded; i++) step();
    assert.equal(player.isGrounded, true);
    const before = player.capeEnergy;
    step();
    const normal = player.capeEnergy - before;
    const restingBefore = player.capeEnergy;
    intent.resting = true;
    step();
    assert.ok(player.capeEnergy - restingBefore > normal);
    const valid = player.capeEnergy;
    player.rechargeCape(NaN);
    player.rechargeCape(Infinity);
    player.rechargeCape(-1);
    assert.equal(player.capeEnergy, valid);
    player.rechargeCape(100);
    assert.equal(player.capeEnergy, 1);
  } finally { world.free(); }
});

test('glide descends gently, release falls, wind and movement respect map bounds', () => {
  const { world, player, intent, step } = fixture(100);
  try {
    intent.jumpHeldDown = true;
    step(120);
    assert.equal(player.flightMode, 'glide');
    assert.ok(player.verticalSpeed >= -player.tuning.glideFallSpeed);
    intent.jumpHeldDown = false;
    step();
    assert.equal(player.flightMode, 'fall');
    player.teleport(489.9, 100, -489.9);
    intent.axis = { x: 1, y: 1 };
    intent.running = true;
    step(120);
    assert.ok(player.position.x <= 990 && player.position.z >= -990);
    player.teleport(1200, 300, -1200);
    assert.deepEqual(player.position.toArray(), [990, 220, -990]);
    intent.pending = true;
    step();
    assert.ok(player.position.y <= 220);
    assert.ok(player.verticalSpeed <= 0);
    assert.notEqual(player.flightMode, 'fly');
  } finally { world.free(); }
});

test('analog movement magnitude is retained and invalid steps do not mutate state', () => {
  const slow = fixture();
  const fast = fixture();
  try {
    slow.step(60); fast.step(60);
    slow.intent.axis.x = 0.25;
    fast.intent.axis.x = 1;
    slow.step(30); fast.step(30);
    assert.ok(slow.player.horizontalSpeed < fast.player.horizontalSpeed / 2);
    const before = slow.player.position.clone();
    slow.player.update(NaN, slow.intent as unknown as Input, 0);
    slow.player.update(0, slow.intent as unknown as Input, 0);
    assert.deepEqual(slow.player.position, before);
  } finally { slow.world.free(); fast.world.free(); }
});
