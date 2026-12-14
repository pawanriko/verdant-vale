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

  async function wake(page) {
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
  }

  async function enter(page) {
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(800);
  }

  // Desktop golden-hour vista.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript(s => {
      localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
      localStorage.removeItem('verdant-vale-progress-v1');
      localStorage.removeItem('verdant-vale-progress-v1-backup');
    }, baseSettings);
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`desktop console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`desktop page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`desktop request: ${r.url()}`));
    await enter(page);
    await page.evaluate(() => { __vv.skyCycle.setTimeOfDay(0.72); __vv.camRig.yaw = Math.PI * 0.85; });
    await wake(page);
    await page.screenshot({ path: shot('phase3-golden-desktop.jpg'), type: 'jpeg', quality: 90 });
    results.desktop = await page.evaluate(() => ({
      thermal: __vv.player.tuning.thermalLift,
      terrainRoughness: __vv.terrain.mesh.children[0].material.roughness,
    }));
    await context.close();
  }

  // Mobile landscape: water, underwater, night, rain, thermal probe.
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await context.addInitScript(s => {
      localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
      localStorage.removeItem('verdant-vale-progress-v1');
      localStorage.removeItem('verdant-vale-progress-v1-backup');
    }, baseSettings);
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`landscape console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`landscape page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`landscape request: ${r.url()}`));
    await enter(page);

    // Water close-up: on the east bank looking west across the river (yaw PI/2 => forward -x).
    await page.evaluate(() => {
      const z = __vv.player.position.z;
      const cx = Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
      const bx = cx + 20;
      __vv.player.teleport(bx, __vv.terrain.heightAt(bx, z) + 1.4, z);
      __vv.camRig.yaw = Math.PI / 2;
      __vv.camRig.distance = 6;
      __vv.camRig.pitch = 0.34;
    });
    await page.keyboard.down('w');
    await page.waitForTimeout(1500);
    await page.keyboard.up('w');
    await wake(page);
    await page.screenshot({ path: shot('phase3-water.jpg'), type: 'jpeg', quality: 90 });
    results.water = await page.evaluate(() => {
      const p = __vv.player.position;
      const z = p.z;
      const cx = Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
      const sy = 1.0 - (z / 500) * 5.0;
      return { inRiverBand: Math.abs(p.x - cx) < 26, depthBelowSurface: +(sy - p.y).toFixed(2), speed: +__vv.player.horizontalSpeed.toFixed(2) };
    });

    // Underwater camera dip.
    await page.evaluate(() => {
      const z = __vv.player.position.z;
      const cx = Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
      const sy = 1.0 - (z / 500) * 5.0;
      __vv.player.teleport(cx, sy - 0.6, z);
      __vv.camRig.distance = 2.2;
      __vv.camRig.pitch = -0.42;
    });
    await page.waitForTimeout(1000);
    results.underwater = await page.evaluate(() => ({
      bodyUnderwater: document.body.classList.contains('underwater'),
      camY: +__vv.camRig.camera.position.y.toFixed(2),
    }));
    await wake(page);
    await page.screenshot({ path: shot('phase3-underwater.jpg'), type: 'jpeg', quality: 90 });

    // Night + wet rain (back on dry ground at the spawn meadow).
    await page.evaluate(() => {
      const s = __vv.terrain.findSpawn();
      __vv.player.teleport(s.x, s.y + 2, s.z);
      __vv.camRig.yaw = Math.PI * 0.2;
      __vv.camRig.pitch = 0.26; __vv.camRig.distance = 6.4; __vv.skyCycle.setTimeOfDay(0.0);
    });
    await wake(page);
    await page.waitForTimeout(900);
    await page.screenshot({ path: shot('phase3-night.jpg'), type: 'jpeg', quality: 90 });
    await page.evaluate(() => { __vv.skyCycle.setTimeOfDay(0.42); __vv.weather.setMode('rain'); });
    await page.waitForTimeout(2600);
    await wake(page);
    await page.screenshot({ path: shot('phase3-rain-wet.jpg'), type: 'jpeg', quality: 90 });
    results.rain = await page.evaluate(() => ({
      kind: __vv.weather.getSnapshot().kind,
      precip: +__vv.weather.getSnapshot().precipitation.toFixed(2),
      terrainRoughness: +__vv.terrain.mesh.children[0].material.roughness.toFixed(2),
    }));

    // Thermal probe: sample lift over several slope positions.
    results.thermalMax = await page.evaluate(async () => {
      let max = 0;
      const spots = [[120, -140], [180, -220], [-160, 140], [80, 200], [240, 60], [-220, -80]];
      for (const [x, z] of spots) {
        const y = __vv.terrain.heightAt(x, z) + 7;
        __vv.player.teleport(x, y, z);
        await new Promise(r => setTimeout(r, 280));
        max = Math.max(max, __vv.player.tuning.thermalLift || 0);
      }
      return +max.toFixed(2);
    });
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
