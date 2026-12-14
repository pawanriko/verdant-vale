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
      lockTime: true, timeOfDay: 0.42, muted: true,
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

  // Collect burst: teleport onto a loot pickup and capture mid-burst.
  await page.evaluate(() => {
    const p = window.__vv.exploration.loot[1].position;
    window.__vv.player.teleport(p.x, p.y + 1, p.z);
  });
  await page.waitForTimeout(220);
  await page.screenshot({ path: shot('swarm3-collect-burst.jpg'), type: 'jpeg', quality: 88 });
  results.lootAfter = await page.evaluate(() => __vv.journey.save.progress.loot);
  results.collectArm = await page.evaluate(() => window.__vv.traveller.arms?.length ?? 'n/a');

  // Cave interior: stand at the cave loot inside the tunnel.
  await page.evaluate(() => {
    const p = window.__vv.exploration.loot[0].position;
    window.__vv.player.teleport(p.x, p.y + 1, p.z);
  });
  await page.waitForTimeout(1100);
  results.caveGrounded = await page.evaluate(() => __vv.player.isGrounded);
  await page.screenshot({ path: shot('swarm3-cave.jpg'), type: 'jpeg', quality: 88 });

  // Fountain jet animates.
  const jetScales = [];
  for (let i = 0; i < 3; i++) {
    jetScales.push(await page.evaluate(() => window.__vv.scene.getObjectByName('fountain-jet')?.scale.y ?? -1));
    await page.waitForTimeout(300);
  }
  results.jetScales = jetScales;

  // Stepping stone crossing: drop onto the centre stone by the boat.
  await page.evaluate(() => {
    const b = window.__vv.exploration.getBoatPosition();
    window.__vv.player.teleport(b.x, b.y + 6, b.z);
  });
  await page.waitForTimeout(1800);
  results.stoneLanding = await page.evaluate(() => ({
    grounded: __vv.player.isGrounded,
    y: __vv.player.position.y,
    boatY: __vv.exploration.getBoatPosition().y,
  }));
  await page.screenshot({ path: shot('swarm3-stones.jpg'), type: 'jpeg', quality: 88 });

  results.explorationColliders = await page.evaluate(() => __vv.exploration.colliders?.length ?? -1);

  // Desktop + portrait smoke captures.
  for (const [name, opts, file] of [
    ['desktop', { viewport: { width: 1280, height: 720 } }, 'swarm3-desktop.jpg'],
    ['portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'swarm3-portrait.jpg'],
  ]) {
    const c = await browser.newContext(opts);
    const p = await c.newPage();
    p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    await p.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: shot(file), type: 'jpeg', quality: 85 });
    results[name] = await p.evaluate(() => !!window.__vv);
    await c.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
