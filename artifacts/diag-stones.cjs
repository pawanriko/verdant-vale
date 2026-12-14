const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ viewport: { width: 844, height: 390 } })).newPage();
  await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__vv && !document.querySelector('#loader'), null, { timeout: 30000 });
  const rows = await page.evaluate(() => {
    const boat = __vv.exploration.getBoatPosition();
    const stoneZ = boat.z + 7;
    const cx = Math.sin(stoneZ * 0.0034) * 74 + Math.sin(stoneZ * 0.011) * 17;
    const riverY = 1.0 - (stoneZ / 500) * 5.0;
    const out = [];
    for (let off = -44; off <= 44; off += 2) {
      const x = cx + off;
      let bankTop = riverY + 0.35;
      for (const dx of [-1.7, 0, 1.7]) for (const dz of [-1.7, 0, 1.7]) {
        bankTop = Math.max(bankTop, __vv.terrain.heightAt(x + dx, stoneZ + dz) + 0.08);
      }
      out.push({ off, terrain: +__vv.terrain.heightAt(x, stoneZ).toFixed(2), bankTop: +bankTop.toFixed(2) });
    }
    return { cx: +cx.toFixed(1), riverY: +riverY.toFixed(2), stoneZ, rows: out };
  });
  console.log(JSON.stringify(rows, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
