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
  async function wake(page) {
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
  }
  async function enter(page, mobile) {
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && document.querySelector('#home-screen') && !document.querySelector('#home-screen').hidden, null, { timeout: 45000 });
    await page.waitForTimeout(500);
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
  }

  // Desktop: full flow.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desktop');
    await enter(page, false);
    const spot = await page.evaluate(() => {
      const s = __vv.terrain.findSpawn();
      const x = s.x + 40, z = s.z + 18;
      const y = __vv.terrain.heightAt(x, z) + 2;
      __vv.player.teleport(x, y, z);
      return { x, y, z };
    });
    await page.waitForFunction(spotArg => {
      const p = __vv.journey.save.progress.position;
      return p && Math.hypot(p.x - spotArg.x, p.z - spotArg.z) < 4;
    }, spot, { timeout: 40000, polling: 500 });
    results.positionPersisted = await page.evaluate(() => __vv.journey.save.progress.position);
    await wake(page);
    await page.evaluate(() => document.querySelector('#home-button').click());
    await page.waitForFunction(() => window.__vv.gameState === 'home', null, { timeout: 10000 });
    await page.waitForTimeout(900);
    results.atHomeVista = await page.evaluate(spotArg => {
      const p = __vv.player.position;
      return { distFromSavedSpot: +Math.hypot(p.x - spotArg.x, p.z - spotArg.z).toFixed(1) };
    }, spot);
    await page.screenshot({ path: shot('fix7-home-vista-desktop.jpg'), type: 'jpeg', quality: 90 });

    // Discovery must not fire at home even when standing in the village.
    const discoveriesBefore = await page.evaluate(() => [...__vv.journey.save.progress.discoveries]);
    await page.evaluate(() => {
      const v = __vv.exploration['villagePosition'];
      __vv.player.teleport(v.x, v.y + 2, v.z);
    });
    await page.waitForTimeout(2000);
    results.discoveryAtHome = await page.evaluate(before => ({
      before,
      after: [...__vv.journey.save.progress.discoveries],
    }), discoveriesBefore);
    await page.screenshot({ path: shot('fix7-home-at-village.jpg'), type: 'jpeg', quality: 90 });

    // Continue resumes at the saved spot.
    await page.locator('#home-continue').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(800);
    results.afterContinue = await page.evaluate(spotArg => {
      const p = __vv.player.position;
      return { distFromSpot: +Math.hypot(p.x - spotArg.x, p.z - spotArg.z).toFixed(1) };
    }, spot);
    // Discovery fires while playing.
    await page.evaluate(() => {
      const v = __vv.exploration['villagePosition'];
      __vv.player.teleport(v.x, v.y + 2, v.z);
    });
    await page.waitForTimeout(2000);
    results.discoveryWhilePlaying = await page.evaluate(() => [...__vv.journey.save.progress.discoveries]);

    // Fresh flow with confirm.
    await wake(page);
    await page.evaluate(() => document.querySelector('#home-button').click());
    await page.waitForFunction(() => window.__vv.gameState === 'home', null, { timeout: 10000 });
    await page.waitForTimeout(500);
    await page.locator('#home-play').click({ force: true });
    await page.waitForTimeout(500);
    results.freshConfirmVisible = await page.evaluate(() => !document.querySelector('#home-fresh-panel').hidden);
    await page.screenshot({ path: shot('fix7-fresh-confirm.jpg'), type: 'jpeg', quality: 90 });
    await page.locator('#home-fresh-keep').click({ force: true });
    await page.waitForTimeout(300);
    results.afterKeepPlaying = await page.evaluate(() => ({
      state: window.__vv.gameState,
      panelHidden: document.querySelector('#home-fresh-panel').hidden,
    }));
    // Exit confirm panel (hardware back on home calls this in the app).
    await page.evaluate(() => __vv.home.showExitConfirm());
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot('fix7-exit-confirm.jpg'), type: 'jpeg', quality: 90 });
    results.exitPanelVisible = await page.evaluate(() => !document.querySelector('#home-exit-panel').hidden);
    await page.locator('#home-exit-stay').click({ force: true });
    await page.waitForTimeout(300);
    // Begin fresh -> reload -> clean home.
    await page.locator('#home-play').click({ force: true });
    await page.waitForTimeout(400);
    await page.locator('#home-fresh-begin').click({ force: true });
    await page.waitForFunction(() => window.__vv && document.querySelector('#home-screen') && !document.querySelector('#home-screen').hidden, null, { timeout: 45000 });
    await page.waitForTimeout(600);
    results.afterFreshReload = await page.evaluate(() => ({
      xp: __vv.journey.save.progress.xp,
      position: __vv.journey.save.progress.position,
      continueHidden: document.querySelector('#home-continue').hidden,
      discoveries: [...__vv.journey.save.progress.discoveries],
    }));
    await page.screenshot({ path: shot('fix7-after-fresh-home.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  // Landscape: vista + resume.
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'landscape');
    await enter(page, true);
    const spot = await page.evaluate(() => {
      const s = __vv.terrain.findSpawn();
      const x = s.x - 35, z = s.z + 10;
      __vv.player.teleport(x, __vv.terrain.heightAt(x, z) + 2, z);
      return { x, z };
    });
    await page.waitForFunction(spotArg => {
      const p = __vv.journey.save.progress.position;
      return p && Math.hypot(p.x - spotArg.x, p.z - spotArg.z) < 4;
    }, spot, { timeout: 40000, polling: 500 });
    await wake(page);
    await page.evaluate(() => document.querySelector('#home-button').click());
    await page.waitForFunction(() => window.__vv.gameState === 'home', null, { timeout: 10000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: shot('fix7-home-vista-landscape.jpg'), type: 'jpeg', quality: 90 });
    await page.locator('#home-continue').tap({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(700);
    results.landscapeResume = await page.evaluate(spotArg => {
      const p = __vv.player.position;
      return { dist: +Math.hypot(p.x - spotArg.x, p.z - spotArg.z).toFixed(1) };
    }, spot);
    await context.close();
  }

  // Portrait: vista home screenshot + enter.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'portrait');
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && document.querySelector('#home-screen') && !document.querySelector('#home-screen').hidden, null, { timeout: 45000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: shot('fix7-home-vista-portrait.jpg'), type: 'jpeg', quality: 90 });
    results.portrait = await page.evaluate(() => ({ state: window.__vv.gameState, pos: [__vv.player.position.x.toFixed(1), __vv.player.position.z.toFixed(1)] }));
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const ok = !errors.length &&
    results.atHomeVista?.distFromSavedSpot > 10 &&
    results.afterContinue?.distFromSpot < 4 &&
    !results.discoveryAtHome?.after?.includes('village') &&
    results.discoveryWhilePlaying?.includes('village') === true &&
    results.freshConfirmVisible === true &&
    results.afterKeepPlaying?.state === 'home' &&
    results.exitPanelVisible === true &&
    results.afterFreshReload?.xp === 0 &&
    results.afterFreshReload?.position === null &&
    results.afterFreshReload?.continueHidden === true &&
    results.landscapeResume?.dist < 4;
  console.log(ok ? 'FIX7 QA PASS' : 'FIX7 QA FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
