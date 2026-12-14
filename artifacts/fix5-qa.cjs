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
  async function enter(page, mobile) {
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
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
  // Landscape: walk the crossing west -> east on foot (run held).
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'landscape');
    await enter(page, true);
    const geom = await page.evaluate(() => {
      const boat = __vv.exploration.getBoatPosition();
      const stoneZ = boat.z + 7;
      const cx = Math.sin(stoneZ * 0.0034) * 74 + Math.sin(stoneZ * 0.011) * 17;
      const riverY = 1.0 - (stoneZ / 500) * 5.0;
      return { stoneZ, cx, riverY };
    });
    await page.evaluate(({ stoneZ, cx }) => {
      const bx = cx - 44;
      __vv.player.teleport(bx, __vv.terrain.heightAt(bx, stoneZ) + 1.6, stoneZ);
      __vv.camRig.yaw = -Math.PI / 2;
      __vv.camRig.distance = 7;
      __vv.camRig.pitch = 0.35;
    }, geom);
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('fix5-crossing-start.jpg'), type: 'jpeg', quality: 90 });
    await page.keyboard.down('Shift');
    await page.keyboard.down('w');
    let crossed = false;
    let minY = Infinity;
    let lastX = geom.cx - 44;
    const deadline = Date.now() + 150000;
    let shotTaken = false;
    while (Date.now() < deadline) {
      const s = await page.evaluate(() => ({
        x: __vv.player.position.x, y: __vv.player.position.y, grounded: __vv.player.isGrounded,
      })).catch(() => null);
      if (!s) break;
      lastX = s.x;
      if (s.x > geom.cx - 10 && s.x < geom.cx + 10) minY = Math.min(minY, s.y);
      if (!shotTaken && s.x > geom.cx) {
        shotTaken = true;
        await page.screenshot({ path: shot('fix5-crossing-mid.jpg'), type: 'jpeg', quality: 90 }).catch(() => {});
      }
      if (s.x > geom.cx + 42) { crossed = true; break; }
      await page.waitForTimeout(700);
    }
    await page.keyboard.up('w');
    await page.keyboard.up('Shift');
    results.walk = { crossed, endX: +lastX.toFixed(1), centreX: +geom.cx.toFixed(1), minYOverStones: Number.isFinite(minY) ? +minY.toFixed(2) : null, riverY: +geom.riverY.toFixed(2) };
    await page.screenshot({ path: shot('fix5-crossing-east-bank.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }
  // Desktop + portrait: scenic proof of the graded chain.
  for (const [name, opts, mobile] of [
    ['desktop', { viewport: { width: 1280, height: 720 } }, false],
    ['portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true],
  ]) {
    const context = await browser.newContext(opts);
    await seed(context);
    const page = await context.newPage();
    wire(page, name);
    await enter(page, mobile);
    await page.evaluate(() => {
      const boat = __vv.exploration.getBoatPosition();
      const stoneZ = boat.z + 7;
      const cx = Math.sin(stoneZ * 0.0034) * 74 + Math.sin(stoneZ * 0.011) * 17;
      const bx = cx - 40;
      __vv.player.teleport(bx, __vv.terrain.heightAt(bx, stoneZ) + 2.5, stoneZ);
      __vv.camRig.yaw = -Math.PI / 2;
      __vv.camRig.distance = 10;
      __vv.camRig.pitch = 0.5;
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: shot(`fix5-stones-${name}.jpg`), type: 'jpeg', quality: 90 });
    results[name] = await page.evaluate(() => ({ state: window.__vv.gameState }));
    await context.close();
  }
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const ok = !errors.length && results.walk?.crossed === true;
  console.log(ok ? 'FIX5 QA PASS' : 'FIX5 QA FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
