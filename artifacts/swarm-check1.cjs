const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};

  async function runView(name, contextOptions, file) {
    const context = await browser.newContext(contextOptions);
    await context.addInitScript(() => {
      localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify({
        quality: 'balanced', fpsLimit: 90, renderScale: 0.8, adaptiveResolution: false,
        shadows: true, effects: false, grade: 'natural', weatherMode: 'clear',
        lockTime: true, timeOfDay: 0.42, muted: true,
        controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
      }));
      localStorage.removeItem('verdant-vale-progress-v1');
    });
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);

    const bypassed = await page.evaluate(() => __vv.post.allocated);
    await page.evaluate(() => __vv.post.setEffects(true, 0.5));
    await page.waitForTimeout(600);
    const allocated = await page.evaluate(() => __vv.post.allocated);
    await page.evaluate(() => { __vv.post.setEffects(false, 0.5); __vv.post.setGrade('natural'); });
    await page.waitForTimeout(300);
    const freed = await page.evaluate(() => __vv.post.allocated);

    // Grass: move across cells, then confirm rooted world-anchored tufts remain.
    const before = await page.evaluate(() => __vv.player.position.x);
    await page.evaluate(() => {
      const p = window.__vv.player.position;
      window.__vv.player.teleport(p.x + 6, p.y + 1, p.z + 6);
    });
    await page.waitForTimeout(1200);
    const grass = await page.evaluate(() => {
      const geo = window.__vv.grass.mesh.geometry;
      const roots = geo.getAttribute('root');
      let visible = 0;
      let badY = 0;
      for (let i = 0; i < roots.count; i++) {
        const y = roots.getY(i);
        if (y < -9000) continue;
        visible++;
        const x = roots.getX(i); const z = roots.getZ(i);
        if (Math.abs(y - window.__vv.terrain.heightAt(x, z)) > 0.001) badY++;
      }
      return { visible, badY, instances: geo.instanceCount };
    });
    results[name] = { bypassed, allocated, freed, before, grass };
    await page.screenshot({ path: shot(file), type: 'jpeg', quality: 85 });
    await context.close();
  }

  await runView('desktop', { viewport: { width: 1280, height: 720 } }, 'swarm1-desktop.jpg');
  await runView('mobile-landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'swarm1-mobile-landscape.jpg');
  await runView('mobile-portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'swarm1-mobile-portrait.jpg');

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
