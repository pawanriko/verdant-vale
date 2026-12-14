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

  async function newPage(context, name) {
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`${name} request: ${r.url()}`));
    return page;
  }
  async function enter(page) {
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForTimeout(700);
  }
  async function wake(page) {
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
  }
  const seed = async context => context.addInitScript(s => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify(s));
    localStorage.removeItem('verdant-vale-progress-v1');
    localStorage.removeItem('verdant-vale-progress-v1-backup');
  }, baseSettings);

  // ---------- Mobile landscape: stones, weather, race, mount, smoke ----------
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await newPage(context, 'landscape');
    await enter(page);

    // Stepping stones: land on west/mid/east stones and confirm grounded tops.
    results.stones = await page.evaluate(async () => {
      const boat = __vv.exploration.getBoatPosition();
      const z = boat.z;
      const centerX = Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
      const riverY = 1.0 - (z / 500) * 5.0;
      const stoneZ = z + 7;
      const probes = [];
      for (const off of [-31, -15, 0, 15, 31]) {
        const x = centerX + off;
        const ground = __vv.terrain.heightAt(x, stoneZ);
        const expectTop = Math.abs(off) >= 24 ? Math.max(riverY + 0.35, ground + 0.12) : riverY + 0.35;
        __vv.player.teleport(x, expectTop + 1.3, stoneZ);
        await new Promise(r => setTimeout(r, 2400));
        probes.push({
          off,
          grounded: __vv.player.isGrounded,
          feetY: +__vv.player.position.y.toFixed(2),
          expectTop: +expectTop.toFixed(2),
          bankGround: +ground.toFixed(2),
          riverY: +riverY.toFixed(2),
        });
      }
      return probes;
    });
    await page.evaluate(() => {
      const boat = __vv.exploration.getBoatPosition();
      const z = boat.z;
      const centerX = Math.sin(z * 0.0034) * 74 + Math.sin(z * 0.011) * 17;
      const x = centerX - 38;
      __vv.player.teleport(x, __vv.terrain.heightAt(x, z + 7) + 2, z + 7);
      __vv.camRig.yaw = -Math.PI / 2;
      __vv.camRig.distance = 9;
      __vv.camRig.pitch = 0.32;
    });
    await wake(page);
    await page.screenshot({ path: shot('phase4-stones.jpg'), type: 'jpeg', quality: 90 });

    // Weather respects realm (manual modes).
    results.weather = await page.evaluate(async () => {
      const out = {};
      const wait = ms => new Promise(r => setTimeout(r, ms));
      __vv.weather.setMode('rain');
      await wait(500);
      out.valleyRain = __vv.weather.getSnapshot().kind;
      __vv.realms.travelTo('desert', __vv.player);
      await wait(600);
      out.desertRainMode = __vv.weather.getSnapshot().kind;
      __vv.weather.setMode('thunderstorm');
      await wait(500);
      out.desertThunderMode = __vv.weather.getSnapshot().kind;
      __vv.realms.travelTo('floating', __vv.player);
      await wait(600);
      out.floatingThunderMode = __vv.weather.getSnapshot().kind;
      __vv.weather.setMode('rain');
      await wait(500);
      out.floatingRainMode = __vv.weather.getSnapshot().kind;
      __vv.realms.travelTo('valley', __vv.player);
      __vv.weather.setMode('clear');
      await wait(400);
      return out;
    });
    await page.screenshot({ path: shot('phase4-realm-return.jpg'), type: 'jpeg', quality: 85 });

    // Race: start, cancel from mid-course, then exhausted-bonus finish pays 0 shards.
    await page.evaluate(() => {
      const r0 = __vv.exploration.raceRings[0];
      __vv.player.teleport(r0.x, r0.y, r0.z);
    });
    await page.waitForFunction(() => __vv.sideQuests?.raceRunning, null, { timeout: 20000, polling: 250 }).catch(() => {});
    results.raceStarted = await page.evaluate(() => __vv.sideQuests.raceRunning);
    await page.evaluate(() => {
      const r3 = __vv.exploration.raceRings[3];
      __vv.player.teleport(r3.x + 30, r3.y + 4, r3.z);
    });
    await page.keyboard.press('e');
    await page.waitForTimeout(900);
    results.raceCancelAnywhere = await page.evaluate(() => ({
      running: __vv.sideQuests.raceRunning,
      message: __vv.journey.message,
    }));

    results.raceFarm = await page.evaluate(async () => {
      const progress = __vv.journey.save.progress;
      progress.raceBest = 999;
      progress.raceBonuses = 5;
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const rings = __vv.exploration.raceRings;
      __vv.player.teleport(rings[0].x, rings[0].y, rings[0].z);
      // Wait for the race to arm (suppression clears once we leave/enter range).
      for (let i = 0; i < 24 && !__vv.sideQuests.raceRunning; i++) {
        if (i === 8) { const r = rings[0]; __vv.player.teleport(r.x + 40, r.y + 6, r.z); }
        if (i === 14) { const r = rings[0]; __vv.player.teleport(r.x, r.y, r.z); }
        await wait(300);
      }
      const started = __vv.sideQuests.raceRunning;
      const currencyBefore = progress.currency;
      const xpBefore = progress.xp;
      for (let i = 0; i < rings.length; i++) {
        const r = rings[i];
        __vv.player.teleport(r.x, r.y, r.z);
        await wait(450);
        if (!__vv.sideQuests.raceRunning) break;
      }
      await wait(500);
      return {
        started,
        finished: !__vv.sideQuests.raceRunning,
        currencyDelta: progress.currency - currencyBefore,
        xpDelta: progress.xp - xpBefore,
        bonuses: progress.raceBonuses,
        message: __vv.journey.message,
      };
    });

    // Mount must not hijack vendor Interact; ridden grazer gait follows speed.
    results.vendorGuard = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const vendor = __vv.exploration.getVendorPosition();
      __vv.player.teleport(vendor.x + 1.5, vendor.y + 1.6, vendor.z + 1.5);
      const animal = __vv.life.animals[0];
      animal.x = vendor.x + 2; animal.z = vendor.z + 2;
      await wait(400);
      return { setup: true };
    });
    await page.keyboard.press('e');
    await page.waitForTimeout(800);
    results.vendorGuard.mountedAtVendor = await page.evaluate(() => __vv.mountedAnimal !== null);

    results.mountedGait = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const spawn = __vv.terrain.findSpawn();
      __vv.player.teleport(spawn.x, spawn.y + 1.6, spawn.z);
      const animal = __vv.life.animals[0];
      animal.x = spawn.x + 1.2; animal.z = spawn.z + 1.2;
      await wait(350);
      return { ok: true };
    });
    await page.keyboard.press('e');
    await page.waitForTimeout(700);
    const mountState = await page.evaluate(() => ({ mounted: __vv.mountedAnimal !== null }));
    if (mountState.mounted) {
      await page.keyboard.down('w');
      await page.waitForTimeout(1400);
      results.mountedGait.speed = await page.evaluate(() => {
        const a = __vv.mountedAnimal;
        return a ? { animalSpeed: +a.speed.toFixed(2), playerSpeed: +__vv.player.horizontalSpeed.toFixed(2), legRot: +a.legs[0].rotation.z.toFixed(3) } : null;
      });
      await page.waitForTimeout(350);
      const leg2 = await page.evaluate(() => __vv.mountedAnimal ? +__vv.mountedAnimal.legs[0].rotation.z.toFixed(3) : null);
      if (results.mountedGait.speed) results.mountedGait.speed.legRot2 = leg2;
      await page.keyboard.up('w');
      await wake(page);
      await page.screenshot({ path: shot('phase4-riding.jpg'), type: 'jpeg', quality: 90 });
    }
    results.mountedGait.mounted = mountState.mounted;

    // Night smoke dimming: measure smoke light by day vs night near the village.
    results.smoke = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const vendor = __vv.exploration.getVendorPosition();
      __vv.player.teleport(vendor.x + 14, vendor.y + 2, vendor.z + 16);
      __vv.camRig.yaw = Math.PI * 0.75;
      __vv.skyCycle.setTimeOfDay(0.42);
      await wait(700);
      const dayC = __vv.exploration.smokeLight.value;
      const day = [dayC.r, dayC.g, dayC.b].map(v => +v.toFixed(2));
      const daySum = +(day[0] + day[1] + day[2]).toFixed(2);
      __vv.skyCycle.setTimeOfDay(0.0);
      await wait(900);
      const nightC = __vv.exploration.smokeLight.value;
      const night = [nightC.r, nightC.g, nightC.b].map(v => +v.toFixed(2));
      const nightSum = +(night[0] + night[1] + night[2]).toFixed(2);
      return { daySum, nightSum, day, night };
    });
    await wake(page);
    await page.screenshot({ path: shot('phase4-village-night.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  // ---------- Portrait smoke check ----------
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await newPage(context, 'portrait');
    await enter(page);
    await wake(page);
    await page.screenshot({ path: shot('phase4-portrait.jpg'), type: 'jpeg', quality: 90 });
    results.portrait = await page.evaluate(() => ({ ready: !!window.__vv, state: window.__vv.gameState }));
    await context.close();
  }

  // ---------- Desktop check ----------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await newPage(context, 'desktop');
    await enter(page);
    await wake(page);
    await page.screenshot({ path: shot('phase4-desktop.jpg'), type: 'jpeg', quality: 90 });
    results.desktop = await page.evaluate(() => ({ ready: !!window.__vv, state: window.__vv.gameState }));
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
