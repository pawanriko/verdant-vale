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
  async function stage(page) {
    await page.evaluate(() => {
      const z = __vv.player.position.z;
      const cx = Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
      const bx = cx + 22;
      __vv.player.teleport(bx, __vv.terrain.heightAt(bx, z) + 1.6, z);
      __vv.camRig.yaw = Math.PI / 2;
      __vv.camRig.distance = 7;
      __vv.camRig.pitch = 0.4;
    });
    await page.waitForTimeout(900);
  }
  async function enter(page) {
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(600);
  }
  const seed = async c => c.addInitScript(s => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
    localStorage.removeItem('verdant-vale-progress-v1');
    localStorage.removeItem('verdant-vale-progress-v1-backup');
  }, baseSettings);
  const wire = (page, name) => {
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`${name} req: ${r.url()}`));
  };
  const uniforms = page => page.evaluate(() => {
    const u = __vv.river.uniforms;
    return {
      dayness: +u.uDayness.value.toFixed(2),
      sky: '#' + u.uSky.value.getHexString(),
      deep: '#' + u.uDeep.value.getHexString(),
      shallow: '#' + u.uShallow.value.getHexString(),
    };
  });

  // Desktop: day / sunset / night river.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desktop');
    await enter(page);
    await stage(page);
    await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.42));
    await wake(page);
    await page.screenshot({ path: shot('fix3-river-day-desktop.jpg'), type: 'jpeg', quality: 90 });
    results.dayDesktop = await uniforms(page);
    await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.74));
    await wake(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('fix3-river-sunset-desktop.jpg'), type: 'jpeg', quality: 90 });
    results.sunsetDesktop = await uniforms(page);
    await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.0));
    await wake(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('fix3-river-night-desktop.jpg'), type: 'jpeg', quality: 90 });
    results.nightDesktop = await uniforms(page);
    await context.close();
  }
  // Landscape: day river.
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'landscape');
    await enter(page);
    await stage(page);
    await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.42));
    await wake(page);
    await page.screenshot({ path: shot('fix3-river-day-landscape.jpg'), type: 'jpeg', quality: 90 });
    results.dayLandscape = await uniforms(page);
    await context.close();
  }
  // Portrait: day river.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'portrait');
    await enter(page);
    await stage(page);
    await page.evaluate(() => { __vv.skyCycle.setTimeOfDay(0.42); __vv.camRig.yaw = Math.PI; __vv.camRig.distance = 9; });
    await wake(page);
    await page.screenshot({ path: shot('fix3-river-day-portrait.jpg'), type: 'jpeg', quality: 90 });
    results.dayPortrait = await uniforms(page);
    await context.close();
  }
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
