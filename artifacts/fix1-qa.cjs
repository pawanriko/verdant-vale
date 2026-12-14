const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const path = require('path');
const shot = n => path.join(__dirname, 'screenshots', n);
(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const results = {};
  async function run(name, opts, delayAssets) {
    const context = await browser.newContext(opts);
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    page.on('pageerror', e => errors.push(`${name} page: ${e.message}`));
    page.on('requestfailed', r => {
      // The loader capture intentionally aborts the delayed bundle request.
      if (delayAssets && r.url().includes('/assets/')) return;
      errors.push(`${name} req: ${r.url()}`);
    });
    if (delayAssets) {
      await page.route('**/assets/*', async route => {
        await new Promise(r => setTimeout(r, 12000));
        await route.continue().catch(() => {});
      });
      await page.goto('http://127.0.0.1:5183/', { waitUntil: 'commit' });
      await page.waitForTimeout(1200);
      results.loaderLogo = await page.evaluate(() => {
        const img = document.querySelector('.loader-logo');
        return img ? { src: img.getAttribute('src'), complete: img.complete, natural: [img.naturalWidth, img.naturalHeight] } : null;
      }).catch(() => null);
      await page.screenshot({ path: shot('fix1-loading.jpg'), type: 'jpeg', quality: 90 });
      await page.unroute('**/assets/*').catch(() => {});
      await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    } else {
      await page.goto('http://127.0.0.1:5183/', { waitUntil: 'domcontentloaded' });
    }
    await page.waitForFunction(() => window.__vv && document.querySelector('#home-screen') && !document.querySelector('#home-screen').hidden, null, { timeout: 45000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: shot(`fix1-home-${name}.jpg`), type: 'jpeg', quality: 90 });
    results[name] = await page.evaluate(async () => {
      const img = document.querySelector('.home-logo');
      const manifest = await fetch('/manifest.webmanifest').then(r => r.json()).catch(() => null);
      return {
        homeLogo: img ? { src: img.getAttribute('src'), natural: [img.naturalWidth, img.naturalHeight] } : null,
        manifestIcons: manifest?.icons?.map(i => i.sizes).join(',') ?? null,
        faviconLinks: [...document.querySelectorAll('link[rel="icon"]')].map(l => l.getAttribute('href')),
      };
    });
    await context.close();
  }
  await run('desktop', { viewport: { width: 1280, height: 720 } }, true);
  await run('landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, false);
  await run('portrait', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, false);
  console.log(JSON.stringify({ results, errors }, null, 2));
  await browser.close();
  if (errors.length) process.exitCode = 2;
})().catch(error => { console.error(error); process.exit(1); });
