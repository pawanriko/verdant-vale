const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  await context.addInitScript(() => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify({
      quality: 'balanced', fpsLimit: 0, renderScale: 0.7, adaptiveResolution: false,
      shadows: true, effects: false, grade: 'natural', weatherMode: 'clear',
      lockTime: true, timeOfDay: 0.42, dayLength: 600, mapVisible: true,
      muted: true, controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
    }));
    localStorage.removeItem('verdant-vale-progress-v1');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  page.on('requestfailed', r => errors.push(`request: ${r.url()}`));
  const results = [];
  const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail: String(detail) });
  const ev = s => page.evaluate(s);
  const tapButton = async name => {
    const box = await page.getByRole('button', { name }).boundingBox();
    if (!box) throw new Error(`missing button ${name}`);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const teleportNear = async expr => {
    await ev(`(() => { const p = ${expr}; window.__vv.player.teleport(p.x, p.y + 1, p.z); })()`);
    await page.waitForTimeout(350);
  };

  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  check('exploration layer exists', await ev(() => !!window.__vv.exploration));
  const counts = await ev(() => ({
    shrines: __vv.exploration.shrines.length,
    notes: __vv.exploration.notes.length,
    loot: __vv.exploration.loot.length,
    rings: __vv.exploration.raceRings.length,
  }));
  check('POI counts', counts.shrines === 5 && counts.notes === 4 && counts.loot === 10 && counts.rings === 6, JSON.stringify(counts));

  // Shrines: kindle all five through real Interact taps.
  for (let i = 0; i < 5; i++) {
    await teleportNear(`window.__vv.exploration.shrines[${i}].position`);
    await tapButton('Interact');
    await page.waitForTimeout(450);
  }
  const shrineState = await ev(() => ({
    lit: __vv.journey.save.progress.shrines.length,
    quests: __vv.journey.save.progress.sideQuests,
    currency: __vv.journey.save.progress.currency,
    xp: __vv.journey.save.progress.xp,
  }));
  check('5 shrines kindled + quest reward', shrineState.lit === 5 && shrineState.quests.includes('shrines'), JSON.stringify(shrineState));
  await page.screenshot({ path: shot('world-shrine.jpg'), type: 'jpeg', quality: 88 });

  // Note: read it, message shows lore.
  await teleportNear('window.__vv.exploration.notes[0].position');
  await tapButton('Interact');
  await page.waitForTimeout(450);
  const noteState = await ev(() => ({
    notes: __vv.journey.save.progress.notes,
    message: __vv.journey.message,
  }));
  check('note read via Interact', noteState.notes.length >= 1 && noteState.message.length > 0, JSON.stringify(noteState));

  // Loot by walking onto it.
  const matsBefore = await ev(() => Object.values(__vv.journey.save.progress.materials).reduce((a, b) => a + b, 0));
  await teleportNear('window.__vv.exploration.loot[0].position');
  await page.waitForTimeout(700);
  const matsAfter = await ev(() => Object.values(__vv.journey.save.progress.materials).reduce((a, b) => a + b, 0));
  check('loot pickup grants material', matsAfter > matsBefore, `${matsBefore}->${matsAfter}`);

  // Discoveries: cave + village.
  const discBefore = await ev(() => __vv.journey.save.progress.discoveries.length);
  await teleportNear('window.__vv.exploration.cavePosition');
  await page.waitForTimeout(700);
  await teleportNear('window.__vv.exploration.villagePosition');
  await page.waitForTimeout(700);
  const discAfter = await ev(() => __vv.journey.save.progress.discoveries.length);
  check('cave/village discoveries recorded', discAfter > discBefore, `${discBefore}->${discAfter}`);
  await page.screenshot({ path: shot('world-village.jpg'), type: 'jpeg', quality: 88 });

  // Boat: board, sail upstream, disembark.
  await teleportNear('window.__vv.exploration.getBoatPosition()');
  await tapButton('Interact');
  await page.waitForTimeout(500);
  const boating1 = await ev(() => window.__vv.exploration.boating);
  const boatZ0 = await ev(() => window.__vv.exploration.getBoatPosition().z);
  await ev("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW'}))");
  await page.waitForTimeout(1600);
  await ev("window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW'}))");
  const boatZ1 = await ev(() => window.__vv.exploration.getBoatPosition().z);
  check('boat boards and sails', boating1 === true && Math.abs(boatZ1 - boatZ0) > 2, `${boating1} z ${boatZ0?.toFixed?.(1)}->${boatZ1?.toFixed?.(1)}`);
  await page.screenshot({ path: shot('world-boat.jpg'), type: 'jpeg', quality: 88 });
  await tapButton('Interact');
  await page.waitForTimeout(500);
  check('boat disembarks', (await ev(() => window.__vv.exploration.boating)) === false);
  await page.waitForTimeout(1500);

  // Mount: teleport to a grazer, tap Interact, check riding state + visual lift.
  await ev(() => {
    const a = window.__vv.life.animals[0];
    window.__vv.player.teleport(a.x, window.__vv.terrain.heightAt(a.x, a.z) + 1, a.z);
  });
  await page.waitForTimeout(350);
  await tapButton('Interact');
  await page.waitForTimeout(600);
  const mount = await ev(() => ({
    mounted: !!window.__vv.mountedAnimal,
    lift: window.__vv.traveller.group.position.y - window.__vv.player.position.y,
  }));
  check('mount grazer via Interact', mount.mounted && mount.lift > 0.4, JSON.stringify(mount));
  await page.screenshot({ path: shot('world-mount.jpg'), type: 'jpeg', quality: 88 });
  await tapButton('Interact');
  await page.waitForTimeout(400);
  check('dismount grazer', !(await ev(() => !!window.__vv.mountedAnimal)));

  // Race: pass ring 0 then ring 1.
  await teleportNear('window.__vv.exploration.raceRings[0]');
  await page.waitForTimeout(700);
  const race1 = await ev(() => window.__vv.sideQuests?.raceNext);
  check('race starts and passes ring 0', race1 === 1, race1);
  await teleportNear('window.__vv.exploration.raceRings[1]');
  await page.waitForTimeout(700);
  const race2 = await ev(() => window.__vv.sideQuests?.raceNext);
  check('race advances to ring 2', race2 === 2, race2);
  await page.screenshot({ path: shot('world-race.jpg'), type: 'jpeg', quality: 88 });

  // Fast travel: unlock lantern landmark in save, then click its full-map marker.
  await ev(() => {
    if (!window.__vv.journey.save.progress.tasks.includes('lantern')) {
      window.__vv.journey.save.progress.tasks.push('lantern');
      window.__vv.journey.save.persist();
    }
  });
  await page.locator('#minimap-button').tap();
  await page.waitForTimeout(600);
  const travel = await ev(() => {
    const canvas = document.querySelector('#full-map-canvas');
    const rect = canvas.getBoundingClientRect();
    const lm = window.__vv.journey.landmarks[0].position;
    const x = rect.x + ((lm.x / 1000 + 0.5) * rect.width);
    const y = rect.y + ((lm.z / 1000 + 0.5) * rect.height);
    return { x, y };
  });
  await page.mouse.click(travel.x, travel.y);
  await page.waitForTimeout(900);
  const travelled = await ev(() => {
    const lm = window.__vv.journey.landmarks[0].position;
    const p = window.__vv.player.position;
    return Math.hypot(p.x - lm.x, p.z - lm.z);
  });
  check('fast travel via full-map marker click', travelled < 25, travelled.toFixed(1));
  await page.keyboard.press('Escape');

  const failures = results.filter(r => !r.pass);
  console.log(JSON.stringify({ total: results.length, passed: results.length - failures.length, failures, errors }, null, 2));
  await browser.close();
  if (failures.length || errors.length) process.exitCode = 2;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
