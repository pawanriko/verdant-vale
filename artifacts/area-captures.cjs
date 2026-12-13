const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('verdant-vale-progress-v1', JSON.stringify({
      version: 1,
      lights: ['light-0'],
      tasks: ['lantern', 'spirit', 'bell', 'star'],
      cape: 'amber',
    }));
    localStorage.setItem('verdant-vale-settings', JSON.stringify({
      quality: 'high', volume: 0, muted: true, music: false, map: true,
    }));
  });
  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  await page.waitForTimeout(1200);

  const views = [
    ['area-hearth-meadow.jpg', 0, 0],
    ['area-reedwater-bend.jpg', 1, 0],
    ['area-bellweather-ridge.jpg', 2, 0],
    ['area-cloud-garden.jpg', 3, 7],
  ];
  for (const [file, index, height] of views) {
    await page.evaluate(({ index, height }) => {
      const v = window.__vv;
      const p = v.journey.landmarks[index].position;
      const target = { x: p.x, y: p.y + height, z: p.z };
      v.player.teleport(p.x + 11, p.y + height + 2.2, p.z + 13);
      v.camRig.yaw = Math.atan2(v.player.position.x - target.x, v.player.position.z - target.z);
      v.camRig.pitch = 0.24;
      v.camRig.snap(v.player.position, v.world, v.player.collider);
      v.player.rechargeCape(1);
    }, { index, height });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(__dirname, 'screenshots', file), type: 'jpeg', quality: 88 });
  }
  console.log(JSON.stringify({ errors }));
  await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
