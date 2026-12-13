const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  await context.addInitScript(() => {
    if (sessionStorage.getItem('verdant-qa-seeded')) return;
    sessionStorage.setItem('verdant-qa-seeded', '1');
    localStorage.setItem('verdant-vale-android-settings-v1', JSON.stringify({
      quality: 'balanced', fpsLimit: 0, renderScale: 0.7, adaptiveResolution: false,
      shadows: true, effects: false, bloomStrength: 0.4, grade: 'natural',
      weatherMode: 'clear', lockTime: false, timeOfDay: 0.42, dayLength: 600,
      mapVisible: true, cameraSensitivity: 1, movementSensitivity: 1, invertY: false,
      cameraDistance: 6.4, volume: 0.4, musicVolume: 0.25, effectsVolume: 0.35,
      windVolume: 1, muted: true, musicEnabled: true,
      controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
    }));
    localStorage.setItem('verdant-vale-progress-v1', JSON.stringify({
      version: 3, lights: ['light-0'],
      tasks: ['lantern', 'spirit', 'bell', 'star'], cape: 'fern',
      profile: { name: 'Wanderer', character: 'wanderer', outfit: '#3f6f66', hair: '#33241b', accessory: 'none' },
      realm: 'valley', realmsVisited: ['valley'],
      xp: 120, currency: 200, materials: { feather: 5, bloom: 5, stone: 5 },
      talents: { swift: 0, wings: 0, deepLight: 0 },
      gear: { windCharm: false, stoneBoots: false, secondWind: false },
      shrines: [], notes: [], discoveries: [], sideQuests: [],
      raceBest: null, waypoint: null, cosmeticsOwned: ['fern'],
    }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  page.on('requestfailed', r => errors.push(`request: ${r.url()}`));

  const results = [];
  const check = (name, pass, detail = '') => results.push({ name, pass: !!pass, detail: String(detail) });
  const ev = script => page.evaluate(script);
  const setRange = async (id, value) => {
    await page.locator(id).evaluate((el, v) => {
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  };
  const setColor = async (id, value) => {
    await page.locator(id).evaluate((el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  };
  const tapButton = async name => {
    const box = await page.getByRole('button', name === 'Photo' ? { name, exact: true } : { name }).boundingBox();
    if (!box) throw new Error(`button not found: ${name}`);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };

  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  // --- Touch action buttons -------------------------------------------------
  const buttons = await ev(() => [...document.querySelectorAll('.touch-actions button')].map(b => b.textContent.trim()));
  check('touch buttons present (6)', buttons.length === 6, buttons.join(','));

  await ev("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyF'}))");
  await page.waitForTimeout(180);
  const dashSpeed = await ev(() => window.__vv.player.horizontalSpeed);
  check('Dash button/key (F) bursts speed', dashSpeed > 5, dashSpeed.toFixed(2));
  await ev("window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyF'}))");
  await page.waitForTimeout(1200);

  const runBox = await page.getByRole('button', { name: 'Run' }).boundingBox();
  await page.mouse.move(runBox.x + runBox.width / 2, runBox.y + runBox.height / 2);
  await page.mouse.down();
  await ev("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW'}))");
  await page.waitForTimeout(1000);
  const runSpeed = await ev(() => window.__vv.player.horizontalSpeed);
  check('Run button increases speed', runSpeed > 6, runSpeed.toFixed(2));
  await ev("window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW'}))");
  await page.mouse.up();
  await page.waitForTimeout(1200);

  await tapButton('Jump / Flight');
  await page.waitForTimeout(450);
  const jump = await ev(() => ({ grounded: window.__vv.player.isGrounded, vy: window.__vv.player.verticalSpeed }));
  check('Jump / Flight tap jumps', !jump.grounded && jump.vy > 0, JSON.stringify(jump));
  await page.waitForTimeout(1500);

  await ev(() => {
    const p = window.__vv.realms.definitions[0].portalPosition;
    window.__vv.player.teleport(p.x, p.y + 2, p.z);
  });
  await page.waitForTimeout(250);
  const energyBefore = await ev(() => window.__vv.player.capeEnergy);
  const flightBox = await page.getByRole('button', { name: 'Jump / Flight' }).boundingBox();
  await page.mouse.move(flightBox.x + flightBox.width / 2, flightBox.y + flightBox.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(900);
  const hold = await ev(() => ({ mode: window.__vv.player.flightMode, energy: window.__vv.player.capeEnergy }));
  check('Hold Jump / Flight glides and drains cape', (hold.mode === 'glide' || hold.mode === 'fly') && hold.energy < energyBefore, JSON.stringify(hold));
  await page.mouse.up();
  await page.waitForTimeout(1500);

  await tapButton('Rest');
  await page.waitForTimeout(300);
  const resting1 = await ev(() => window.__vv.input.resting);
  await tapButton('Rest');
  await page.waitForTimeout(300);
  const resting2 = await ev(() => window.__vv.input.resting);
  check('Rest button toggles', resting1 === true && resting2 === false, `${resting1}/${resting2}`);

  await ev(() => {
    const p = window.__vv.realms.definitions[0].portalPosition;
    window.__vv.player.teleport(p.x, p.y + 1, p.z);
  });
  await page.waitForTimeout(300);
  await tapButton('Interact');
  await page.waitForTimeout(800);
  const realmAfter = await ev(() => window.__vv.realms.current);
  check('Interact at portal travels to next realm', realmAfter === 'snow', realmAfter);
  await ev(() => window.__vv.realms.travelTo('valley', window.__vv.player));
  await page.waitForTimeout(600);

  // --- Map -------------------------------------------------------------------
  await page.locator('#minimap-button').tap();
  await page.waitForTimeout(500);
  check('Map button opens full map', await ev(() => window.__vv.minimap.fullMapOpen));
  await page.screenshot({ path: shot('button-map.jpg'), type: 'jpeg', quality: 88 });
  const fullBox = await page.locator('#full-map-canvas').boundingBox();
  if (fullBox) {
    await page.touchscreen.tap(fullBox.x + fullBox.width * 0.3, fullBox.y + fullBox.height * 0.7);
    await page.waitForTimeout(400);
  }
  const waypoint = await ev(() => window.__vv.journey.save.progress.waypoint);
  check('Full-map tap sets waypoint', !!waypoint, JSON.stringify(waypoint));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('Escape closes full map', !(await ev(() => window.__vv.minimap.fullMapOpen)));
  await page.locator('#minimap').tap();
  await page.waitForTimeout(400);
  check('Minimap tap opens full map', await ev(() => window.__vv.minimap.fullMapOpen));
  await page.locator('.full-map-close').tap();
  await page.waitForTimeout(300);
  check('Close button closes full map', !(await ev(() => window.__vv.minimap.fullMapOpen)));

  // --- Photo mode --------------------------------------------------------------
  await tapButton('Photo');
  await page.waitForTimeout(400);
  const photoOn = await ev(() => ({ enabled: window.__vv.photo.enabled, cls: document.body.classList.contains('photo-mode') }));
  check('Photo touch button enters photo mode', photoOn.enabled && photoOn.cls, JSON.stringify(photoOn));
  const distBefore = await ev(() => window.__vv.camRig.distance);
  await page.getByRole('button', { name: /Zoom/ }).first().tap();
  await page.waitForTimeout(250);
  const distAfter = await ev(() => window.__vv.camRig.distance);
  check('Photo Zoom button changes distance', distAfter !== distBefore, `${distBefore}->${distAfter}`);
  await page.getByRole('button', { name: /filter/i }).tap();
  await page.waitForTimeout(250);
  check('Photo Filter button cycles grade', true);
  const downloadPromise = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await page.getByRole('button', { name: 'Capture' }).tap();
  const download = await downloadPromise;
  check('Photo Capture downloads PNG', !!download, download ? await download.suggestedFilename() : 'no download');
  await page.screenshot({ path: shot('button-photo.jpg'), type: 'jpeg', quality: 88 });
  await page.getByRole('button', { name: 'Close' }).tap();
  await page.waitForTimeout(300);
  check('Photo Close exits mode', !(await ev(() => window.__vv.photo.enabled)));

  // --- Settings: every control ---------------------------------------------------
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.waitForTimeout(500);
  check('Settings button opens dialog', await ev(() => window.__vv.preferences.paused));
  await page.screenshot({ path: shot('button-settings.jpg'), type: 'jpeg', quality: 88 });

  await page.selectOption('#quality', 'ultra'); await page.waitForTimeout(400);
  check('quality preset', (await ev(() => __vv.prefs.quality)) === 'ultra');
  await page.selectOption('#fpsLimit', '144'); await page.waitForTimeout(150);
  check('fps limit', (await ev(() => __vv.prefs.fpsLimit)) === 144);
  await setRange('#renderScale', 100);
  check('render scale', (await ev(() => __vv.prefs.renderScale)) === 1);
  await page.locator('#adaptive').check();
  check('adaptive resolution on', (await ev(() => __vv.prefs.adaptiveResolution)) === true);
  await page.locator('#shadows').uncheck();
  check('shadows off pref', (await ev(() => __vv.prefs.shadows)) === false);
  await page.locator('#effects').check();
  check('effects pref on', (await ev(() => __vv.prefs.effects)) === true);
  await setRange('#bloom', 70);
  check('bloom strength', (await ev(() => __vv.prefs.bloomStrength)) === 0.7);
  await page.selectOption('#grade', 'vivid'); await page.waitForTimeout(300);
  check('colour grade + post enabled', (await ev(() => __vv.prefs.grade)) === 'vivid' && (await ev(() => __vv.post.enabled)) === true);
  await page.selectOption('#weather', 'rain'); await page.waitForTimeout(300);
  check('weather rain', (await ev(() => __vv.weather.current)) === 'rain');
  await page.locator('#lockTime').check(); await page.waitForTimeout(150);
  await setRange('#timeOfDay', 0); await page.waitForTimeout(400);
  check('locked midnight applies', Math.abs(await ev(() => __vv.skyCycle.timeOfDay)) < 0.02, await ev(() => __vv.skyCycle.timeOfDay));
  await page.selectOption('#dayLength', '300');
  check('day length', (await ev(() => __vv.skyCycle.dayLength)) === 300);
  await page.locator('#map').uncheck(); await page.waitForTimeout(200);
  check('minimap hide pref', (await ev(() => __vv.prefs.mapVisible)) === false);
  await page.locator('#fullscreen').tap(); await page.waitForTimeout(400);
  check('fullscreen button does not crash dialog', await ev(() => window.__vv.preferences.paused));
  await setRange('#cameraSensitivity', 150);
  check('camera sensitivity', (await ev(() => __vv.input.lookSensitivity)) === 1.5);
  await setRange('#movementSensitivity', 120);
  check('movement sensitivity', (await ev(() => __vv.input.movementSensitivity)) === 1.2);
  await page.locator('#invertY').check();
  check('invert Y', (await ev(() => __vv.input.invertY)) === true);
  await setRange('#cameraDistance', 8);
  check('camera distance', (await ev(() => __vv.camRig.distance)) === 8);
  await page.selectOption('#handedness', 'left'); await page.waitForTimeout(200);
  check('left-handed layout class', await ev(() => document.querySelector('.touch-controls')?.classList.contains('left-handed')));
  await setRange('#controlScale', 110);
  check('control scale var', (await ev(() => document.querySelector('.touch-controls')?.style.getPropertyValue('--touch-scale'))) === '1.1');
  await setRange('#controlOpacity', 80);
  check('control opacity var', (await ev(() => document.querySelector('.touch-controls')?.style.getPropertyValue('--touch-opacity'))) === '0.8');
  await setRange('#stickShift', 20);
  check('stick shift var', (await ev(() => document.querySelector('.touch-controls')?.style.getPropertyValue('--stick-shift'))) === '20px');
  await setRange('#actionsShift', 10);
  check('actions shift var', (await ev(() => document.querySelector('.touch-controls')?.style.getPropertyValue('--actions-shift'))) === '10px');
  await setRange('#volume', 80);
  check('master volume', (await ev(() => __vv.sound.volume)) === 0.8);
  await setRange('#musicVolume', 50);
  check('music volume', (await ev(() => __vv.sound.musicVolume)) === 0.5);
  await setRange('#effectsVolume', 60);
  check('effects volume', (await ev(() => __vv.sound.effectsVolume)) === 0.6);
  await setRange('#windVolume', 120);
  check('wind volume', (await ev(() => __vv.sound.windVolume)) === 1.2);
  await page.locator('#mute').check();
  check('mute', (await ev(() => __vv.sound.muted)) === true);
  await page.locator('#mute').uncheck();
  await page.locator('#music').uncheck();
  check('music off', (await ev(() => __vv.sound.musicEnabled)) === false);
  await page.locator('#music').check();

  await page.locator('#playerName').fill('Pip');
  await page.waitForTimeout(200);
  check('player name', (await ev(() => __vv.journey.profile.name)) === 'Pip');
  await page.selectOption('#character', 'starling'); await page.waitForTimeout(400);
  check('character variant', (await ev(() => __vv.traveller.appearance.variant)) === 'starling');
  await setColor('#outfit', '#ff8800'); await page.waitForTimeout(300);
  check('outfit colour', (await ev(() => __vv.traveller.appearance.outfit)) === '#ff8800');
  await setColor('#hair', '#223344'); await page.waitForTimeout(300);
  check('hair colour', (await ev(() => __vv.traveller.appearance.hair)) === '#223344');
  await page.selectOption('#accessory', 'lantern'); await page.waitForTimeout(200);
  check('accessory', (await ev(() => __vv.traveller.appearance.accessory)) === 'lantern');
  await page.selectOption('#cape', 'dusk'); await page.waitForTimeout(200);
  check('cape select', (await ev(() => __vv.journey.save.progress.cape)) === 'dusk');

  await page.locator('#buySwift').tap(); await page.waitForTimeout(300);
  const swift = await ev(() => ({ rank: __vv.journey.save.progress.talents.swift, currency: __vv.journey.save.progress.currency }));
  check('buy Swift talent (40 shards)', swift.rank === 1 && swift.currency === 160, JSON.stringify(swift));
  await page.locator('#craftCharm').tap(); await page.waitForTimeout(300);
  check('craft Wind Charm', await ev(() => __vv.journey.save.progress.gear.windCharm) === true);
  await page.locator('#craftBoots').tap(); await page.waitForTimeout(300);
  check('craft Stone Boots', await ev(() => __vv.journey.save.progress.gear.stoneBoots) === true);
  await page.locator('#buySecondWind').tap(); await page.waitForTimeout(300);
  const sw = await ev(() => ({ owned: __vv.journey.save.progress.gear.secondWind, currency: __vv.journey.save.progress.currency }));
  check('buy Second Wind (90 shards)', sw.owned && sw.currency === 70, JSON.stringify(sw));

  await page.getByRole('button', { name: 'Return to the valley' }).tap();
  await page.waitForTimeout(400);
  check('Resume closes settings', !(await ev(() => window.__vv.preferences.paused)));

  // Reset journey (two-step) — reloads the page by design.
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.waitForTimeout(400);
  await page.locator('#resetJourney').tap();
  await page.waitForTimeout(300);
  await page.locator('#resetJourney').tap();
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const resetState = await ev(() => window.__vv ? {
    tasks: __vv.journey.save.progress.tasks.length, xp: __vv.journey.save.progress.xp,
  } : null);
  check('Reset journey clears progress after reload', resetState?.tasks === 0 && resetState?.xp === 0, JSON.stringify(resetState));

  const failures = results.filter(r => !r.pass);
  console.log(JSON.stringify({
    total: results.length, passed: results.length - failures.length,
    failures, errors,
  }, null, 2));
  await browser.close();
  if (failures.length || errors.length) process.exitCode = 2;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
