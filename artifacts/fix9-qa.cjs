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
  const BASE = process.env.BASE_URL || 'http://127.0.0.1:5184/';
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};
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
  async function enter(page, mobile) {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__vv.player.isGrounded, null, { timeout: 20000, polling: 300 }).catch(() => {});
    await page.waitForTimeout(400);
  }

  async function measure(page, name) {
    return await page.evaluate((name) => {
      const vv = window.__vv;
      const s = vv.terrain.findSpawn();
      const p = vv.player.position;
      const l = vv.journey.landmarks[0].position;
      const toGoal = { x: l.x - p.x, z: l.z - p.z };
      const goalDist = Math.hypot(toGoal.x, toGoal.z);
      const goalDir = { x: toGoal.x / goalDist, z: toGoal.z / goalDist };
      const yaw = vv.camRig.yaw;
      const camForward = { x: -Math.sin(yaw), z: -Math.cos(yaw) }; // same basis as player
      const dot = camForward.x * goalDir.x + camForward.z * goalDir.z;
      const angleDeg = +(Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI).toFixed(1);
      const sampleStep = (dx, dz, label) => {
        const pts = [];
        for (let t = 0; t <= 8; t += 1) pts.push(+vv.terrain.heightAt(p.x + dx * t, p.z + dz * t).toFixed(2));
        return { label, pts, maxRise: +Math.max(0, ...pts.slice(1).map((h, i) => +(h - pts[i]).toFixed(2))).toFixed(2) };
      };
      const forwardStep = sampleStep(camForward.x, camForward.z, 'camera-forward');
      const goalStep = sampleStep(goalDir.x, goalDir.z, 'toward-goal');
      // local slope around spawn
      let maxSlope = 0;
      for (let d = 0; d < 8; d++) {
        const a = (d / 8) * Math.PI * 2;
        maxSlope = Math.max(maxSlope, Math.abs(vv.terrain.heightAt(p.x + Math.cos(a) * 2, p.z + Math.sin(a) * 2) - vv.terrain.heightAt(p.x, p.z)));
      }
      return {
        name,
        spawn: [+s.x.toFixed(1), +s.z.toFixed(1)],
        player: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)],
        goalDist: +goalDist.toFixed(1),
        angleDeg,
        yaw: +yaw.toFixed(3),
        maxSlope2m: +maxSlope.toFixed(3),
        forwardStep,
        goalStep,
      };
    }, name);
  }

  // Desktop
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desktop');
    await enter(page, false);
    results.desktop = await measure(page, 'desktop');
    // simulate first forward movement
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(900);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(300);
    results.desktop.afterWalk = await page.evaluate(() => {
      const vv = window.__vv; const p = vv.player.position; const l = vv.journey.landmarks[0].position;
      return { distToGoal: +Math.hypot(l.x - p.x, l.z - p.z).toFixed(2), speed: +vv.player.horizontalSpeed.toFixed(2), pos: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)] };
    });
    await page.screenshot({ path: shot('fix9-spawn-desktop.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }
  // Landscape mobile
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'landscape');
    await enter(page, true);
    results.landscape = await measure(page, 'landscape');
    await page.screenshot({ path: shot('fix9-spawn-landscape.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }
  // Portrait
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'portrait');
    await enter(page, true);
    results.portrait = await measure(page, 'portrait');
    await page.screenshot({ path: shot('fix9-spawn-portrait.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const d = results.desktop || {};
  const ok = !errors.length && d.angleDeg < 25 && d.maxSlope2m < 0.8 && (d.afterWalk?.distToGoal ?? 999) < d.goalDist - 1.5;
  console.log(ok ? 'FIX9 QA PASS' : 'FIX9 QA FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
