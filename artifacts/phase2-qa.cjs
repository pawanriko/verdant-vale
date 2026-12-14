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
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(500);
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.evaluate(() => { window.__vv.camRig.yaw = 0.9; });
    await page.waitForTimeout(1200);
    // Headless SwiftShader runs slowly; wake the idle-faded HUD right before capture.
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
    await page.screenshot({ path: shot(`phase2-hud-${name}.jpg`), type: 'jpeg', quality: 90 });
    const metrics = await page.evaluate(() => {
      const rect = sel => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
      const btn = document.querySelector('.touch-action-btn[data-action="Space"]');
      const dash = document.querySelector('.touch-action-btn[data-action="KeyF"]');
      return {
        level: document.querySelector('#hud-level')?.textContent,
        energy: document.querySelector('#cape-energy-value')?.textContent,
        name: document.querySelector('#player-name')?.textContent,
        compassTransform: document.querySelector('.compass-track')?.style.transform,
        compassVisible: !!document.querySelector('#hud-compass')?.offsetParent,
        fpsBadge: document.querySelector('#hud-fps')?.textContent,
        bag: !!document.querySelector('.bag-button'),
        settingsCircle: rect('.settings-button'),
        minimap: rect('#minimap'),
        journey: rect('#journey-hud'),
        objective: document.querySelector('#objective')?.textContent,
        touchButtons: [...document.querySelectorAll('.touch-action-btn')].map(b => {
          const r = b.getBoundingClientRect();
          return { action: b.dataset.action, label: b.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height), hasIcon: !!b.querySelector('svg'), hasSweep: !!b.querySelector('.cooldown-sweep') };
        }),
        primary: btn ? { w: Math.round(btn.getBoundingClientRect().width), h: Math.round(btn.getBoundingClientRect().height) } : null,
        dash: dash ? { w: Math.round(dash.getBoundingClientRect().width), h: Math.round(dash.getBoundingClientRect().height) } : null,
        stickArrows: document.querySelectorAll('.stick-arrow').length,
        stick: rect('.touch-stick'),
      };
    });
    if (name === 'desktop') {
      await page.keyboard.down('w');
      await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
      await page.keyboard.up('w');
      await page.locator('.bag-button').click({ force: true });
      await page.waitForTimeout(500);
      metrics.bagOpensSettings = await page.evaluate(() => document.querySelector('dialog')?.open || false);
      await page.evaluate(() => document.querySelector('dialog')?.close());
    }
    results[name] = metrics;
    await context.close();
  }

  await run('desktop', { viewport: { width: 1280, height: 720 } }, false);
  await run('landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);
  await run('portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
