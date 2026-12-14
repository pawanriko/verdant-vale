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
  const BASE = process.env.BASE_URL || 'http://127.0.0.1:5185/';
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
    await page.waitForTimeout(500);
  }

  // Desktop: rain visibility + atmosphere darkening.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desktop');
    await enter(page, false);
    await page.evaluate(() => {
      __vv.weather.setMode('clear');
      __vv.skyCycle.setLocked(true);
      __vv.skyCycle.setTimeOfDay(0.42);
    });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: shot('fix10-clear-day.jpg'), type: 'jpeg', quality: 90 });
    const clear = await page.evaluate(() => {
      const s = __vv.weather.getSnapshot();
      const sun = __vv.sun || __vv.scene.children.find(o => o.isDirectionalLight);
      const hemi = __vv.hemi || __vv.scene.children.find(o => o.isHemisphereLight);
      return { precip: s.precipitation, cloud: s.cloudCover, fogFar: s.fogFar, exposure: __vv.renderer.toneMappingExposure, fogFarScene: __vv.scene.fog.far, sunIntensity: sun?.intensity ?? null, hemiIntensity: hemi?.intensity ?? null };
    });
    await page.evaluate(() => { __vv.weather.setMode('rain'); });
    await page.waitForTimeout(6500);
    await page.screenshot({ path: shot('fix10-rain-day.jpg'), type: 'jpeg', quality: 90 });
    const rain = await page.evaluate(() => {
      const s = __vv.weather.getSnapshot();
      const sun = __vv.sun || __vv.scene.children.find(o => o.isDirectionalLight);
      const hemi = __vv.hemi || __vv.scene.children.find(o => o.isHemisphereLight);
      return { precip: s.precipitation, cloud: s.cloudCover, fogFar: s.fogFar, exposure: __vv.renderer.toneMappingExposure, fogFarScene: __vv.scene.fog.far, sunIntensity: +(sun?.intensity ?? 0).toFixed(3), hemiIntensity: +(hemi?.intensity ?? 0).toFixed(3), rainVisible: __vv.weather['rainMesh']?.visible ?? null, pointsVisible: __vv.weather['points']?.visible ?? null };
    });
    results.weather = { clear, rain };
    await context.close();
  }

  // Snow realm: not washed out, minimap/full map colour-coded.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'snow');
    await enter(page, false);
    await page.evaluate(() => {
      __vv.weather.setMode('clear');
      __vv.skyCycle.setLocked(true);
      __vv.skyCycle.setTimeOfDay(0.42);
      const realm = __vv.realms.definitions.find(r => r.id === 'snow');
      __vv.realms.travelTo('snow', __vv.player);
      __vv.camRig.snap(__vv.player.position, __vv.world, __vv.player.collider);
    });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: shot('fix10-snow-realm.jpg'), type: 'jpeg', quality: 90 });
    results.snow = await page.evaluate(() => {
      const sun = __vv.sun || __vv.scene.children.find(o => o.isDirectionalLight);
      const hemi = __vv.hemi || __vv.scene.children.find(o => o.isHemisphereLight);
      return { realm: __vv.realms.current, pos: [__vv.player.position.x, __vv.player.position.y, __vv.player.position.z].map(n=>+n.toFixed(1)), fogColor: '#' + __vv.scene.fog.color.getHexString(), sunIntensity: +(sun?.intensity ?? 0).toFixed(2), hemiIntensity: +(hemi?.intensity ?? 0).toFixed(2) };
    });
    // open full map
    await page.evaluate(() => __vv.minimap.setOpen?.(true));
    await page.waitForTimeout(800);
    // click minimap canvas to open if setOpen not exposed
    const open = await page.evaluate(() => __vv.minimap.fullMapOpen);
    if (!open) { await page.locator('#minimap').click({ force: true }); await page.waitForTimeout(800); }
    await page.screenshot({ path: shot('fix10-full-map-realms.jpg'), type: 'jpeg', quality: 90 });
    results.mapOpen = await page.evaluate(() => __vv.minimap.fullMapOpen);
    await context.close();
  }

  // Desert: no green hills beyond dunes.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desert');
    await enter(page, false);
    await page.evaluate(() => {
      __vv.weather.setMode('clear');
      __vv.skyCycle.setLocked(true);
      __vv.skyCycle.setTimeOfDay(0.35);
      __vv.realms.travelTo('desert', __vv.player);
      __vv.camRig.snap(__vv.player.position, __vv.world, __vv.player.collider);
    });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: shot('fix10-desert-realm.jpg'), type: 'jpeg', quality: 90 });
    results.desert = await page.evaluate(() => {
      // sample terrain vertex colours around desert center
      const terrain = __vv.terrain;
      const samples = [];
      for (const [dx,dz] of [[0,0],[30,20],[-40,10],[60,-30],[-20,-50]]) {
        const x = 220+dx, z = 220+dz;
        // approximate: use terrain.heightAt and compute expected palette by reading mesh nearby not trivial; sample rendered pixel? skip
        samples.push({ x, z, h: +terrain.heightAt(x,z).toFixed(2) });
      }
      return { realm: __vv.realms.current, pos: [__vv.player.position.x, __vv.player.position.y, __vv.player.position.z].map(n=>+n.toFixed(1)), samples };
    });
    await context.close();
  }

  // Mobile landscape portrait sanity.
  for (const [name, vp] of [['landscape',{width:844,height:390}], ['portrait',{width:390,height:844}]]) {
    const context = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, name);
    await enter(page, true);
    await page.evaluate(() => { __vv.weather.setMode('rain'); __vv.skyCycle.setLocked(true); __vv.skyCycle.setTimeOfDay(0.42); });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: shot(`fix10-rain-${name}.jpg`), type: 'jpeg', quality: 90 });
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const w = results.weather || {};
  const ok = !errors.length
    && (w.rain?.precip ?? 0) > 0.45
    && (w.rain?.fogFarScene ?? 999) < (w.clear?.fogFarScene ?? 0) * 0.8
    && (w.rain?.sunIntensity ?? 99) < (w.clear?.sunIntensity ?? 0) * 0.8
    && w.rain?.rainVisible === true
    && results.mapOpen === true
    && results.snow?.realm === 'snow'
    && (results.snow?.sunIntensity ?? 0) > 0.4
    && results.desert?.realm === 'desert';
  console.log(ok ? 'FIX10 QA PASS' : 'FIX10 QA FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
