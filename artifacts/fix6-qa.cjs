const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);
const baseSettings = {
  quality: 'balanced', fpsLimit: 0, renderScale: 0.8, adaptiveResolution: false,
  shadows: true, effects: false, bloomStrength: 0.4, grade: 'natural', weatherMode: 'clear',
  lockTime: true, timeOfDay: 0.42, dayLength: 600, mapVisible: true,
  muted: true, controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
};
(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};
  async function enter(page, mobile) {
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(500);
  }
  const seed = async c => c.addInitScript(s => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
    localStorage.removeItem('verdant-vale-progress-v1');
    localStorage.removeItem('verdant-vale-progress-v1-backup');
  }, baseSettings);
  const wire = (page, name) => {
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`${name} req: ${r.url()}`));
  };

  // Deterministic fixed-step gait continuity across mount + speed switch.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desktop');
    await enter(page, false);
    results.gait = await page.evaluate(() => {
      const animal = __vv.life.animals[0];
      const player = __vv.player.position;
      animal.x = player.x; animal.z = player.z;
      const dt = 1 / 60;
      const leg = [];
      let speedAtEnd = 0;
      __vv.life.setRidden(animal, 0);
      for (let i = 0; i < 600; i++) {
        if (i === 300) __vv.life.setRidden(animal, 8);
        __vv.life.update(i * dt, dt, player);
        leg.push(animal.legs[0].rotation.z);
        speedAtEnd = animal.speed;
      }
      let maxDelta = 0;
      let maxDeltaAfterSwitch = 0;
      for (let i = 1; i < leg.length; i++) {
        const d = Math.abs(leg[i] - leg[i - 1]);
        maxDelta = Math.max(maxDelta, d);
        if (i >= 300) maxDeltaAfterSwitch = Math.max(maxDeltaAfterSwitch, d);
      }
      const range = Math.max(...leg) - Math.min(...leg);
      __vv.life.setRidden(null, 0);
      return {
        maxDelta: +maxDelta.toFixed(3),
        maxDeltaAfterSwitch: +maxDeltaAfterSwitch.toFixed(3),
        legRange: +range.toFixed(3),
        finalSpeed: +speedAtEnd.toFixed(2),
      };
    });
    await context.close();
  }

  // Riding screenshots: landscape + portrait (+ desktop spawn view).
  for (const [name, opts, mobile] of [
    ['landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true],
    ['portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true],
    ['desktop', { viewport: { width: 1280, height: 720 } }, false],
  ]) {
    const context = await browser.newContext(opts);
    await seed(context);
    const page = await context.newPage();
    wire(page, name);
    await enter(page, mobile);
    await page.evaluate(async () => {
      const spawn = __vv.terrain.findSpawn();
      __vv.player.teleport(spawn.x, spawn.y + 1.6, spawn.z);
      const animal = __vv.life.animals[0];
      animal.x = spawn.x + 1.2; animal.z = spawn.z + 1.2;
      animal.speed = 0;
    });
    await page.waitForTimeout(400);
    let mounted = false;
    for (let i = 0; i < 5 && !mounted; i++) {
      await page.evaluate(() => {
        const a = __vv.life.animals[0];
        a.x = __vv.player.position.x + 1.2; a.z = __vv.player.position.z + 1.2;
      });
      await page.keyboard.press('e');
      await page.waitForTimeout(500);
      mounted = await page.evaluate(() => __vv.mountedAnimal !== null).catch(() => false);
    }
    results[`riding_${name}`] = { mounted };
    if (mounted) {
      await page.keyboard.down('Shift');
      await page.keyboard.down('w');
      await page.waitForTimeout(1600);
      await page.screenshot({ path: shot(`fix6-riding-${name}.jpg`), type: 'jpeg', quality: 90 });
      await page.keyboard.up('w');
      await page.keyboard.up('Shift');
    }
    await context.close();
  }
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const gait = results.gait || {};
  const ok = !errors.length &&
    gait.maxDeltaAfterSwitch < 0.25 &&
    gait.legRange > 0.5 &&
    gait.finalSpeed > 6 &&
    results.riding_landscape?.mounted === true;
  console.log(ok ? 'FIX6 QA PASS' : 'FIX6 QA FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
