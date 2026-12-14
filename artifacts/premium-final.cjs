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

  async function wire(page, name) {
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`${name} request: ${r.url()}`));
  }
  async function wake(page) {
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
  }
  async function seed(context) {
    await context.addInitScript(s => {
      localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
      localStorage.removeItem('verdant-vale-progress-v1');
      localStorage.removeItem('verdant-vale-progress-v1-backup');
    }, baseSettings);
  }

  // ---- Desktop: loading screen (delayed bundles), home, golden hour ----
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    await wire(page, 'desktop');
    await page.route('**/assets/*.js', async route => {
      await new Promise(r => setTimeout(r, 3500));
      await route.continue();
    });
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    results.loading = await page.evaluate(() => ({
      pct: document.querySelector('#loader-pct')?.textContent,
      tip: document.querySelector('#loader-tip')?.textContent,
      text: document.querySelector('#loader-text')?.textContent,
    })).catch(() => null);
    await page.screenshot({ path: shot('premium-loading.jpg'), type: 'jpeg', quality: 90 });
    await page.unroute('**/assets/*.js');
    await page.waitForFunction(() => window.__vv && document.querySelector('#home-screen') && !document.querySelector('#home-screen').hidden, null, { timeout: 45000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: shot('premium-home-desktop.jpg'), type: 'jpeg', quality: 90 });
    await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.42));
    await wake(page);
    await page.screenshot({ path: shot('premium-hud-day-desktop.jpg'), type: 'jpeg', quality: 90 });
    await page.evaluate(() => { __vv.skyCycle.setTimeOfDay(0.72); __vv.camRig.yaw = Math.PI * 0.15; });
    await wake(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot('premium-golden.jpg'), type: 'jpeg', quality: 90 });
    results.desktop = await page.evaluate(() => ({ state: window.__vv.gameState, name: document.querySelector('#player-name')?.textContent }));
    await context.close();
  }

  // ---- Mobile landscape: home, HUD, night, water, realms, map, settings, photo ----
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    await wire(page, 'landscape');
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot('premium-home-landscape.jpg'), type: 'jpeg', quality: 90 });
    await page.locator('#home-play').tap({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await wake(page);
    await page.screenshot({ path: shot('premium-hud-day.jpg'), type: 'jpeg', quality: 90 });

    await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.0));
    await wake(page);
    await page.waitForTimeout(800);
    await page.screenshot({ path: shot('premium-night.jpg'), type: 'jpeg', quality: 90 });

    await page.evaluate(() => {
      __vv.skyCycle.setTimeOfDay(0.42);
      const z = __vv.player.position.z;
      const cx = Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
      const bx = cx + 20;
      __vv.player.teleport(bx, __vv.terrain.heightAt(bx, z) + 1.4, z);
      __vv.camRig.yaw = Math.PI / 2;
      __vv.camRig.distance = 6;
      __vv.camRig.pitch = 0.34;
    });
    await page.keyboard.down('w');
    await page.waitForTimeout(1300);
    await page.keyboard.up('w');
    await wake(page);
    await page.screenshot({ path: shot('premium-water.jpg'), type: 'jpeg', quality: 90 });

    for (const realm of ['snow', 'desert', 'floating', 'valley']) {
      await page.evaluate(id => __vv.realms.travelTo(id, __vv.player), realm);
      await page.waitForTimeout(1100);
      await wake(page);
      await page.screenshot({ path: shot(`premium-realm-${realm}.jpg`), type: 'jpeg', quality: 90 });
    }
    results.realmWeather = await page.evaluate(() => __vv.weather.getSnapshot().kind);

    await wake(page);
    await page.locator('#minimap-button').tap({ force: true });
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot('premium-map.jpg'), type: 'jpeg', quality: 90 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    await wake(page);
    await page.locator('.settings-button').tap({ force: true });
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot('premium-settings.jpg'), type: 'jpeg', quality: 90 });
    results.settingsOpen = await page.evaluate(() => document.querySelector('dialog')?.open || false);
    await page.evaluate(() => document.querySelector('dialog')?.close());
    await page.waitForTimeout(300);

    const photoBox = await page.locator('.touch-action-btn[data-action="KeyP"]').boundingBox();
    if (photoBox) {
      await page.touchscreen.tap(photoBox.x + photoBox.width / 2, photoBox.y + photoBox.height / 2);
      await page.waitForTimeout(700);
      await page.screenshot({ path: shot('premium-photo.jpg'), type: 'jpeg', quality: 90 });
      results.photoEnabled = await page.evaluate(() => __vv.photo.enabled);
      await page.keyboard.press('Escape');
    }
    await context.close();
  }

  // ---- Portrait ----
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    await wire(page, 'portrait');
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.locator('#home-play').tap({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await wake(page);
    await page.screenshot({ path: shot('premium-portrait.jpg'), type: 'jpeg', quality: 90 });
    results.portrait = await page.evaluate(() => ({
      state: window.__vv.gameState,
      name: document.querySelector('#player-name')?.textContent,
      compass: !!document.querySelector('#hud-compass'),
    }));
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
