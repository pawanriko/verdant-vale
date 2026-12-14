const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  await context.addInitScript(() => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify({
      quality: 'balanced', fpsLimit: 0, renderScale: 0.8, adaptiveResolution: false,
      shadows: true, effects: false, grade: 'natural', weatherMode: 'clear',
      lockTime: false, muted: true,
      controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
    }));
    localStorage.removeItem('verdant-vale-progress-v1');
  });
  const page = await context.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  // River at midnight should be dim, not glowing.
  await page.evaluate(() => { __vv.skyCycle.setLocked(true); __vv.skyCycle.setTimeOfDay(0); });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shot('swarm2-river-night.jpg'), type: 'jpeg', quality: 88 });

  // Realm weather gating.
  await page.evaluate(() => { __vv.skyCycle.setTimeOfDay(0.42); __vv.realms.travelTo('desert', __vv.player); });
  await page.waitForTimeout(900);
  await page.evaluate(() => __vv.weather.setMode('snow'));
  await page.waitForTimeout(300);
  results.desertSnowRemap = await page.evaluate(() => __vv.weather.current);
  await page.screenshot({ path: shot('swarm2-desert-tint.jpg'), type: 'jpeg', quality: 88 });
  await page.evaluate(() => { __vv.weather.setMode('clear'); __vv.realms.travelTo('snow', __vv.player); });
  await page.waitForTimeout(900);
  await page.evaluate(() => __vv.weather.setMode('rain'));
  await page.waitForTimeout(300);
  results.snowRainRemap = await page.evaluate(() => __vv.weather.current);
  await page.screenshot({ path: shot('swarm2-snow-tint.jpg'), type: 'jpeg', quality: 88 });

  // Respawn resets ambience to valley.
  await page.evaluate(() => { __vv.weather.setMode('clear'); __vv.realms.travelTo('desert', __vv.player); });
  await page.waitForTimeout(700);
  await page.keyboard.press('r');
  await page.waitForTimeout(800);
  results.afterRespawnRealm = await page.evaluate(() => __vv.realms.current);

  // Rain streaks + lightning bolt capture.
  await page.evaluate(() => __vv.weather.setMode('rain'));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: shot('swarm2-rain-streaks.jpg'), type: 'jpeg', quality: 88 });
  await page.evaluate(() => __vv.weather.setMode('thunderstorm'));
  let boltSeen = false;
  for (let i = 0; i < 24 && !boltSeen; i++) {
    await page.waitForTimeout(400);
    boltSeen = await page.evaluate(() => __vv.weather.getSnapshot().lightning > 0.25 && !!__vv.weather.boltMesh);
    if (boltSeen) break;
  }
  results.boltSeen = boltSeen;
  if (boltSeen) await page.screenshot({ path: shot('swarm2-lightning.jpg'), type: 'jpeg', quality: 88 });
  await page.evaluate(() => __vv.weather.setMode('clear'));

  // Portrait smoke check.
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const ppage = await pctx.newPage();
  ppage.on('pageerror', e => errors.push(`portrait: ${e.message}`));
  await ppage.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await ppage.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await ppage.waitForTimeout(1200);
  await ppage.screenshot({ path: shot('swarm2-portrait.jpg'), type: 'jpeg', quality: 85 });
  results.portraitReady = await ppage.evaluate(() => !!window.__vv);

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
