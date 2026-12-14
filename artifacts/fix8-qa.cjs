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
  async function wake(page) {
    await page.keyboard.down('w');
    await page.waitForFunction(() => !document.body.classList.contains('ui-idle'), null, { timeout: 15000, polling: 200 }).catch(() => {});
    await page.keyboard.up('w');
  }
  async function enter(page, mobile) {
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
    await page.waitForTimeout(400);
    if (mobile) await page.locator('#home-play').tap({ force: true });
    else await page.locator('#home-play').click({ force: true });
    await page.waitForFunction(() => window.__vv.gameState === 'playing', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__vv.player.isGrounded, null, { timeout: 20000, polling: 300 }).catch(() => {});
  }

  // Landscape: cooldown behaviour + portrait + settings + map pill.
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'landscape');
    await enter(page, true);
    await page.evaluate(() => {
      const s = __vv.terrain.findSpawn();
      __vv.player.teleport(s.x, s.y + 2, s.z);
    });
    await page.waitForFunction(() => window.__vv.player.isGrounded && window.__vv.player.horizontalSpeed < 0.5, null, { timeout: 20000, polling: 300 }).catch(() => {});
    await page.evaluate(() => {
      window.__speedSamples = [];
      window.__speedTimer = setInterval(() => {
        const dash = document.querySelector('.touch-action-btn[data-action="KeyF"]');
        window.__speedSamples.push({
          t: Math.round(performance.now()),
          speed: +__vv.player.horizontalSpeed.toFixed(2),
          cd: dash ? parseFloat(dash.style.getPropertyValue('--cd') || '0') : null,
          onCd: dash ? dash.classList.contains('on-cooldown') : null,
        });
      }, 50);
    });
    const dashBox = await page.locator('.touch-action-btn[data-action="KeyF"]').boundingBox();
    const cx = dashBox.x + dashBox.width / 2;
    const cy = dashBox.y + dashBox.height / 2;
    const dashState = () => page.evaluate(() => {
      const dash = document.querySelector('.touch-action-btn[data-action="KeyF"]');
      return {
        pressed: dash?.classList.contains('pressed') ?? null,
        cd: dash ? parseFloat(dash.style.getPropertyValue('--cd') || '0') : null,
        onCd: dash?.classList.contains('on-cooldown') ?? null,
        ariaDisabled: dash?.getAttribute('aria-disabled') ?? null,
        speed: +__vv.player.horizontalSpeed.toFixed(2),
      };
    });
    // First press (mouse hold so we can sample during the press): must dash.
    await wake(page);
    const tapAT0 = await page.evaluate(() => performance.now());
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.waitForTimeout(180);
    const duringTapA = await dashState();
    await page.mouse.up();
    await page.waitForTimeout(500);
    const samplesA = await page.evaluate(() => window.__speedSamples);
    const spikeA = Math.max(0, ...samplesA.filter(s => s.t >= tapAT0).map(s => s.speed));
    // Second press during cooldown: must be blocked at the touch layer.
    const beforeTapB = await dashState();
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.waitForTimeout(180);
    const duringTapB = await dashState();
    await page.mouse.up();
    await page.waitForTimeout(400);
    const samplesAll = await page.evaluate(() => { clearInterval(window.__speedTimer); return window.__speedSamples; });
    const spikeB = Math.max(0, ...samplesAll.filter(s => s.t >= tapAT0 + 800).map(s => s.speed));
    results.dash = {
      spikeAfterTapA: +spikeA.toFixed(2),
      duringTapA,
      beforeTapB,
      duringTapB,
      maxSpeedLateWindow: +spikeB.toFixed(2),
    };
    await page.waitForFunction(() => {
      const dash = document.querySelector('.touch-action-btn[data-action="KeyF"]');
      return dash && parseFloat(dash.style.getPropertyValue('--cd') || '0') < 0.05;
    }, null, { timeout: 25000, polling: 300 }).catch(() => {});
    results.dash.cdAfterWait = await page.evaluate(() => {
      const dash = document.querySelector('.touch-action-btn[data-action="KeyF"]');
      return dash ? { cd: parseFloat(dash.style.getPropertyValue('--cd') || '0'), onCd: dash.classList.contains('on-cooldown') } : null;
    });

    // Portrait reflects character + cape + accessory.
    await page.evaluate(() => {
      const progress = __vv.journey.save.progress;
      if (!progress.cosmeticsOwned.includes('comet')) progress.cosmeticsOwned.push('comet');
      progress.cape = 'comet';
      progress.profile.character = 'stonekeeper';
      progress.profile.accessory = 'lantern';
      progress.profile.outfit = '#334455';
      progress.profile.hair = '#222222';
      __vv.journey.save.persist();
    });
    await page.waitForTimeout(900);
    results.portraitSync = await page.evaluate(() => {
      const q = id => document.querySelector(`#${id}`);
      return {
        hoodFill: q('hud-hood')?.getAttribute('fill'),
        capeFill: q('hud-cape')?.getAttribute('fill'),
        beardDisplay: q('hud-beard')?.style.display,
        beardFill: q('hud-beard')?.getAttribute('fill'),
        lanternDisplay: q('hud-lantern')?.style.display,
        chestFill: q('hud-chest')?.getAttribute('fill'),
      };
    });
    await wake(page);
    await page.screenshot({ path: shot('fix8-hud-portrait-sync.jpg'), type: 'jpeg', quality: 90 });

    // Map pill gone; canvas still opens the full map.
    results.mapPill = await page.evaluate(() => document.querySelector('#minimap-button') === null);
    const mmBox = await page.locator('#minimap').boundingBox();
    await page.touchscreen.tap(mmBox.x + mmBox.width / 2, mmBox.y + mmBox.height / 2);
    await page.waitForTimeout(700);
    results.mapOpensFromCanvas = await page.evaluate(() => __vv.minimap.fullMapOpen);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Glass settings.
    await wake(page);
    await page.locator('.settings-button').tap({ force: true });
    await page.waitForTimeout(600);
    results.settingsGlass = await page.evaluate(() => {
      const panel = document.querySelector('.settings-panel');
      const cs = getComputedStyle(panel);
      return { backdrop: cs.backdropFilter, borderColor: cs.borderTopColor, open: panel.open };
    });
    await page.screenshot({ path: shot('fix8-settings-landscape.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  // Desktop: settings + default portrait colours.
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'desktop');
    await enter(page, false);
    await wake(page);
    await page.screenshot({ path: shot('fix8-hud-desktop.jpg'), type: 'jpeg', quality: 90 });
    results.desktopPortrait = await page.evaluate(() => ({
      hoodFill: document.querySelector('#hud-hood')?.getAttribute('fill'),
      beardDisplay: document.querySelector('#hud-beard')?.style.display,
    }));
    await page.locator('.settings-button').click({ force: true });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('fix8-settings-desktop.jpg'), type: 'jpeg', quality: 90 });
    await context.close();
  }

  // Portrait viewport: HUD + settings screenshots.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await seed(context);
    const page = await context.newPage();
    wire(page, 'portrait');
    await enter(page, true);
    await wake(page);
    await page.screenshot({ path: shot('fix8-hud-portrait.jpg'), type: 'jpeg', quality: 90 });
    results.portraitViewport = await page.evaluate(() => ({ state: window.__vv.gameState, mapPill: document.querySelector('#minimap-button') === null }));
    await context.close();
  }

  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const d = results.dash || {};
  const ok = !errors.length &&
    d.spikeAfterTapA > 8 &&
    d.duringTapA?.pressed === true &&
    d.beforeTapB?.cd > 0.5 &&
    d.beforeTapB?.ariaDisabled === 'true' &&
    d.duringTapB?.pressed === false &&
    d.duringTapB?.speed < 2 &&
    (results.dash.cdAfterWait?.cd ?? 1) < 0.05 &&
    results.portraitSync?.hoodFill === '#7fd4c1' &&
    results.portraitSync?.beardDisplay !== 'none' &&
    results.portraitSync?.lanternDisplay !== 'none' &&
    results.mapPill === true &&
    results.mapOpensFromCanvas === true &&
    results.desktopPortrait?.hoodFill === '#779e80';
  console.log(ok ? 'FIX8 QA PASS' : 'FIX8 QA FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
