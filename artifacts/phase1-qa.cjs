const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);

const baseSettings = {
  quality: 'balanced', fpsLimit: 0, renderScale: 0.8, adaptiveResolution: false,
  shadows: true, effects: false, bloomStrength: 0.4, grade: 'natural', weatherMode: 'clear',
  lockTime: false, timeOfDay: 0.72, dayLength: 600, mapVisible: true,
  muted: true, controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};

  async function run(name, opts, mobile) {
    const context = await browser.newContext(opts);
    await context.addInitScript(settings => {
      localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(settings));
      localStorage.removeItem('verdant-vale-progress-v1');
      localStorage.removeItem('verdant-vale-progress-v1-backup');
    }, baseSettings);
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`${name} request: ${r.url()}`));

    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(250);
    const loaderEarly = await page.evaluate(() => {
      const l = document.querySelector('#loader');
      return l ? {
        pct: document.querySelector('#loader-pct')?.textContent,
        text: document.querySelector('#loader-text')?.textContent,
        tip: document.querySelector('#loader-tip')?.textContent,
        logo: !!document.querySelector('.loader-logo'),
      } : null;
    }).catch(() => null);
    if (loaderEarly) {
      await page.screenshot({ path: shot(`phase1-loading-${name}.jpg`), type: 'jpeg', quality: 88 });
    }
    await page.waitForFunction(() => window.__vv && document.querySelector('#home-screen') && !document.querySelector('#home-screen').hidden, null, { timeout: 30000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: shot(`phase1-home-${name}.jpg`), type: 'jpeg', quality: 90 });
    const homeState = await page.evaluate(() => ({
      gameState: window.__vv.gameState,
      homeVisible: !document.querySelector('#home-screen').hidden,
      continueHidden: document.querySelector('#home-continue').hidden,
      playVisible: !!document.querySelector('#home-play')?.offsetParent,
      logoComplete: document.querySelector('.home-logo')?.complete,
      logoNatural: [document.querySelector('.home-logo')?.naturalWidth, document.querySelector('.home-logo')?.naturalHeight],
      loaderGone: !document.querySelector('#loader'),
    }));
    // Home Settings button opens the real settings dialog over the home scene.
    if (mobile) await page.locator('#home-settings').tap({ force: true });
    else await page.locator('#home-settings').click({ force: true });
    await page.waitForTimeout(500);
    const settingsOpen = await page.evaluate(() => {
      const d = document.querySelector('dialog');
      return d ? d.open : false;
    });
    await page.screenshot({ path: shot(`phase1-home-settings-${name}.jpg`), type: 'jpeg', quality: 88 });
    await page.evaluate(() => document.querySelector('dialog')?.close());
    await page.waitForTimeout(300);
    // Play enters the game from the home screen.
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: shot(`phase1-playing-${name}.jpg`), type: 'jpeg', quality: 90 });
    const after = await page.evaluate(() => ({
      gameState: window.__vv.gameState,
      homeHidden: document.querySelector('#home-screen').hidden,
      name: document.querySelector('#player-name')?.textContent,
    }));
    results[name] = { loaderEarly, homeState, settingsOpen, after };
    await context.close();
  }

  await run('desktop', { viewport: { width: 1280, height: 720 } }, false);
  await run('landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);
  await run('portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
