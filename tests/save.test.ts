import test from 'node:test';
import assert from 'node:assert/strict';
import { blankThread, decodeProgress, defaultProfile, SaveStore, tieKnot, travel } from '../src/core/save.ts';
import { decodePreferences } from '../src/core/preferences.ts';

const fresh = {
  thread: blankThread(),
  version: 3, rev: 0, lights: [], tasks: [], cape: 'fern',
  profile: defaultProfile(), realm: 'valley', realmsVisited: ['valley'],
  xp: 0, currency: 0, materials: { feather: 0, bloom: 0, stone: 0 },
  talents: { swift: 0, wings: 0, deepLight: 0 },
  gear: { windCharm: false, stoneBoots: false, secondWind: false },
  shrines: [], notes: [], discoveries: [], sideQuests: [],
  raceBest: null, raceRings: [], raceBonuses: 0, waypoint: null, position: null, cosmeticsOwned: ['fern'], loot: [],
};

test('world gates are ordered and local discoveries survive a round trip', () => {
  const p = decodeProgress(JSON.stringify({version:3, realm:'snow', shrines:['shrine-2'], xp:130}));
  assert.equal(travel(p,1),false);
  assert.equal(tieKnot(p.thread),false);
  p.thread.flags.push('ready-0');
  assert.equal(tieKnot(p.thread),true);
  assert.equal(tieKnot(p.thread),false);
  assert.equal(travel(p,2),false);
  assert.equal(travel(p,1),true);
  assert.deepEqual(p.shrines,[]);
  p.loot.push('stone-1');
  const q = decodeProgress(JSON.stringify(p));
  assert.equal(travel(q,0),true);
  assert.deepEqual(q.shrines,['shrine-2']);
  assert.equal(q.realm,'snow');
  assert.equal(q.xp,130);
  assert.equal(travel(q,1),true);
  assert.deepEqual(q.loot,['stone-1']);
});

test('corrupt or future save falls back without throwing', () => {
  for (const raw of [null, '{', 'null', '[]', '{"version":3}']) {
    assert.deepEqual(decodeProgress(raw), fresh);
  }
});

test('save validates sequence, deduplicates lights and checks cosmetic unlock', () => {
  assert.deepEqual(
    decodeProgress(JSON.stringify({ version: 1, lights: ['light-0', 'light-0', 'bad', 5], tasks: ['star'], cape: 'dusk' })),
    { ...fresh, lights: ['light-0'] },
  );
  const migrated = decodeProgress(JSON.stringify({
    version: 1, lights: ['light-1'], tasks: ['lantern', 'spirit'], cape: 'amber',
  }));
  assert.deepEqual(migrated.tasks, ['lantern', 'spirit']);
  assert.equal(migrated.version, 3);
  assert.equal(migrated.cape, 'amber');
});

test('profile and realm fields are sanitized', () => {
  const decoded = decodeProgress(JSON.stringify({
    version: 2, lights: [], tasks: ['lantern'], cape: 'fern', realm: 'snow',
    realmsVisited: ['snow', 'snow', 'mars'],
    profile: { name: '  Pip\u0001leaf  ', character: 'starling', outfit: 'bad', hair: '#AABBCC', accessory: 'staff' },
  }));
  assert.equal(decoded.profile.name, 'Pipleaf');
  assert.equal(decoded.profile.character, 'starling');
  assert.match(decoded.profile.outfit, /^#[0-9a-f]{6}$/);
  assert.equal(decoded.profile.hair, '#aabbcc');
  assert.equal(decoded.profile.accessory, 'staff');
  assert.deepEqual(decoded.realmsVisited, ['snow']);
});

test('backup slot recovers corrupt primary and rotates on persist', () => {
  const backing = new Map<string, string>();
  const fake = {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => { backing.set(key, String(value)); },
    removeItem: (key: string) => { backing.delete(key); },
  };
  (globalThis as Record<string, unknown>).localStorage = fake;
  try {
    const good = JSON.stringify({
      version: 3, rev: 3, lights: ['light-1'], tasks: ['lantern'], cape: 'fern', xp: 42,
    });
    backing.set('verdant-vale-progress-v1', '{corrupt');
    backing.set('verdant-vale-progress-v1-backup', good);
    const save = new SaveStore();
    assert.equal(save.progress.xp, 42);
    assert.equal(save.progress.rev, 3);
    assert.equal(backing.get('verdant-vale-progress-v1'), good);
    save.progress.xp = 43;
    save.persist();
    assert.equal(JSON.parse(backing.get('verdant-vale-progress-v1-backup')!).xp, 42);
    const written = JSON.parse(backing.get('verdant-vale-progress-v1')!);
    assert.equal(written.xp, 43);
    assert.equal(written.rev, 4);
  } finally {
    delete (globalThis as Record<string, unknown>).localStorage;
  }
});

test('android preferences validate ranges and migrate legacy quality', () => {
  const decoded = decodePreferences(JSON.stringify({
    quality: 'low', fpsLimit: 144, renderScale: 9, cameraSensitivity: 99,
    grade: 'vivid', weatherMode: 'rain', volume: 0.4, map: false, music: false,
    controlLayout: { scale: 1.2, handedness: 'left' },
  }));
  assert.equal(decoded.quality, 'balanced');
  assert.equal(decoded.fpsLimit, 144);
  assert.equal(decoded.renderScale, 1.25);
  assert.equal(decoded.cameraSensitivity, 2);
  assert.equal(decoded.grade, 'vivid');
  assert.equal(decoded.weatherMode, 'rain');
  assert.equal(decoded.mapVisible, false);
  assert.equal(decoded.musicEnabled, false);
  assert.equal(decoded.controlLayout.handedness, 'left');
});

test('progression fields are clamped and comet cape requires ownership', () => {
  const decoded = decodeProgress(JSON.stringify({
    version: 3, lights: [], tasks: [], cape: 'comet', xp: -5, currency: 120.9,
    materials: { feather: 3, bloom: 9999, stone: 'x' },
    talents: { swift: 9, wings: 2, deepLight: -1 },
    gear: { windCharm: true },
    shrines: ['shrine-1', 'bad id', 'shrine-1'], notes: ['note-1'],
    raceBest: 42.5, waypoint: { x: 9999, z: -9999 }, position: { x: 9999, y: 9999, z: -9999 }, cosmeticsOwned: ['comet', 'nope'],
  }));
  assert.equal(decoded.xp, 0);
  assert.equal(decoded.currency, 120);
  assert.deepEqual(decoded.materials, { feather: 3, bloom: 999, stone: 0 });
  assert.deepEqual(decoded.talents, { swift: 3, wings: 2, deepLight: 0 });
  assert.equal(decoded.gear.windCharm, true);
  assert.deepEqual(decoded.shrines, ['shrine-1']);
  assert.equal(decoded.raceBest, 42.5);
  assert.deepEqual(decoded.waypoint, { x: 990, z: -990 });
  assert.deepEqual(decoded.position, { x: 990, y: 220, z: -990 });
  assert.equal(decodeProgress(JSON.stringify({ version: 3, position: { x: 'east', y: 1, z: 2 } })).position, null);
  assert.equal(decoded.cape, 'comet');
  const unowned = decodeProgress(JSON.stringify({ version: 3, lights: [], tasks: [], cape: 'comet' }));
  assert.equal(unowned.cape, 'fern');
});
