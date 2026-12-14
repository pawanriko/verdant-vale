const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await context.addInitScript(() => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify({
      quality: 'balanced', fpsLimit: 0, renderScale: 0.8, adaptiveResolution: false,
      shadows: true, effects: false, grade: 'natural', weatherMode: 'clear', lockTime: false, muted: true,
      controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
    }));
    localStorage.removeItem('verdant-vale-progress-v1');
  });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  const read = label => page.evaluate(tag => {
    const btn = document.querySelector('#minimap-button');
    const rect = btn.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return {
      tag,
      idle: document.body.classList.contains('ui-idle'),
      pe: getComputedStyle(btn).pointerEvents,
      hit: document.elementFromPoint(cx, cy)?.id || document.elementFromPoint(cx, cy)?.className,
      speed: window.__vv.player.horizontalSpeed,
      keys: [...window.__vv.input.keys ?? []],
    };
  }, label).then(v => console.log(JSON.stringify(v)));
  await page.waitForTimeout(6500);
  await read('after-idle');
  await page.keyboard.down('w');
  await page.waitForTimeout(900);
  await read('while-w');
  await page.keyboard.up('w');
  await page.waitForTimeout(400);
  await read('after-w');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
