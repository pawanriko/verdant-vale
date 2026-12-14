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
  async function run(name, opts) {
    const context = await browser.newContext(opts);
    await context.addInitScript(s => {
      localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
      localStorage.removeItem('verdant-vale-progress-v1');
      localStorage.removeItem('verdant-vale-progress-v1-backup');
    }, baseSettings);
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`${name} req: ${r.url()}`));
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    const mobile = opts.hasTouch;
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot(`fix4-hud-${name}.jpg`), type: 'jpeg', quality: 90 });
    results[name] = await page.evaluate(() => {
      const sels = ['#journey-hud', '#hud-compass', '#area-name', '#objective', '#light-count', '#hud-fps', '.settings-button', '.bag-button', '.home-button', '#minimap', '.minimap-button'];
      const rects = [];
      for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        rects.push({ sel, x: r.x, y: r.y, right: r.right, bottom: r.bottom, w: r.width, h: r.height });
      }
      const overlaps = [];
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], b = rects[j];
          const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
          if (ox > 2 && oy > 2) overlaps.push(`${a.sel} x ${b.sel} (${Math.round(ox)}x${Math.round(oy)})`);
        }
      }
      const clipped = rects.filter(r => r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.x < -1 || r.y < -1)
        .map(r => `${r.sel} right=${Math.round(r.right)} bottom=${Math.round(r.bottom)}`);
      return { viewport: [innerWidth, innerHeight], overlaps, clipped, rects: rects.map(r => `${r.sel}@${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}x${Math.round(r.h)}`) };
    });
    await context.close();
  }
  await run('desktop', { viewport: { width: 1280, height: 720 } });
  await run('landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await run('short-landscape', { viewport: { width: 740, height: 360 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await run('portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const bad = Object.entries(results).filter(([, r]) => r.overlaps.length || r.clipped.length);
  console.log(bad.length === 0 && errors.length === 0 ? 'FIX4 QA PASS' : 'FIX4 QA FAIL');
  if (bad.length || errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
