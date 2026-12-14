const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};

  async function contextWith(opts, seedSettings) {
    const context = await browser.newContext(opts);
    await context.addInitScript(settings => {
      localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(settings));
      localStorage.removeItem('verdant-vale-progress-v1');
      localStorage.removeItem('verdant-vale-progress-v1-backup');
    }, seedSettings);
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`request: ${r.url()}`));
    return { context, page };
  }

  const baseSettings = {
    quality: 'balanced', fpsLimit: 0, renderScale: 0.8, adaptiveResolution: false,
    shadows: true, effects: false, bloomStrength: 0.4, grade: 'natural', weatherMode: 'clear',
    lockTime: true, timeOfDay: 0.42, dayLength: 600, mapVisible: true,
    muted: true, controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
  };

  // Desktop day view.
  {
    const { context, page } = await contextWith({ viewport: { width: 1280, height: 720 } }, baseSettings);
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(1800);
    await page.screenshot({ path: shot('final-day-desktop.jpg'), type: 'jpeg', quality: 88 });
    results.desktop = await page.evaluate(() => ({ ready: !!window.__vv, name: document.querySelector('#player-name')?.textContent }));
    await context.close();
  }

  // Mobile landscape: night, rain, realms, map, settings, photo.
  {
    const { context, page } = await contextWith(
      { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      baseSettings,
    );
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);

    await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.0));
    await page.waitForTimeout(1000);
    await page.screenshot({ path: shot('final-night.jpg'), type: 'jpeg', quality: 88 });

    await page.evaluate(() => { __vv.skyCycle.setTimeOfDay(0.42); __vv.weather.setMode('rain'); });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: shot('final-rain.jpg'), type: 'jpeg', quality: 88 });

    await page.evaluate(() => __vv.weather.setMode('clear'));
    for (const realm of ['snow', 'desert', 'floating', 'valley']) {
      await page.evaluate(id => __vv.realms.travelTo(id, __vv.player), realm);
      await page.waitForTimeout(1100);
      await page.screenshot({ path: shot(`final-realm-${realm}.jpg`), type: 'jpeg', quality: 88 });
    }

    // Wake the idle-faded HUD with real movement (faded buttons are inert by design).
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
    await page.waitForTimeout(300);
    results.uiIdleAfterWake = await page.evaluate(() => document.body.classList.contains('ui-idle'));
    console.log('pre-tap', JSON.stringify(await page.evaluate(() => {
      const b = document.querySelector('#minimap-button');
      const r = b.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return {
        idle: document.body.classList.contains('ui-idle'),
        pe: getComputedStyle(b).pointerEvents,
        hit: document.elementFromPoint(cx, cy)?.id,
        rect: [r.left, r.top, r.width, r.height],
        speed: window.__vv.player.horizontalSpeed,
        keys: [...window.__vv.input.keys],
      };
    })));
    await page.locator('#minimap-button').tap({ force: true });
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot('final-map.jpg'), type: 'jpeg', quality: 88 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    await page.getByRole('button', { name: 'Settings' }).tap({ force: true });
    await page.waitForTimeout(600);
    await page.screenshot({ path: shot('final-settings.jpg'), type: 'jpeg', quality: 88 });
    await page.getByRole('button', { name: 'Return to the valley' }).tap();
    await page.waitForTimeout(400);

    const photoBox = await page.getByRole('button', { name: 'Photo', exact: true }).boundingBox();
    await page.touchscreen.tap(photoBox.x + photoBox.width / 2, photoBox.y + photoBox.height / 2);
    await page.waitForTimeout(700);
    await page.screenshot({ path: shot('final-photo.jpg'), type: 'jpeg', quality: 88 });
    results.photoEnabled = await page.evaluate(() => __vv.photo.enabled);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    results.landscapeReady = true;
    await context.close();
  }

  // Mobile portrait smoke check.
  {
    const { context, page } = await contextWith(
      { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
      baseSettings,
    );
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: shot('final-portrait.jpg'), type: 'jpeg', quality: 88 });
    results.portrait = await page.evaluate(() => ({
      ready: !!window.__vv,
      name: document.querySelector('#player-name')?.textContent,
      hintDisplay: getComputedStyle(document.querySelector('#hint')).display,
    }));
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
