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

  // Desktop: home button reachable + objective bounded at home + R gated.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desktop');
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.evaluate(() => {
      __vv.journey.save.progress.waypoint = { x: 0, z: 0 };
      __vv.realms.travelTo('snow', __vv.player);
    });
    await page.waitForTimeout(600);
    const homeRect = await page.evaluate(() => {
      const b = document.querySelector('#home-button');
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), pos: getComputedStyle(b).position };
    });
    results.homeButton = homeRect;
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
    results.homeButton.hit = await page.evaluate(() => {
      const b = document.querySelector('#home-button');
      const r = b.getBoundingClientRect();
      const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { hitId: el?.id ?? null, hitClass: String(el?.className ?? ''), pe: getComputedStyle(b).pointerEvents, idle: document.body.classList.contains('ui-idle') };
    });
    await page.evaluate(() => document.querySelector('#home-button').click());
    await page.waitForFunction(() => window.__vv.gameState === 'home', null, { timeout: 10000 });
    await page.keyboard.press('r');
    await page.waitForTimeout(600);
    const realmAfterR = await page.evaluate(() => __vv.journey.save.progress.realm);
    const len1 = await page.evaluate(() => __vv.journey.objective.length);
    await page.waitForTimeout(2500);
    const len2 = await page.evaluate(() => __vv.journey.objective.length);
    results.atHome = { realmAfterR, objectiveLen1: len1, objectiveLen2: len2 };
    await page.screenshot({ path: shot('verifier-home-return.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  // Landscape: idle stick tap wakes without rotating camera or moving.
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'landscape');
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    await page.locator('#home-play').tap({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.evaluate(() => {
      document.body.classList.add('ui-idle');
      __vv.camRig.yaw = 0.7;
    });
    await page.waitForTimeout(700);
    const yawBefore = await page.evaluate(() => __vv.camRig.yaw);
    const posBefore = await page.evaluate(() => [__vv.player.position.x, __vv.player.position.z]);
    const stickBox = await page.locator('.touch-stick').boundingBox();
    await page.touchscreen.tap(stickBox.x + stickBox.width / 2, stickBox.y + stickBox.height / 2);
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => ({
      idle: document.body.classList.contains('ui-idle'),
      yaw: __vv.camRig.yaw,
      pos: [__vv.player.position.x, __vv.player.position.z],
    }));
    results.idleStick = {
      yawBefore: +yawBefore.toFixed(3),
      yawAfter: +after.yaw.toFixed(3),
      idleAfterTap: after.idle,
      drift: +Math.hypot(after.pos[0] - posBefore[0], after.pos[1] - posBefore[1]).toFixed(2),
    };
    // Compass centring at heading 0 (yaw 0): N label centre should sit on marker.
    results.compass = await page.evaluate(() => {
      __vv.camRig.yaw = 0;
      return null;
    });
    await page.waitForTimeout(900);
    results.compass = await page.evaluate(() => {
      const track = document.querySelector('.compass-track');
      const compass = document.querySelector('#hud-compass');
      const m = /translateX\((-?[\d.]+)px\)/.exec(track.style.transform || '');
      const x = m ? parseFloat(m[1]) : NaN;
      const centre = compass.clientWidth / 2;
      // Track layout: segment2 starts at SEGMENT; N centre = +54 within segment 2.
      const nCentreAt = x + 864 + 54;
      return { trackX: x, centre, nOffsetFromMarker: Math.round(nCentreAt - centre) };
    });
    await page.screenshot({ path: shot('verifier-idle-wake.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const ok = !errors.length &&
    results.homeButton.w > 0 && results.homeButton.pos === 'fixed' &&
    results.atHome.realmAfterR === 'snow' &&
    results.atHome.objectiveLen1 === results.atHome.objectiveLen2 &&
    results.idleStick.idleAfterTap === false &&
    Math.abs(results.idleStick.yawAfter - results.idleStick.yawBefore) < 0.05 &&
    results.idleStick.drift < 0.5 &&
    Math.abs(results.compass.nOffsetFromMarker) <= 2;
  console.log(ok ? 'VERIFIER-FIXES QA: PASS' : 'VERIFIER-FIXES QA: FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
