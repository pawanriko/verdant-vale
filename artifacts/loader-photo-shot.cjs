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
  const seed = async context => context.addInitScript(s => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
    localStorage.removeItem('verdant-vale-progress-v1');
    localStorage.removeItem('verdant-vale-progress-v1-backup');
  }, baseSettings);

  // Loading screen: hold the JS bundle so the static loader stays up.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(`loader page: ${e.message}`));
    await page.route('**/assets/*', async route => {
      await new Promise(r => setTimeout(r, 12000));
      await route.continue().catch(() => {});
    });
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'commit' });
    await page.waitForTimeout(1500);
    results.loading = await page.evaluate(() => ({
      pct: document.querySelector('#loader-pct')?.textContent ?? null,
      text: document.querySelector('#loader-text')?.textContent ?? null,
      hasLogo: !!document.querySelector('.loader-logo'),
      loaderVisible: !!document.querySelector('#loader'),
    })).catch(() => null);
    await page.screenshot({ path: shot('premium-loading.jpg'), type: 'jpeg', quality: 90 });
    await page.unroute('**/assets/*').catch(() => {});
    await context.close();
  }

  // Photo mode (landscape): wake HUD, retry P presses until a frame consumes one.
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`photo console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`photo page: ${e.message}`));
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.locator('#home-play').tap({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
    let enabled = false;
    for (let i = 0; i < 8 && !enabled; i++) {
      await page.keyboard.press('p');
      await page.waitForTimeout(350);
      enabled = await page.evaluate(() => __vv.photo.enabled).catch(() => false);
    }
    results.photoEnabled = enabled;
    await page.screenshot({ path: shot('premium-photo.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length || results.photoEnabled !== true) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
