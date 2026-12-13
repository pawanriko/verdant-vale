const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');

(async () => {
  const errors = [];
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', error => errors.push(`page: ${error.message}`));
  page.on('requestfailed', request => errors.push(`request: ${request.url()} ${request.failure()?.errorText}`));

  await page.goto('http://127.0.0.1:5183/?touch=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  const initial = await page.evaluate(() => ({
    inner: [innerWidth, innerHeight],
    pixelRatio: devicePixelRatio,
    coarse: matchMedia('(pointer: coarse)').matches,
    quality: window.__vv.preferences.quality,
    controls: [...document.querySelectorAll('.touch-controls button')].map(b => b.textContent.trim()),
  }));

  // Multi-touch-style sequence: joystick drag, camera drag, and a flight tap.
  const stick = await page.locator('.touch-stick').boundingBox();
  if (!stick) throw new Error('Touch joystick not found');
  const startX = stick.x + stick.width / 2;
  const startY = stick.y + stick.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX, startY - 52, { steps: 8 });
  await page.waitForTimeout(900);
  const joystickState = await page.evaluate(() => ({
    speed: window.__vv.player.horizontalSpeed,
    grounded: window.__vv.player.isGrounded,
  }));

  await page.mouse.move(200, 420);
  await page.mouse.move(255, 455, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);

  const flightButton = page.getByRole('button', { name: 'Jump / Flight' });
  const flightBox = await flightButton.boundingBox();
  if (!flightBox) throw new Error('Flight button not found');
  await page.touchscreen.tap(flightBox.x + flightBox.width / 2, flightBox.y + flightBox.height / 2);
  await page.waitForTimeout(700);
  const afterFlight = await page.evaluate(() => ({
    grounded: window.__vv.player.isGrounded,
    mode: window.__vv.player.flightMode,
    verticalSpeed: window.__vv.player.verticalSpeed,
  }));

  await page.screenshot({ path: path.join(__dirname, 'screenshots/final-mobile-portrait.jpg'), type: 'jpeg', quality: 88 });

  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(900);
  const landscape = await page.evaluate(() => ({
    inner: [innerWidth, innerHeight],
    canvas: [document.querySelector('#game').clientWidth, document.querySelector('#game').clientHeight],
    minimapVisible: !document.querySelector('#minimap').hidden,
  }));
  await page.screenshot({ path: path.join(__dirname, 'screenshots/final-mobile-landscape.jpg'), type: 'jpeg', quality: 88 });

  const stats = await page.evaluate(() => ({
    ...window.__vv.frameStats.report(),
    calls: window.__vv.renderer.info.render.calls,
    triangles: window.__vv.renderer.info.render.triangles,
  }));

  console.log(JSON.stringify({ initial, joystickState, afterFlight, landscape, stats, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
