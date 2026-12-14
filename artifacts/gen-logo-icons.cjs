const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const master = fs.readFileSync(path.join(root, 'assets/logo-original-1254.png'));
const dataUrl = 'data:image/png;base64,' + master.toString('base64');
const BG = '#0B1220';

async function shoot(browser, size, outPath, { scale = 1, bg = 'transparent' } = {}) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const inner = scale === 1
    ? `<img src="${dataUrl}" style="width:100vw;height:100vh;display:block">`
    : `<div style="width:100vw;height:100vh;display:flex;align-items:center;justify-content:center"><img src="${dataUrl}" style="width:${scale * 100}%;height:${scale * 100}%"></div>`;
  await page.setContent(`<body style="margin:0;background:${bg}">${inner}</body>`);
  await page.waitForTimeout(300);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const jobs = [];
  // Web icons (192/180/favicons come byte-exact from the supplied pack).
  for (const size of [48, 72, 96, 128, 144, 152, 512]) {
    jobs.push(shoot(browser, size, path.join(root, `public/icons/icon-${size}.png`)));
  }
  jobs.push(shoot(browser, 512, path.join(root, 'public/icons/maskable-512.png'), { scale: 0.8, bg: BG }));
  // Android launcher + round icons, full-bleed from the supplied artwork.
  const densities = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];
  for (const [density, size] of densities) {
    const dir = path.join(root, `android/app/src/main/res/mipmap-${density}`);
    jobs.push(shoot(browser, size, path.join(dir, 'ic_launcher.png')));
    jobs.push(shoot(browser, size, path.join(dir, 'ic_launcher_round.png')));
    // Adaptive foreground: 72% safe zone on transparent.
    const fgSize = Math.round(size * 2.25);
    jobs.push(shoot(browser, fgSize, path.join(dir, 'ic_launcher_foreground.png'), { scale: 0.72 }));
  }
  await Promise.all(jobs);
  await browser.close();
  console.log('logo icons written from assets/logo-original-1254.png');
})().catch(e => { console.error(e); process.exit(1); });
