import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeProgress, travel, tieKnot } from '../src/core/save.ts';
import { currentBeat, finishBeat, RIDES, ROUTES } from '../src/tasks/chapters.ts';

test('all chapters resume after every step and award the eight rides before free roam',()=>{
  let p=decodeProgress(null);
  for(const [world,beats] of ROUTES.entries()){
    if(world)assert.ok(travel(p,world));
    for(const b of beats){
      assert.equal(currentBeat(p.thread)?.target,b.target);
      if(b.target==='gate')break;
      assert.equal(tieKnot(p.thread),false);
      assert.ok(finishBeat(p.thread,b.target));
      assert.equal(finishBeat(p.thread,b.target),false);
      p=decodeProgress(JSON.stringify(p));
    }
    assert.ok(tieKnot(p.thread));
    assert.equal(currentBeat(p.thread),null);
  }
  for(const id of Object.keys(RIDES))assert.ok(p.thread.flags.includes('mount-'+id));
  assert.ok(travel(p,0));
  assert.equal(currentBeat(p.thread),null);
});
