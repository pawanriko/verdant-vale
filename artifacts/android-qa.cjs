const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = name => path.join(__dirname, 'screenshots', name);

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await context.addInitScript(() => {
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify({
      quality: 'high', fpsLimit: 0, renderScale: 0.75, adaptiveResolution: false,
      shadows: true, effects: true, bloomStrength: 0.35, grade: 'golden',
      weatherMode: 'clear', lockTime: true, timeOfDay: 0.42, dayLength: 600,
      mapVisible: true, cameraSensitivity: 1, movementSensitivity: 1,
      invertY: false, cameraDistance: 6.4, volume: 0.4, musicVolume: 0.25,
      effectsVolume: 0.35, windVolume: 1, muted: true, musicEnabled: true,
      controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
    }));
    localStorage.removeItem('verdant-vale-progress-v1');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  page.on('requestfailed', r => errors.push(`request: ${r.url()} ${r.failure()?.errorText}`));

  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  const initial = await page.evaluate(() => ({
    inner: [innerWidth, innerHeight],
    coarse: matchMedia('(pointer: coarse)').matches,
    quality: __vv.prefs.quality,
    grade: __vv.prefs.grade,
    postEnabled: __vv.post.enabled,
    calls: __vv.renderer.info.render.calls,
    tris: __vv.renderer.info.render.triangles,
    touchButtons: [...document.querySelectorAll('.touch-actions button')].map(b => b.textContent.trim()),
  }));

  await page.screenshot({ path: shot('android-day-valley.jpg'), type: 'jpeg', quality: 88 });

  // Settings via real taps.
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot('android-settings.jpg'), type: 'jpeg', quality: 88 });
  await page.selectOption('#quality', 'ultra');
  await page.selectOption('#fpsLimit', '144');
  await page.selectOption('#grade', 'vivid');
  await page.selectOption('#weather', 'rain');
  await page.waitForTimeout(500);
  const settingsState = await page.evaluate(() => ({
    quality: __vv.prefs.quality,
    fpsLimit: __vv.prefs.fpsLimit,
    grade: __vv.prefs.grade,
    weatherMode: __vv.prefs.weatherMode,
    weatherCurrent: __vv.weather.current,
    postEnabled: __vv.post.enabled,
    pausedAfterChange: __vv.preferences.paused,
  }));
  await page.getByRole('button', { name: 'Return to the valley' }).tap();
  await page.waitForTimeout(400);

  // Joystick drag (mouse produces pointer events) and check actual movement.
  const before = await page.evaluate(() => __vv.player.position.toArray());
  const stick = await page.locator('.touch-stick').boundingBox();
  if (!stick) throw new Error('joystick missing');
  const cx = stick.x + stick.width / 2;
  const cy = stick.y + stick.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy - 46, { steps: 10 });
  await page.waitForTimeout(1000);
  const duringMove = await page.evaluate(() => ({
    speed: __vv.player.horizontalSpeed,
    pos: __vv.player.position.toArray(),
  }));
  await page.mouse.up();
  await page.waitForTimeout(300);
  const moved = Math.hypot(duringMove.pos[0] - before[0], duringMove.pos[2] - before[2]);

  // Real touch on Jump / Flight.
  const flight = page.getByRole('button', { name: 'Jump / Flight' });
  const fb = await flight.boundingBox();
  await page.touchscreen.tap(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.waitForTimeout(450);
  const flightState = await page.evaluate(() => ({
    grounded: __vv.player.isGrounded,
    mode: __vv.player.flightMode,
    vy: __vv.player.verticalSpeed,
  }));

  // Live/full map.
  await page.locator('#minimap-button').tap();
  await page.waitForTimeout(500);
  const mapState = await page.evaluate(() => ({ open: __vv.minimap.fullMapOpen, pos: __vv.player.position.toArray() }));
  await page.screenshot({ path: shot('android-full-map.jpg'), type: 'jpeg', quality: 88 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // Day / night / rain in the valley.
  await page.evaluate(() => {
    __vv.weather.setMode('clear');
    __vv.skyCycle.setLocked(true);
    __vv.skyCycle.setTimeOfDay(0.5);
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shot('android-day.jpg'), type: 'jpeg', quality: 88 });
  await page.evaluate(() => __vv.skyCycle.setTimeOfDay(0.0));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shot('android-night.jpg'), type: 'jpeg', quality: 88 });
  await page.evaluate(() => {
    __vv.skyCycle.setTimeOfDay(0.42);
    __vv.weather.setMode('rain');
  });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: shot('android-rain.jpg'), type: 'jpeg', quality: 88 });
  const skyState = await page.evaluate(() => ({
    time: __vv.skyCycle.timeOfDay,
    day: __vv.skyCycle.dayAmount,
    night: __vv.skyCycle.nightAmount,
    weather: __vv.weather.current,
    precip: __vv.weather.getSnapshot().precipitation,
  }));

  // Realms through the real portal manager.
  await page.evaluate(() => __vv.weather.setMode('clear'));
  const realmResults = [];
  for (const id of ['snow', 'desert', 'floating', 'valley']) {
    const ok = await page.evaluate(realmId => __vv.realms.travelTo(realmId, __vv.player), id);
    await page.waitForTimeout(1500);
    const state = await page.evaluate(() => ({
      current: __vv.realms.current,
      savedRealm: __vv.journey.save.progress.realm,
      pos: __vv.player.position.toArray().map(v => Math.round(v * 10) / 10),
    }));
    realmResults.push({ id, ok, ...state });
    await page.screenshot({ path: shot(`android-realm-${id}.jpg`), type: 'jpeg', quality: 88 });
  }

  const stats = await page.evaluate(() => ({
    ...__vv.frameStats.report(),
    calls: __vv.renderer.info.render.calls,
    tris: __vv.renderer.info.render.triangles,
    geometries: __vv.renderer.info.memory.geometries,
    textures: __vv.renderer.info.memory.textures,
  }));

  console.log(JSON.stringify({ initial, settingsState, moved, flightState, mapState, skyState, realmResults, stats, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
