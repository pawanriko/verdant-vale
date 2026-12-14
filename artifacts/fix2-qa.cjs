const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);
(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};
  async function run(name, opts, captureMid) {
    const context = await browser.newContext(opts);
    await context.addInitScript(() => {
      window.__loaderSamples = [];
      const timer = setInterval(() => {
        const pct = document.querySelector('#loader-pct')?.textContent;
        const tip = document.querySelector('#loader-tip')?.textContent;
        if (!pct) { clearInterval(timer); return; }
        const last = window.__loaderSamples[window.__loaderSamples.length - 1];
        if (!last || last.pct !== pct || last.tip !== tip) {
          window.__loaderSamples.push({ pct, tip, at: Math.round(performance.now()) });
        }
      }, 25);
    });
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => errors.push(`${name} req: ${r.url()}`));
    await page.goto('http://127.0.0.1:5183/', { waitUntil: 'commit' });
    if (captureMid) {
      await page.waitForFunction(() => {
        const t = document.querySelector('#loader-pct')?.textContent;
        return t && parseInt(t, 10) >= 52;
      }, null, { timeout: 30000, polling: 50 }).catch(() => {});
      await page.screenshot({ path: shot('fix2-loading-mid.jpg'), type: 'jpeg', quality: 90 });
    }
    await page.waitForFunction(() => window.__vv && document.querySelector('#home-screen') && !document.querySelector('#home-screen').hidden, null, { timeout: 45000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot(`fix2-home-${name}.jpg`), type: 'jpeg', quality: 90 });
    const samples = await page.evaluate(() => window.__loaderSamples || []);
    const pcts = [...new Set(samples.map(s => s.pct))];
    const tips = [...new Set(samples.map(s => s.tip))];
    results[name] = { distinctPcts: pcts, distinctTips: tips.length, samples: samples.length, first: samples[0] ?? null, last: samples[samples.length - 1] ?? null };
    await context.close();
  }
  await run('desktop', { viewport: { width: 1280, height: 720 } }, true);
  await run('landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, false);
  await run('portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, false);
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  const ok = !errors.length && results.desktop.distinctPcts.length >= 4;
  console.log(ok ? 'FIX2 QA PASS' : 'FIX2 QA FAIL');
  if (!ok) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
