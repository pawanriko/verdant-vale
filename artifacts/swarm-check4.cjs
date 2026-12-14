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
      quality: 'balanced', fpsLimit: 0, renderScale: 0.8, adaptiveResolution: false,
      shadows: true, effects: true, bloomStrength: 0.45, grade: 'natural', weatherMode: 'clear',
      lockTime: false, muted: true,
      controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
    }));
    localStorage.removeItem('verdant-vale-progress-v1');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  const results = [];
  const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail: String(detail) });
  const ev = s => page.evaluate(s);
  const tapBtn = async name => {
    const box = await page.getByRole('button', { name, exact: name === 'Photo' }).boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };

  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Photo zoom direction: Zoom + must decrease camera distance.
  await tapBtn('Photo');
  await page.waitForTimeout(400);
  const dist0 = await ev(() => __vv.camRig.distance);
  await page.getByRole('button', { name: /Zoom in/ }).tap();
  await page.waitForTimeout(300);
  const dist1 = await ev(() => __vv.camRig.distance);
  check('Photo Zoom+ decreases distance (zooms in)', dist1 < dist0, `${dist0}->${dist1}`);
  await page.getByRole('button', { name: /Close photo/ }).tap();
  await page.waitForTimeout(300);

  // Keyboard movement sensitivity: 0.5 halves walking speed.
  await ev(() => { window.__vv.input.movementSensitivity = 0.5; });
  await ev("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW'}))");
  await page.waitForTimeout(1100);
  const slowSpeed = await ev(() => __vv.player.horizontalSpeed);
  await ev("window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW'}))");
  check('keyboard sensitivity 0.5 slows walk', slowSpeed > 1.2 && slowSpeed < 3.4, slowSpeed.toFixed(2));
  await ev(() => { window.__vv.input.movementSensitivity = 1; });
  await page.waitForTimeout(900);

  // Settings: bloom disabled on Balanced; time slider locks; Ultra grass count.
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.waitForTimeout(500);
  const bloomDisabled = await ev(() => document.querySelector('#bloom').disabled && document.querySelector('#effects').disabled);
  check('bloom controls disabled on Balanced', bloomDisabled);
  await page.locator('#timeOfDay').evaluate(el => {
    el.value = '0';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  const timeState = await ev(() => ({ locked: __vv.prefs.lockTime, sky: __vv.skyCycle.timeOfDay, checked: document.querySelector('#lockTime').checked }));
  check('time slider locks + applies midnight', timeState.locked && timeState.checked && timeState.sky < 0.02, JSON.stringify(timeState));
  await page.screenshot({ path: shot('swarm4-settings.jpg'), type: 'jpeg', quality: 88 });
  await page.selectOption('#quality', 'ultra');
  await page.waitForTimeout(1200);
  const ultraGrass = await ev(() => __vv.grass.mesh.geometry.instanceCount);
  check('Ultra grass tier >10k instances', ultraGrass > 10000, ultraGrass);
  await page.selectOption('#quality', 'balanced');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Return to the valley' }).tap();
  await page.waitForTimeout(400);

  // Map: waypoint set + clear; fast travel closes; hidden minimap still reachable.
  await page.locator('#minimap-button').tap();
  await page.waitForTimeout(500);
  const fullBox = await page.locator('#full-map-canvas').boundingBox();
  await page.touchscreen.tap(fullBox.x + fullBox.width * 0.3, fullBox.y + fullBox.height * 0.7);
  await page.waitForTimeout(400);
  check('waypoint set from map tap', !!(await ev(() => __vv.journey.save.progress.waypoint)));
  await page.locator('.full-map-clear').tap();
  await page.waitForTimeout(300);
  check('clear waypoint button works', !(await ev(() => __vv.journey.save.progress.waypoint)));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.waitForTimeout(400);
  await page.locator('#map').uncheck();
  await page.getByRole('button', { name: 'Return to the valley' }).tap();
  await page.waitForTimeout(400);
  const mapBtnVisible = await ev(() => {
    const el = document.querySelector('#minimap-button');
    const rect = el.getBoundingClientRect();
    return !el.hidden && rect.width > 0 && getComputedStyle(el).display !== 'none';
  });
  await page.locator('#minimap-button').tap();
  await page.waitForTimeout(400);
  check('full map reachable while minimap hidden', mapBtnVisible && (await ev(() => __vv.minimap.fullMapOpen)));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // Restore minimap visibility for later steps.
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.waitForTimeout(300);
  await page.locator('#map').check();
  await page.getByRole('button', { name: 'Return to the valley' }).tap();
  await page.waitForTimeout(300);

  // Race: start/pass, cancel via Interact at ring 0, anti-farm, PB in objective.
  const ring0 = () => ev(() => { const p = window.__vv.exploration.raceRings[0]; window.__vv.player.teleport(p.x, p.y, p.z); });
  await ring0();
  await page.waitForTimeout(600);
  const raceStarted = await ev(() => __vv.sideQuests.raceRunning);
  const xpAfterFirstPass = await ev(() => __vv.journey.save.progress.xp);
  await tapBtn('Interact');
  await page.waitForTimeout(400);
  const cancelled = await ev(() => !__vv.sideQuests.raceRunning);
  check('race starts on ring 0 and cancels via Interact', raceStarted && cancelled, `${raceStarted}/${cancelled}`);
  await ev(() => {
    const p = window.__vv.exploration.raceRings[0];
    window.__vv.player.teleport(p.x + 30, p.y, p.z);
  });
  await page.waitForTimeout(400);
  await ring0();
  await page.waitForTimeout(600);
  const xpAfterSecondPass = await ev(() => __vv.journey.save.progress.xp);
  check('no XP farm from repeated race starts', xpAfterSecondPass === xpAfterFirstPass, `${xpAfterFirstPass}->${xpAfterSecondPass}`);
  await ev(() => { __vv.journey.save.progress.raceBest = 42.5; window.__vv.journey.save.persist(); });
  await tapBtn('Interact'); // cancel again
  await page.waitForTimeout(400);
  await ev(() => {
    const p = window.__vv.exploration.raceRings[0];
    window.__vv.player.teleport(p.x + 10, p.y, p.z);
  });
  await page.waitForTimeout(800);
  const objective = await ev(() => document.querySelector('#objective')?.textContent || '');
  check('personal best shown near start ring', objective.includes('Best race 42.5s'), objective);

  // Level-up rewards: energy refill + sunshard bonus.
  const lvl = await ev(() => {
    window.__vv.player.energy = 0.1;
    window.__vv.journey.save.progress.xp = 299;
    const p = window.__vv.journey.lights[0];
    window.__vv.player.teleport(p.x, p.y, p.z);
    return { currency: window.__vv.journey.save.progress.currency };
  });
  await page.waitForTimeout(900);
  const afterLevel = await ev(() => ({
    xp: __vv.journey.save.progress.xp,
    currency: __vv.journey.save.progress.currency,
    energy: __vv.player.capeEnergy,
    airDashCharges: __vv.player.airDashCharges,
  }));
  check('level-up grants shards + energy refill', afterLevel.currency >= lvl.currency + 30 && afterLevel.energy > 0.9,
    JSON.stringify({ before: lvl, after: afterLevel }));

  const failures = results.filter(r => !r.pass);
  console.log(JSON.stringify({ total: results.length, passed: results.length - failures.length, failures, errors }, null, 2));
  await browser.close();
  if (failures.length || errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
